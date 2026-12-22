import { hasher } from 'node-object-hash';
import { isIPv4 } from 'node:net';
import {
    BalancingRule,
    MasqueInboundConfig,
    InboundConfig,
    RoutingRule,
    ShadowsocksInboundConfig,
    sortXrayConfig,
    TLSCertConfig,
    TrojanInboundConfig,
    VLessInboundConfig,
    XrayConfig,
} from 'xray-typed';

import { HashedSet } from '@remnawave/hashed-set';

import { readPemLines, UnsafePemFileError } from '@common/utils/certs';
import { getVlessFlow } from '@common/utils/flow/get-vless-flow';

import { UserForConfigEntity } from '@modules/users/entities/users-for-config';

import {
    getDecodedKeySize,
    getSS2022KeySize,
    getSsPassword,
    isSS2022MethodFromMethod,
    SHADOWSOCKS_METHODS,
} from './ss-cipher';

const MANAGED_CLIENT_PROTOCOLS = new Set(['hysteria', 'masque', 'shadowsocks', 'trojan', 'vless']);

const hasCaseVariant = (value: object, fields: string[]) =>
    Object.keys(value).some(
        (key) => key !== key.toLowerCase() && fields.includes(key.toLowerCase()),
    );
type ManagedInboundSettings =
    | VLessInboundConfig
    | TrojanInboundConfig
    | ShadowsocksInboundConfig
    | MasqueInboundConfig;

const ALLOWED_PROTOCOLS = new Set([
    'dokodemo-door',
    'http',
    'hysteria',
    'mixed',
    'masque',
    'shadowsocks',
    'socks',
    'trojan',
    'tun',
    'tunnel',
    'vless',
    'wireguard',
]);

const PROTECTED_ROOT_KEYS = new Set(['api', 'inbounds', 'metrics', 'snippets', 'stats']);

const ALLOWED_NETWORKS = new Set([
    'grpc',
    'httpupgrade',
    'hysteria',
    'kcp',
    'raw',
    'tcp',
    'mkcp',
    'splithttp',
    'websocket',
    'ws',
    'xhttp',
    'masque',
    'xdrive',
    'xera',
    'xera-http',
]);

interface InboundsWithTagsAndType {
    tag: string;
    type: string;
    network: string | null;
    security: string | null;
    port: number | null;
    rawInbound: object | null;
}

type TCtrXRayConfig = object | Record<string, unknown> | string;

export class XrayConfigValidationError extends Error {}

export class XRayConfig {
    private config: XrayConfig;
    private inbounds: InboundConfig[] = [];
    private inboundsByTag: Record<string, InboundConfig> = {};

    constructor(configInput: TCtrXRayConfig) {
        this.config = this.parseConfig(configInput);
        this.validate();
        this.indexInbounds();
    }

    public getConfig(): XrayConfig {
        return this.config;
    }

    public getSortedConfig(): XrayConfig {
        return sortXrayConfig(this.config);
    }

    public getConfigHash(): string {
        const hash = hasher({ trim: true, sort: false }).hash;
        return hash(this.getSortedConfig());
    }

    public getInbound(tag: string): InboundConfig | undefined {
        return this.inboundsByTag[tag];
    }

    public getAllInbounds(): InboundsWithTagsAndType[] {
        return this.inbounds
            .filter((inbound) => this.hasManagedClients(inbound))
            .map((inbound) => ({
                tag: inbound.tag!,
                rawInbound: inbound as unknown as object,
                type: inbound.protocol,
                network:
                    (
                        (
                            inbound.streamSettings as
                                | { method?: string; network?: string }
                                | undefined
                        )?.method ?? inbound.streamSettings?.network
                    )?.toLowerCase() ?? null,
                security: inbound.streamSettings?.security ?? null,
                port: this.parsePort(inbound.port),
            }));
    }

    public excludeInbounds(tags: string[]): void {
        const tagSet = new Set(tags);
        this.config.inbounds = this.config.inbounds!.filter((inbound) => !tagSet.has(inbound.tag!));
    }

    public leaveInbounds(tags: Set<string>): void {
        this.config.inbounds = this.config.inbounds!.filter(
            (inbound) => tags.has(inbound.tag!) || !this.hasManagedClients(inbound),
        );
    }

    public processCertificates(): XrayConfig {
        if (!this.config.inbounds) return this.config;

        for (const inbound of this.config.inbounds) {
            const certs = inbound.streamSettings?.tlsSettings?.certificates;
            if (!certs) continue;

            inbound.streamSettings!.tlsSettings!.certificates = certs.map((cert) =>
                this.resolveCertificate(cert),
            );
        }

        return this.config;
    }

    private resolveCertificate(cert: TLSCertConfig): TLSCertConfig {
        try {
            const resolved = { ...cert };

            if (resolved.certificateFile) {
                resolved.certificate = readPemLines(resolved.certificateFile);
                delete resolved.certificateFile;
            }

            if (resolved.keyFile) {
                resolved.key = readPemLines(resolved.keyFile);
                delete resolved.keyFile;
            }

            return resolved;
        } catch (error) {
            if (error instanceof UnsafePemFileError) throw error;
            return cert;
        }
    }

    private hasManagedClients(inbound: InboundConfig): inbound is {
        settings: ManagedInboundSettings;
    } & InboundConfig {
        return MANAGED_CLIENT_PROTOCOLS.has(inbound.protocol);
    }

    public cleanInboundClients(injectFlow: boolean): void {
        if (!this.config.inbounds) return;

        for (const inbound of this.config.inbounds) {
            if (!this.hasManagedClients(inbound)) continue;

            this.ensureSettings(inbound);
            inbound.settings!.clients = [];
            if (inbound.protocol === 'masque') delete inbound.settings!.users;

            if (injectFlow && inbound.protocol === 'vless') {
                inbound.settings!.flow = getVlessFlow(inbound);
            }
        }
    }

    public includeUserBatch(
        users: UserForConfigEntity[],
        inboundsUserSets: Map<string, HashedSet>,
    ): XrayConfig {
        if (!this.config.inbounds) return this.config;

        const usersByTag = this.groupUsersByTag(users, inboundsUserSets);

        const inboundMap = new Map(
            this.config.inbounds
                .filter((inbound) => this.hasManagedClients(inbound))
                .map((inbound) => [inbound.tag, inbound]),
        );

        for (const [tag, tagUsers] of usersByTag) {
            const inbound = inboundMap.get(tag);
            if (!inbound) continue;

            this.ensureSettings(inbound);
            this.addUsersToInbound(inbound, tagUsers);
        }

        return this.config;
    }

    private groupUsersByTag(
        users: UserForConfigEntity[],
        inboundsUserSets: Map<string, HashedSet>,
    ): Map<string, UserForConfigEntity[]> {
        const usersByTag = new Map<string, UserForConfigEntity[]>();

        for (const user of users) {
            for (const tag of user.tags) {
                let tagUsers = usersByTag.get(tag);
                if (!tagUsers) {
                    tagUsers = [];
                    usersByTag.set(tag, tagUsers);
                }
                tagUsers.push(user);

                if (!inboundsUserSets.has(tag)) {
                    inboundsUserSets.set(tag, new HashedSet());
                }
                inboundsUserSets.get(tag)!.add(user.vlessUuid);
            }
        }

        return usersByTag;
    }

    private addUsersToInbound(inbound: InboundConfig, users: UserForConfigEntity[]): void {
        switch (inbound.protocol) {
            case 'trojan':
                if (!inbound.settings) {
                    inbound.settings = {};
                }
                inbound.settings.clients ??= [];
                for (const user of users) {
                    inbound.settings.clients.push({
                        password: user.trojanPassword,
                        email: user.id.toString(),
                        id: user.vlessUuid,
                    });
                }
                break;

            case 'vless':
                if (!inbound.settings) {
                    inbound.settings = {};
                }
                inbound.settings.clients ??= [];

                for (const user of users) {
                    inbound.settings.clients.push({
                        id: user.vlessUuid,
                        email: user.id.toString(),
                    });
                }
                break;

            case 'masque':
                inbound.settings ??= {};
                inbound.settings.clients ??= [];
                for (const user of users) {
                    inbound.settings.clients.push({
                        email: user.id.toString(),
                        pass: user.vlessUuid,
                        level: 0,
                    });
                }
                break;

            case 'hysteria':
                if (!inbound.settings) {
                    inbound.settings = {};
                }
                inbound.settings.clients ??= [];

                for (const user of users) {
                    inbound.settings.clients.push({
                        id: user.vlessUuid,
                        auth: user.vlessUuid,
                        email: user.id.toString(),
                    });
                }
                break;

            case 'shadowsocks': {
                if (!inbound.settings) {
                    inbound.settings = {};
                }
                inbound.settings.clients ??= [];

                const method = inbound.settings.method;
                const isSS2022 = isSS2022MethodFromMethod(method);

                for (const user of users) {
                    inbound.settings.clients.push({
                        password: getSsPassword(user.ssPassword, isSS2022, method),
                        ...(!isSS2022 && { method: method || 'chacha20-ietf-poly1305' }),
                        email: user.id.toString(),
                        id: user.vlessUuid,
                    });
                }
                break;
            }

            default:
                throw new XrayConfigValidationError(
                    `Protocol ${inbound.protocol} is not supported.`,
                );
        }
    }

    private ensureSettings(inbound: InboundConfig): void {
        inbound.settings ??= {};
    }

    public fixIncorrectServerNames(): void {
        if (!this.config.inbounds) return;

        for (const inbound of this.config.inbounds) {
            if (inbound.protocol !== 'vless') continue;

            const serverNames = inbound.streamSettings?.realitySettings?.serverNames;
            if (!serverNames || serverNames.length === 0) continue;

            inbound.streamSettings!.realitySettings!.serverNames = [
                ...new Set(
                    serverNames.flatMap((name) => name.split(',').map((part) => part.trim())),
                ),
            ];
        }
    }

    public replaceSnippets(snippets: Map<string, unknown>): void {
        this.replaceSnippetsInRoot(snippets);

        if (this.config.outbounds) {
            this.replaceSnippetsInArray(this.config.outbounds, snippets);
        }

        if (!this.config.routing) return;

        if (this.config.routing.rules) {
            this.replaceSnippetsInArray(this.config.routing.rules, snippets);
        }

        if (this.config.routing.balancers) {
            this.replaceSnippetsInArray(this.config.routing.balancers, snippets);
        }
    }

    public validateOutbounds(): void {
        if (!Array.isArray(this.config.outbounds) || this.config.outbounds.length === 0) {
            throw new XrayConfigValidationError("Config doesn't have outbounds.");
        }
    }

    private replaceSnippetsInRoot(snippetsMap: Map<string, unknown>): void {
        const config = this.config;
        const names = config.snippets;

        delete config.snippets;

        if (!Array.isArray(names)) return;

        const merged: Record<string, unknown> = {};

        for (const name of names) {
            const snippet = snippetsMap.get(name);
            if (!snippet) continue;

            for (const part of Array.isArray(snippet) ? snippet : [snippet]) {
                if (!part || typeof part !== 'object' || Array.isArray(part)) continue;

                Object.assign(merged, part);
            }
        }

        for (const [key, value] of Object.entries(merged)) {
            if (PROTECTED_ROOT_KEYS.has(key) || key in config) continue;

            (config as Record<string, unknown>)[key] = value;
        }
    }

    private replaceSnippetsInArray(
        array: RoutingRule[] | BalancingRule[] | undefined,
        snippetsMap: Map<string, unknown>,
    ): void {
        if (!array) return;

        for (let i = array.length - 1; i >= 0; i--) {
            const item = array[i];
            if (!item.snippet) continue;

            const snippet = snippetsMap.get(item.snippet as string);

            if (snippet) {
                if (Array.isArray(snippet)) {
                    array.splice(i, 1, ...snippet);
                } else {
                    array[i] = snippet as Record<string, unknown>;
                }
            } else {
                array.splice(i, 1);
            }
        }
    }

    private parseConfig(configInput: TCtrXRayConfig): XrayConfig {
        if (typeof configInput === 'string') {
            try {
                const parsed = JSON.parse(configInput);
                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                    throw new XrayConfigValidationError('Invalid configuration format.');
                }
                return parsed as XrayConfig;
            } catch (error) {
                if (error instanceof XrayConfigValidationError) throw error;
                throw new XrayConfigValidationError('Invalid JSON input.');
            }
        }

        if (configInput && typeof configInput === 'object' && !Array.isArray(configInput)) {
            return configInput as XrayConfig;
        }

        throw new XrayConfigValidationError('Invalid configuration format.');
    }

    private validate(): void {
        if (!Array.isArray(this.config.inbounds) || this.config.inbounds.length === 0) {
            throw new XrayConfigValidationError("Config doesn't have inbounds.");
        }

        const seenTags = new Set<string>();

        for (const inbound of this.config.inbounds) {
            if (!inbound || typeof inbound !== 'object' || Array.isArray(inbound)) {
                throw new XrayConfigValidationError('Each inbound must be an object.');
            }
            this.validateProtocol(inbound);
            this.validateNetwork(inbound);
            this.validateMasque(inbound);
            this.validateTag(inbound, seenTags);
            this.validateShadowsocks(inbound);
        }
    }

    private validateNetwork(inbound: InboundConfig): void {
        if (
            inbound.streamSettings &&
            (typeof inbound.streamSettings !== 'object' || Array.isArray(inbound.streamSettings))
        ) {
            throw new XrayConfigValidationError(
                `Inbound "${inbound.tag}": streamSettings must be an object.`,
            );
        }
        const transport =
            (inbound.streamSettings as { method?: string } | undefined)?.method ??
            inbound.streamSettings?.network;
        if (transport !== undefined && typeof transport !== 'string') {
            throw new XrayConfigValidationError(
                `Inbound "${inbound.tag}": network must be a string.`,
            );
        }
        const network = (
            (inbound.streamSettings as { method?: string } | undefined)?.method ??
            inbound.streamSettings?.network
        )?.toLowerCase();
        if (network && !ALLOWED_NETWORKS.has(network)) {
            throw new XrayConfigValidationError(
                `Invalid network type "${network}" in inbound "${inbound.tag}". ` +
                    `Allowed values are: ${[...ALLOWED_NETWORKS].join(', ')}.`,
            );
        }
    }

    private validateProtocol(inbound: InboundConfig): void {
        if (hasCaseVariant(inbound, ['listen', 'protocol', 'settings'])) {
            throw new XrayConfigValidationError(
                'Use lowercase keys for inbound listen, protocol and settings.',
            );
        }
        if (typeof inbound.protocol !== 'string' || !inbound.protocol.trim()) {
            throw new XrayConfigValidationError(
                `Inbound "${inbound.tag ?? '?'}": field "protocol" is required.`,
            );
        }
        if (inbound.protocol === 'socks' || inbound.protocol === 'mixed') {
            const settings = inbound.settings as
                | { auth?: unknown; accounts?: unknown; users?: unknown; clients?: unknown }
                | undefined;
            const auth = settings?.auth;
            if (
                (settings && hasCaseVariant(settings, ['auth', 'accounts', 'users', 'clients'])) ||
                (auth !== undefined && auth !== 'noauth' && auth !== 'password')
            ) {
                throw new XrayConfigValidationError(
                    'SOCKS and mixed inbounds support only noauth or password authentication.',
                );
            }
            const listen = inbound.listen;
            const loopback = listen === '127.0.0.1' || listen === '::1';
            if (!loopback) {
                if (
                    typeof listen !== 'string' ||
                    !isIPv4(listen) ||
                    !/^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(listen)
                ) {
                    throw new XrayConfigValidationError(
                        'SOCKS and mixed inbounds require loopback or a private IPv4 listen address.',
                    );
                }
            }
            if (!loopback && auth !== 'password')
                throw new XrayConfigValidationError(
                    'SOCKS and mixed on a private IPv4 address require password authentication and at least one valid account.',
                );
            if (settings && auth === 'password') this.validateLocalProxyAccounts(settings);
        }
        if (!ALLOWED_PROTOCOLS.has(inbound.protocol)) {
            throw new XrayConfigValidationError(
                `Invalid protocol in inbound "${inbound.tag}". ` +
                    `Allowed values are: ${[...ALLOWED_PROTOCOLS].join(', ')}.`,
            );
        }
    }

    private validateLocalProxyAccounts(settings: {
        accounts?: unknown;
        users?: unknown;
        clients?: unknown;
    }): void {
        const source = settings.accounts ?? settings.users ?? settings.clients;
        if (!Array.isArray(source) || source.length === 0)
            throw new XrayConfigValidationError(
                'SOCKS and mixed password authentication requires at least one valid account with user and pass.',
            );
        let converted = settings.accounts == null && settings.users == null;
        const accounts = source.map((account) => {
            if (
                !account ||
                typeof account !== 'object' ||
                hasCaseVariant(account, ['user', 'pass', 'email', 'password'])
            )
                throw new XrayConfigValidationError('Invalid SOCKS or mixed password account.');
            const user = account.user ?? account.email;
            const pass = account.pass ?? account.password;
            if (
                typeof user !== 'string' ||
                user.length === 0 ||
                typeof pass !== 'string' ||
                pass.length === 0 ||
                (account.user != null && account.email != null && account.user !== account.email) ||
                (account.pass != null &&
                    account.password != null &&
                    account.pass !== account.password)
            )
                throw new XrayConfigValidationError(
                    'SOCKS and mixed password authentication requires a valid account with user and pass.',
                );
            converted ||= account.user === undefined || account.pass === undefined;
            return { user, pass };
        });
        if (converted) {
            settings.accounts = accounts;
            delete settings.users;
            delete settings.clients;
        }
    }

    private validateMasque(inbound: InboundConfig): void {
        const network = (
            (inbound.streamSettings as { method?: string } | undefined)?.method ??
            inbound.streamSettings?.network
        )?.toLowerCase();
        if (network === 'masque' && inbound.protocol !== 'masque') {
            throw new XrayConfigValidationError(
                'The masque transport requires the masque protocol.',
            );
        }
        if (
            inbound.protocol === 'masque' &&
            (network !== 'masque' || inbound.streamSettings?.security !== 'tls')
        ) {
            throw new XrayConfigValidationError('MASQUE requires network masque and TLS security.');
        }
    }

    private validateTag(inbound: InboundConfig, seenTags: Set<string>): void {
        if (typeof inbound.tag !== 'string' || !inbound.tag.trim()) {
            throw new XrayConfigValidationError('All inbounds must have a unique tag.');
        }
        if (inbound.tag.includes(',')) {
            throw new XrayConfigValidationError("Character ',' is not allowed in inbound tag.");
        }
        if (seenTags.has(inbound.tag)) {
            throw new XrayConfigValidationError(
                `Duplicate inbound tag "${inbound.tag}" found. All inbound tags must be unique.`,
            );
        }
        seenTags.add(inbound.tag);
    }

    private validateShadowsocks(inbound: InboundConfig): void {
        if (inbound.protocol !== 'shadowsocks') return;

        const settings = inbound.settings;

        if (!settings) {
            throw new XrayConfigValidationError('Shadowsocks settings are required.');
        }

        const method = settings.method;
        if (!method) return;

        if (!SHADOWSOCKS_METHODS.some((m) => m === method)) {
            throw new XrayConfigValidationError(
                `Unsupported Shadowsocks method "${method}". ` +
                    `Allowed methods are: ${SHADOWSOCKS_METHODS.join(', ')}.`,
            );
        }

        if (isSS2022MethodFromMethod(method)) {
            const keySize = getSS2022KeySize(method);
            if (!settings.password) {
                throw new XrayConfigValidationError(
                    `Shadowsocks password is required for 2022-blake3-* methods. ` +
                        `(inbound → settings → password – generate with: openssl rand -base64 ${keySize})`,
                );
            }
            // https://xtls.github.io/config/inbounds/shadowsocks.html#inboundconfigurationobject
            if (getDecodedKeySize(settings.password) !== keySize) {
                throw new XrayConfigValidationError(
                    `Shadowsocks password for "${method}" must be a base64 string that decodes to exactly ${keySize} bytes. ` +
                        `(inbound → settings → password – generate with: openssl rand -base64 ${keySize})`,
                );
            }
        }
    }

    private indexInbounds(): void {
        for (const inbound of this.config.inbounds!) {
            this.inbounds.push(inbound);
            this.inboundsByTag[inbound.tag!] = inbound;
        }
    }

    private parsePort(port: number | string | undefined): number | null {
        if (!port) return null;

        if (typeof port === 'string') {
            const first = port.includes(',') ? port.split(',')[0] : port;
            return Number(first);
        }

        return port;
    }
}
