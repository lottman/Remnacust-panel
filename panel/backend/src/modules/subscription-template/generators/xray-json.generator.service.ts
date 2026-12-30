import { isIP } from 'node:net';

import { Injectable, Logger } from '@nestjs/common';

import { isNonEmptyObject } from '@common/utils';
import { configuredRegex } from '@common/utils/bounded-regex';
import { XrayModeService } from '@common/xray-mode/xray-mode.service';
import type { TInjectHostsEntry, TRemnawaveInjectorSelectFrom } from '@libs/contracts/models';

import { routeDestinations } from '../../../common/host-policy/autoselect-route-policy';
import { XRAY_FORMATTED_CONFIG_BUDGET, xrayProfileFormattedBytes } from '../geofiles/incy-config';
import { geofileReferences } from '../geofiles/materialize-geofiles';
import { templateGeofilesEnabled } from '../geofiles/template-geofile-policy';
import { applyHostMapper } from '../host-mapper';
import { ResolvedProxyConfig } from '../resolve-proxy/interfaces';
import { SubscriptionTemplateService } from '../subscription-template.service';
import { ClientPoolError } from './client-pool';
import { filterPoolAddresses, selectInjectHosts } from './inject-host-selection';
import {
    IGenerateConfigParams,
    Outbound,
    StreamSettings,
    XrayJsonConfig,
} from './interfaces/xray-json-config.interface';
import openAiVoice from './openai-voice-ranges.json';
import { materializePriority } from './priority-failover';
import { assertRenderedXrayRoutes } from './rendered-xray-routes';
import { ensureResponseTimeProbes } from './response-time-probes';
import { assertSubscriptionSize, MAX_SUBSCRIPTION_BYTES } from './subscription-output';

type VlessConfig = Extract<ResolvedProxyConfig, { protocol: 'vless' }>;
type TrojanConfig = Extract<ResolvedProxyConfig, { protocol: 'trojan' }>;
type ShadowsocksConfig = Extract<ResolvedProxyConfig, { protocol: 'shadowsocks' }>;
type HysteriaConfig = Extract<ResolvedProxyConfig, { protocol: 'hysteria' }>;
type ProxyTarget = { outboundTag: string } | { balancerTag: string };

type ProtocolBuilderMap = {
    vless: (host: VlessConfig) => object;
    trojan: (host: TrojanConfig) => object;
    shadowsocks: (host: ShadowsocksConfig) => object;
    hysteria: (host: HysteriaConfig) => object;
};

type WsConfig = Extract<ResolvedProxyConfig, { transport: 'ws' }>;
type HttpUpgradeConfig = Extract<ResolvedProxyConfig, { transport: 'httpupgrade' }>;
type TcpConfig = Extract<ResolvedProxyConfig, { transport: 'tcp' }>;
type XHttpConfig = Extract<ResolvedProxyConfig, { transport: 'xhttp' }>;
type GrpcConfig = Extract<ResolvedProxyConfig, { transport: 'grpc' }>;
type KcpConfig = Extract<ResolvedProxyConfig, { transport: 'kcp' }>;
type HysteriaTransportConfig = Extract<ResolvedProxyConfig, { transport: 'hysteria' }>;

type TransportBuilderMap = {
    hysteria: (host: HysteriaTransportConfig) => Record<string, unknown>;
    ws: (host: WsConfig) => Record<string, unknown>;
    httpupgrade: (host: HttpUpgradeConfig) => Record<string, unknown>;
    tcp: (host: TcpConfig) => Record<string, unknown>;
    xhttp: (host: XHttpConfig) => Record<string, unknown>;
    grpc: (host: GrpcConfig) => Record<string, unknown>;
    kcp: (host: KcpConfig) => Record<string, unknown>;
};
const PROTOCOL_BUILDERS: ProtocolBuilderMap = {
    vless: (host) => ({
        vnext: [
            {
                address: host.address,
                port: host.port,
                users: [
                    {
                        id: host.protocolOptions.id,
                        encryption: host.protocolOptions.encryption || 'none',
                        flow: host.protocolOptions.flow,
                    },
                ],
            },
        ],
    }),

    trojan: (host) => ({
        servers: [
            {
                address: host.address,
                port: host.port,
                password: host.protocolOptions.password,
            },
        ],
    }),
    hysteria: (host) => ({
        address: host.address,
        port: host.port,
        version: 2,
    }),

    shadowsocks: (host) => ({
        servers: [
            {
                address: host.address,
                port: host.port,
                password: host.protocolOptions.password,
                method: host.protocolOptions.method,
                uot: host.protocolOptions.uot,
                UoTVersion: host.protocolOptions.uotVersion,
            },
        ],
    }),
};

const TRANSPORT_BUILDERS: TransportBuilderMap = {
    ws: (host) => ({
        path: host.transportOptions.path,
        host: host.transportOptions.host,
        headers: { ...host.transportOptions.headers },
        ...(host.transportOptions.heartbeatPeriod != null && {
            heartbeatPeriod: host.transportOptions.heartbeatPeriod,
        }),
    }),
    httpupgrade: (host) => ({
        path: host.transportOptions.path,
        host: host.transportOptions.host,
        headers: { ...host.transportOptions.headers },
    }),
    tcp: buildTcpSettings,
    xhttp: (host) => ({
        mode: host.transportOptions.mode,
        host: host.transportOptions.host,
        ...(host.transportOptions.path && { path: host.transportOptions.path }),
        ...(host.transportOptions.extra && { extra: host.transportOptions.extra }),
    }),
    grpc: (host) => ({
        serviceName: host.transportOptions.serviceName,
        authority: host.transportOptions.authority,
        multiMode: !!host.transportOptions.multiMode,
    }),
    kcp: (host) => ({
        mtu: host.transportOptions.clientMtu,
        tti: host.transportOptions.clientTti,
        congestion: host.transportOptions.congestion,
    }),
    hysteria: (host) => ({
        version: 2,
        auth: host.transportOptions.auth,
    }),
};

function buildTcpSettings(host: ResolvedProxyConfig): Record<string, unknown> {
    if (host.transport !== 'tcp' || !host.transportOptions.header) return {};

    return {
        header: host.transportOptions.header,
    };
}

function buildTlsSettings(host: ResolvedProxyConfig): Record<string, unknown> {
    if (host.security !== 'tls') return {};
    const settings: Record<string, unknown> = {
        serverName: host.securityOptions.serverName || '',
        enableSessionResumption: host.securityOptions.enableSessionResumption,
    };

    if (host.securityOptions.fingerprint !== '') {
        settings.fingerprint = host.securityOptions.fingerprint;
    }

    if (host.securityOptions.alpn) {
        settings.alpn = host.securityOptions.alpn.split(',');
    }

    if (host.securityOptions.pinnedPeerCertSha256) {
        settings.pinnedPeerCertSha256 = host.securityOptions.pinnedPeerCertSha256;
    }

    if (host.securityOptions.verifyPeerCertByName) {
        settings.verifyPeerCertByName = host.securityOptions.verifyPeerCertByName;
    }

    if (host.securityOptions.echForceQuery) {
        settings.echForceQuery = host.securityOptions.echForceQuery;
    }

    if (host.securityOptions.echConfigList) {
        settings.echConfigList = host.securityOptions.echConfigList;
    }

    if (host.securityOptions.echSockopt) {
        settings.echSockopt = host.securityOptions.echSockopt;
    }

    if (host.securityOptions.cipherSuites) {
        settings.cipherSuites = host.securityOptions.cipherSuites;
    }

    return settings;
}

function buildRealitySettings(host: ResolvedProxyConfig): Record<string, unknown> {
    if (host.security !== 'reality') return {};
    const settings: Record<string, unknown> = {
        serverName: host.securityOptions.serverName,
    };

    if (host.securityOptions.publicKey) settings.publicKey = host.securityOptions.publicKey;
    if (host.securityOptions.mldsa65Verify)
        settings.mldsa65Verify = host.securityOptions.mldsa65Verify;
    if (host.securityOptions.shortId) settings.shortId = host.securityOptions.shortId;
    if (host.securityOptions.spiderX) settings.spiderX = host.securityOptions.spiderX;
    if (host.securityOptions.fingerprint !== '')
        settings.fingerprint = host.securityOptions.fingerprint;

    return settings;
}

@Injectable()
export class XrayJsonGeneratorService {
    private readonly logger = new Logger(XrayJsonGeneratorService.name);
    private nextRouteWarningAt = 0;

    constructor(
        private readonly subscriptionTemplateService: SubscriptionTemplateService,
        private readonly xrayModes?: XrayModeService,
    ) {}

    public async generateConfig(params: IGenerateConfigParams): Promise<string> {
        const {
            hosts,
            isExtendedClient,
            overrideTemplateName,
            ignoreHostXrayJsonTemplate = false,
        } = params;

        try {
            const mode = this.xrayModes ? (await this.xrayModes.get()).mode : 'custom';
            const templateContent = (params.subscriptionInactive ||
            (hosts.length > 0 && hosts.every((host) => host.metadata.activeExpiryRemark))
                ? { inbounds: [] }
                : await this.subscriptionTemplateService.getCachedTemplateByType(
                      'XRAY_JSON',
                      overrideTemplateName,
                      params.geofileDelivery,
                      params.geofilesEnabled === true,
                      params.geofilesInlineRuleLimit,
                  )) as unknown as XrayJsonConfig;

            const configs: string[] = [];
            let inactiveDefault: Promise<Record<string, unknown>> | undefined;
            const renderedHostUuids = new Set<string>();
            const invalidHostUuids = new Set<string>();
            const emptyInjectPools = new Map<string, number>();
            let outputBytes = 2;
            const serialize = (config: XrayJsonConfig) => {
                const rendered = ensureResponseTimeProbes(
                    materializePriority(this.addHostRoutes(config, hosts)),
                );
                assertRenderedXrayRoutes(rendered);
                return JSON.stringify({ ...rendered, xray: mode });
            };
            const append = (serialized: string) => {
                outputBytes += Buffer.byteLength(serialized) + (configs.length ? 1 : 0);
                assertSubscriptionSize(outputBytes);
                configs.push(serialized);
            };
            const regexBudget = { remainingMs: 1000, matches: new Map<string, boolean>() };

            for (const source of hosts) {
                if (source.metadata.isHidden) continue;
                if (source.metadata.excludeFromSubscriptionTypes.includes('XRAY_JSON')) continue;
                if (source.metadata.activeExpiryRemark) {
                    const notice = this.buildOutboundConfig(source, isExtendedClient);
                    if (notice) append(JSON.stringify({ ...notice, xray: mode }));
                    continue;
                }
                const variants =
                    params.subscriptionInactive || ignoreHostXrayJsonTemplate
                        ? undefined
                        : source.clientOverrides.xrayJsonVariants;
                for (const variant of variants?.length ? variants : [null]) {
                    const host = variant
                        ? {
                              ...source,
                              finalRemark: `${source.finalRemark} · ${variant.name || variant.key}`,
                          }
                        : source;

                    const assignedTemplate = ignoreHostXrayJsonTemplate
                        ? null
                        : (variant?.template ?? host.clientOverrides.xrayJsonTemplate);
                    let selectedTemplate = templateContent;
                    if (!params.subscriptionInactive) {
                        selectedTemplate = (assignedTemplate as XrayJsonConfig) ?? templateContent;
                    } else if (params.geofilesEnabled === true && host.metadata.alwaysAvailable) {
                        const rawTemplate =
                            (assignedTemplate as Record<string, unknown> | null) ??
                            (await (inactiveDefault ??=
                                this.subscriptionTemplateService.getCachedRawTemplateByType(
                                    'XRAY_JSON',
                                    overrideTemplateName,
                                )));
                        selectedTemplate = this.inactiveGeofileTemplate(host, rawTemplate);
                    }
                    const render = async (delivery = params.geofileDelivery) => {
                        const baseTemplate = !('remnacust' in selectedTemplate)
                            ? selectedTemplate
                            : ((await this.subscriptionTemplateService.prepareClientTemplate(
                                  selectedTemplate as unknown as Record<string, unknown>,
                                  'XRAY_JSON',
                                  delivery,
                                  params.geofilesEnabled === true,
                                  params.geofilesInlineRuleLimit,
                              )) as unknown as XrayJsonConfig);

                        if (
                            baseTemplate.remnawave &&
                            (baseTemplate.remnawave.injectHosts !== undefined ||
                                baseTemplate.remnawave.addVirtualHostAsOutbound)
                        ) {
                            const injected = await this.applyRemnawaveInjector(
                                baseTemplate,
                                host,
                                hosts,
                                isExtendedClient,
                                regexBudget,
                                params.autoselectCandidates
                                    ? await params.autoselectCandidates()
                                    : undefined,
                                params.bindAutoselect,
                                params.autoselectSelections,
                                variant?.key ?? 'default',
                                (pool) => emptyInjectPools.set(source.metadata.uuid, pool),
                            );
                            return injected ? serialize(injected) : undefined;
                        }

                        const outboundConfig = this.buildOutboundConfig(host, isExtendedClient);
                        if (!outboundConfig) return undefined;

                        const { remnawave: _injector, ...clientTemplate } = baseTemplate;
                        return serialize(
                            this.applyHostDestinationRules(
                                host,
                                {
                                    ...clientTemplate,
                                    outbounds: [
                                        ...outboundConfig.outbounds,
                                        ...(baseTemplate.outbounds ?? []),
                                    ],
                                    remarks: outboundConfig.remarks,
                                    meta: outboundConfig.meta,
                                },
                                { outboundTag: outboundConfig.outbounds[0].tag },
                                params.subscriptionInactive === true,
                            ),
                        );
                    };
                    let serialized: string | undefined;
                    try {
                        serialized = params.geofileDelivery?.deferTemplates
                            ? await params.geofileDelivery.renderProfile(render)
                            : await render();
                    } catch (error) {
                        if (
                            !(error instanceof ClientPoolError) ||
                            error.message !== 'xray-route-reference' ||
                            (params.geofileDelivery && !params.geofileDelivery.deferTemplates)
                        )
                            throw error;
                        invalidHostUuids.add(source.metadata.uuid);
                        if (Date.now() >= this.nextRouteWarningAt) {
                            this.nextRouteWarningAt = Date.now() + 60000;
                            const uuid = /^[0-9a-f-]{36}$/i.test(source.metadata.uuid)
                                ? source.metadata.uuid
                                : 'unknown';
                            this.logger.warn(
                                `Omitted invalid Xray profile: host=${uuid} code=xray-route-reference`,
                            );
                        }
                        continue;
                    }
                    if (serialized !== undefined) {
                        append(serialized);
                        if (
                            source.metadata.uuid !== '00000000-0000-0000-0000-000000000000' &&
                            !source.metadata.isDisabled
                        ) {
                            renderedHostUuids.add(source.metadata.uuid);
                            params.onProfileIndex?.(source.metadata.uuid, configs.length - 1);
                        }
                    }
                }
            }

            params.onProfileReport?.({
                renderedHostUuids: [...renderedHostUuids],
                invalidHostUuids: [...invalidHostUuids],
                ...(emptyInjectPools.size && { emptyInjectPools }),
            });
            if (invalidHostUuids.size && !renderedHostUuids.size)
                throw new ClientPoolError('xray-route-reference');
            return `[${configs.join(',')}]`;
        } catch (error) {
            if (error instanceof ClientPoolError) throw error;
            this.logger.error(`Error generating xray-json config: ${error}`);
            throw error;
        }
    }

    public withStatusRows(
        body: string,
        positions: ReadonlyMap<string, number>,
        rows: Array<{ hostUuid?: string; notice: ResolvedProxyConfig } | null>,
        extended: boolean,
        includeLocations: boolean,
    ): string {
        if (!body || !rows.some(Boolean)) return body;
        const profiles = JSON.parse(body) as Array<XrayJsonConfig & { xray?: string }>;
        if (!profiles.length) return body;
        const before: string[] = [];
        const after: string[] = [];
        let target = before;
        let bytes = includeLocations ? Buffer.byteLength(body) : 1;
        for (const row of rows) {
            if (!row) {
                target = after;
                continue;
            }
            const index = row.hostUuid ? positions.get(row.hostUuid) : undefined;
            const source = index === undefined ? undefined : profiles[index];
            const fallback = () => {
                const config = this.buildOutboundConfig(row.notice, extended);
                return config ? JSON.stringify({ ...config, xray: profiles[0].xray }) : '';
            };
            const alias =
                source && !source.meta?.isRemark
                    ? { ...source, remarks: row.notice.finalRemark }
                    : undefined;
            let value =
                alias && xrayProfileFormattedBytes(alias) <= XRAY_FORMATTED_CONFIG_BUDGET
                    ? JSON.stringify(alias)
                    : fallback();
            if (alias && bytes + Buffer.byteLength(value) + 1 > MAX_SUBSCRIPTION_BYTES)
                value = fallback();
            if (!value) continue;
            bytes += Buffer.byteLength(value) + 1;
            if (bytes > MAX_SUBSCRIPTION_BYTES) break;
            target.push(value);
        }
        if (!includeLocations) {
            return before.length ? '[' + before.join(',') + ']' : body;
        }
        return '[' + [...before, body.trim().slice(1, -1), ...after].join(',') + ']';
    }

    private inactiveGeofileTemplate(host: ResolvedProxyConfig, template: Record<string, unknown>) {
        const base = { inbounds: [], outbounds: [], remarks: host.finalRemark };
        if (!templateGeofilesEnabled(template)) return base;
        const policy = host.metadata.domainRules;
        const geofiles = geofileReferences(template).filter(({ target }) => {
            if (target === 'REJECT') return true;
            if (target === 'DIRECT')
                return policy?.mode !== 'ALLOW_ONLY' || policy.directFallback === true;
            return policy?.mode !== 'ALLOW_ONLY' && target === 'proxy';
        });
        return geofiles.length ? { ...base, remnacust: { geofilesEnabled: true, geofiles } } : base;
    }

    private applyHostDestinationRules(
        host: ResolvedProxyConfig,
        config: XrayJsonConfig,
        proxyTarget: ProxyTarget | undefined,
        isolatedGeofiles = false,
    ): XrayJsonConfig {
        const rules = host.metadata.domainRules;
        const directFallback = rules?.mode === 'ALLOW_ONLY' && rules.directFallback === true;
        if (
            !rules ||
            rules.mode === 'OFF' ||
            !Array.isArray(rules.domains) ||
            (rules.domains.length === 0 && rules.mode === 'DENY')
        ) {
            return config;
        }
        const destinations = rules.domains.filter(
            (domain): domain is string => typeof domain === 'string' && domain.trim().length > 0,
        );
        if (destinations.length === 0 && rules.mode === 'DENY') return config;
        const isIp = (value: string) => isIP(value.split('/')[0]) !== 0;
        const domains = destinations
            .filter((value) => !isIp(value))
            .map((value) => (/^(?:domain|full):/.test(value) ? value : `domain:${value}`));
        const ips = destinations.filter(isIp);
        const openAiVoiceEnabled =
            directFallback &&
            ['chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com'].every((name) =>
                domains.includes(`domain:${name}`),
            );

        const deny = rules.mode === 'DENY';
        if (!deny && destinations.length && !proxyTarget)
            throw new ClientPoolError('xray-route-reference');
        const protocol = directFallback ? 'freedom' : 'blackhole';
        const proxyBalancer =
            proxyTarget && 'balancerTag' in proxyTarget
                ? config.routing?.balancers?.find(({ tag }) => tag === proxyTarget.balancerTag)
                : undefined;
        const outbounds = config.outbounds.map((outbound) => {
            if (deny || !domains.length || !outbound.targetStrategy) return outbound;
            const selected =
                proxyTarget && 'outboundTag' in proxyTarget
                    ? outbound.tag === proxyTarget.outboundTag
                    : proxyBalancer?.fallbackTag === outbound.tag ||
                      proxyBalancer?.selector?.some((prefix) => outbound.tag.startsWith(prefix));
            return selected ? { ...outbound, targetStrategy: 'AsIs' } : outbound;
        });
        let terminalTag = directFallback ? 'remnacust-direct' : 'block';
        while (
            outbounds.some(
                (outbound) =>
                    outbound.tag === terminalTag &&
                    (directFallback || outbound.protocol !== protocol),
            )
        )
            terminalTag = `_${terminalTag}`;
        if (!outbounds.some((outbound) => outbound.tag === terminalTag)) {
            outbounds.push({
                tag: terminalTag,
                protocol,
                ...(directFallback && config.dns && { settings: { domainStrategy: 'UseIP' } }),
            } as Outbound);
        }

        const { script: _script, ...templateRouting } = config.routing ?? {};
        const target = deny ? { outboundTag: terminalTag } : proxyTarget;
        const dnsOutbounds = new Set(
            outbounds.filter((outbound) => outbound.protocol === 'dns').map(({ tag }) => tag),
        );
        const dnsRules = directFallback
            ? (templateRouting.rules?.filter(
                  (rule) => rule.outboundTag && dnsOutbounds.has(rule.outboundTag),
              ) ?? [])
            : [];
        const network = 'tcp,udp' as const;
        const inbounds = config.inbounds?.map((inbound) => {
            if (
                !['http', 'socks', 'mixed', 'dokodemo-door', 'tunnel', 'tun'].includes(
                    inbound.protocol ?? '',
                )
            )
                return inbound;
            const sniffing = inbound.sniffing;
            return {
                ...inbound,
                sniffing: {
                    ...sniffing,
                    enabled: true,
                    routeOnly: deny || !domains.length,
                    metadataOnly: false,
                    destOverride: [
                        ...new Set([...(sniffing?.destOverride ?? []), 'http', 'tls', 'quic']),
                    ],
                    domainsExcluded: [],
                    ipsExcluded: deny ? [] : ips,
                },
            };
        });

        return {
            ...config,
            outbounds,
            ...(inbounds && { inbounds }),
            routing: {
                ...templateRouting,
                domainStrategy: deny ? (templateRouting.domainStrategy ?? 'IPIfNonMatch') : 'AsIs',
                rules: [
                    ...(domains.length ? [{ domain: domains, ...target }] : []),
                    ...(ips.length ? [{ ip: ips, ...target }] : []),
                    ...(openAiVoiceEnabled
                        ? [
                              {
                                  network: 'udp' as const,
                                  port: '3478',
                                  ip: openAiVoice.ranges,
                                  ...target,
                              },
                          ]
                        : []),
                    ...(deny
                        ? (templateRouting.rules ?? [])
                        : [
                              ...(isolatedGeofiles ? (templateRouting.rules ?? []) : dnsRules),
                              { network, outboundTag: terminalTag },
                          ]),
                ],
            },
        };
    }

    private buildOutboundConfig(
        host: ResolvedProxyConfig,
        isExtendedClient: boolean,
        tag = 'proxy',
    ): XrayJsonConfig | null {
        try {
            const outbound = this.buildOutbound(host, tag);

            const config: XrayJsonConfig = {
                remarks: host.finalRemark,
                outbounds: [outbound],
            };

            if (isExtendedClient) {
                config.meta = {
                    alwaysAvailable: host.metadata.alwaysAvailable === true,
                    isRemark: host.metadata.uuid === '00000000-0000-0000-0000-000000000000',
                    serverDescription: Buffer.from(
                        host.clientOverrides.serverDescription ?? '',
                        'base64',
                    ).toString(),
                };
            }

            return config;
        } catch (error) {
            this.logger.error(`Error creating config for host: ${error}`);
            return null;
        }
    }

    private buildOutbound(host: ResolvedProxyConfig, tag: string): Outbound {
        if (host.clientOverrides.selectionOnly)
            throw new ClientPoolError('unbound-autoselect-source');
        const outbound: Outbound = {
            tag,
            protocol: host.protocol,
            settings: this.buildProtocolSettings(host),
            streamSettings: this.buildStreamSettings(host),
        };

        if (host.protocol !== 'masque' && isNonEmptyObject(host.mux)) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { smux: _, ...mux } = host.mux;
            if (Object.keys(mux).length > 0) {
                outbound.mux = mux;
            }
        }

        return applyHostMapper(outbound, host.clientOverrides.mapper.xrayJson, host);
    }

    private buildTransportEntry(host: ResolvedProxyConfig): object {
        switch (host.transport) {
            case 'ws':
                return { wsSettings: TRANSPORT_BUILDERS.ws(host) };
            case 'httpupgrade':
                return { httpupgradeSettings: TRANSPORT_BUILDERS.httpupgrade(host) };
            case 'tcp':
                return { tcpSettings: TRANSPORT_BUILDERS.tcp(host) };
            case 'masque':
                return { masqueSettings: structuredClone(host.transportOptions.settings) };
            case 'xdrive':
                return { xdriveSettings: structuredClone(host.transportOptions.settings) };
            case 'xera-http':
                return { xeraHttpSettings: structuredClone(host.transportOptions.settings) };
            case 'xhttp':
                return { xhttpSettings: TRANSPORT_BUILDERS.xhttp(host) };
            case 'grpc':
                return { grpcSettings: TRANSPORT_BUILDERS.grpc(host) };
            case 'kcp':
                return { kcpSettings: TRANSPORT_BUILDERS.kcp(host) };
            case 'hysteria':
                return { hysteriaSettings: TRANSPORT_BUILDERS.hysteria(host) };
        }
    }

    private buildProtocolSettings(host: ResolvedProxyConfig): object {
        switch (host.protocol) {
            case 'masque':
                return {
                    address: host.address,
                    port: host.port,
                    remoteDNS: host.protocolOptions.remoteDNS,
                };
            case 'vless':
                return PROTOCOL_BUILDERS.vless(host);
            case 'trojan':
                return PROTOCOL_BUILDERS.trojan(host);
            case 'shadowsocks':
                return PROTOCOL_BUILDERS.shadowsocks(host);
            case 'hysteria':
                return PROTOCOL_BUILDERS.hysteria(host);
        }
    }

    private buildSecurityEntry(host: ResolvedProxyConfig): object {
        switch (host.security) {
            case 'tls':
                return {
                    security: 'tls',
                    tlsSettings: buildTlsSettings(host),
                };
            case 'reality':
                return {
                    security: 'reality',
                    realitySettings: buildRealitySettings(host),
                };
            case 'none':
                return { security: 'none' };
            default:
                return {};
        }
    }

    private buildStreamSettings(host: ResolvedProxyConfig): StreamSettings {
        return {
            network: host.transport,
            ...this.buildTransportEntry(host),
            ...this.buildSecurityEntry(host),
            ...(host.streamOverrides.sockopt && { sockopt: host.streamOverrides.sockopt }),
            ...(host.streamOverrides.finalMask && { finalmask: host.streamOverrides.finalMask }),
        };
    }

    private injectedTag(
        host: ResolvedProxyConfig,
        options: Pick<TInjectHostsEntry, 'tagPrefix' | 'useHostRemarkAsTag' | 'useHostTagAsTag'>,
        index: number,
    ): string {
        if (options.useHostRemarkAsTag) return host.finalRemark;
        if (options.useHostTagAsTag) return host.metadata.tags[0] || host.finalRemark;
        const prefix = options.tagPrefix ?? 'proxy';
        return index === 0 ? prefix : `${prefix}-${index + 1}`;
    }

    private buildTaggedOutbounds(
        hosts: ResolvedProxyConfig[],
        options: Pick<TInjectHostsEntry, 'tagPrefix' | 'useHostRemarkAsTag' | 'useHostTagAsTag'>,
    ): Outbound[] {
        return hosts.map((host, index) =>
            this.buildOutbound(host, this.injectedTag(host, options, index)),
        );
    }

    private addHostRoutes(config: XrayJsonConfig, hosts: ResolvedProxyConfig[]): XrayJsonConfig {
        const targets = new Set<string>();
        for (const rule of config.routing?.rules ?? []) {
            const tag = rule.outboundTag;
            if (
                typeof tag === 'string' &&
                /^host:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(tag)
            )
                targets.add(tag);
        }
        if (!targets.size) return config;
        if (targets.size > 32) throw new ClientPoolError('geofile-host-limit');
        const outbounds = [...(config.outbounds ?? [])];
        for (const tag of targets) {
            if (outbounds.some((item) => item.tag === tag))
                throw new ClientPoolError('geofile-host-conflict');
            const host = hosts.find((item) => item.metadata.uuid === tag.slice(5));
            if (
                !host ||
                host.metadata.activeExpiryRemark ||
                host.metadata.isDisabled ||
                host.metadata.excludeFromSubscriptionTypes.includes('XRAY_JSON') ||
                host.clientOverrides.selectionOnly
            )
                throw new ClientPoolError('geofile-host-unavailable');
            outbounds.push(this.buildOutbound(host, tag));
        }
        return { ...config, outbounds };
    }

    private async matchPoolRegex(
        pattern: string,
        input: string,
        budget: number | { remainingMs: number; matches: Map<string, boolean> },
    ): Promise<boolean> {
        if (typeof budget === 'number') return configuredRegex.test(pattern, input, '', budget);
        const key = JSON.stringify([pattern, input]);
        const cached = budget.matches.get(key);
        if (cached !== undefined) return cached;
        const started = performance.now();
        try {
            const result = await configuredRegex.test(
                pattern,
                input,
                '',
                Date.now() + Math.max(0, Math.floor(budget.remainingMs)),
            );
            if (budget.matches.size >= 256)
                budget.matches.delete(budget.matches.keys().next().value!);
            budget.matches.set(key, result);
            return result;
        } finally {
            budget.remainingMs = Math.max(0, budget.remainingMs - (performance.now() - started));
        }
    }

    private async resolveHosts(
        entry: TInjectHostsEntry,
        selectFrom: TRemnawaveInjectorSelectFrom,
        host: ResolvedProxyConfig,
        allHosts: ResolvedProxyConfig[],
        deadline: number | { remainingMs: number; matches: Map<string, boolean> },
        priorityPrefixes: readonly string[] = [],
    ): Promise<ResolvedProxyConfig[]> {
        const selector = entry.selector;
        const source = selectFrom ?? 'HIDDEN';
        // A pool must obey the same host restrictions as standalone profiles.
        allHosts = allHosts.filter(
            (candidate) =>
                !candidate.metadata.activeExpiryRemark &&
                !candidate.metadata.isDisabled &&
                !candidate.metadata.excludeFromSubscriptionTypes?.includes('XRAY_JSON'),
        );
        const recipientUuid = host.metadata.uuid;
        let candidates: ResolvedProxyConfig[] = [];
        switch (source) {
            case 'ALL':
                candidates = allHosts.filter((h) => h.metadata.uuid !== recipientUuid);
                break;
            case 'HIDDEN':
                candidates = allHosts.filter(
                    (h) => h.metadata.isHidden && h.metadata.uuid !== recipientUuid,
                );
                break;
            case 'NOT_HIDDEN':
                candidates = allHosts.filter(
                    (h) => !h.metadata.isHidden && h.metadata.uuid !== recipientUuid,
                );
                break;
        }

        const choose = (eligible: ResolvedProxyConfig[]) => {
            if (priorityPrefixes.length && (entry.mode === 'random' || entry.mode === 'group')) {
                const ordered = selectInjectHosts(entry, eligible, undefined, true);
                if (
                    ordered.some((member, index) =>
                        priorityPrefixes.some((prefix) =>
                            this.injectedTag(member, entry, index).startsWith(prefix),
                        ),
                    )
                )
                    return ordered;
            }
            return selectInjectHosts(entry, eligible);
        };
        switch (selector.type) {
            case 'uuids':
            case 'tags':
                return choose(candidates);

            case 'remarkRegex': {
                const selected: ResolvedProxyConfig[] = [];
                for (const candidate of candidates) {
                    if (
                        await this.matchPoolRegex(selector.pattern, candidate.finalRemark, deadline)
                    )
                        selected.push(candidate);
                }
                return choose(selected);
            }

            case 'sameTagAsRecipient':
                return choose(
                    candidates.filter(
                        (h) =>
                            h.metadata.tags.length > 0 &&
                            host.metadata.tags.length > 0 &&
                            h.metadata.tags.some((t) => host.metadata.tags.includes(t)),
                    ),
                );

            case 'tagRegex': {
                const selected: ResolvedProxyConfig[] = [];
                for (const candidate of candidates) {
                    for (const tag of candidate.metadata.tags) {
                        if (await this.matchPoolRegex(selector.pattern, tag, deadline)) {
                            selected.push(candidate);
                            break;
                        }
                    }
                }
                return choose(selected);
            }
        }
    }

    private async applyRemnawaveInjector(
        baseTemplate: XrayJsonConfig,
        host: ResolvedProxyConfig,
        allHosts: ResolvedProxyConfig[],
        isExtendedClient: boolean,
        deadline: number | { remainingMs: number; matches: Map<string, boolean> },
        candidates?: ResolvedProxyConfig[],
        bindAutoselect?: IGenerateConfigParams['bindAutoselect'],
        selections?: IGenerateConfigParams['autoselectSelections'],
        selectionScope = 'default',
        onEmptyPool?: (pool: number) => void,
    ): Promise<XrayJsonConfig | null> {
        const { remnawave: injector, ...template } = baseTemplate;
        if (!injector) return null;
        if (!injector.injectHosts && !injector.addVirtualHostAsOutbound) return null;

        const injectedOutbounds = injector.addVirtualHostAsOutbound
            ? [this.buildOutbound(host, 'proxy')]
            : [];
        let firstSource: ResolvedProxyConfig | undefined;
        const priorityPrefixes = (template.routing?.balancers ?? [])
            .filter(
                ({ strategy }: { strategy?: { type?: string } }) => strategy?.type === 'priority',
            )
            .flatMap((balancer) => balancer.selector ?? [])
            .filter((prefix): prefix is string => typeof prefix === 'string' && prefix.length > 0);

        for (const [index, entry] of (injector.injectHosts ?? []).entries()) {
            const selectionKey = JSON.stringify([host.metadata.uuid, selectionScope, index]);
            const pool = candidates ?? allHosts;
            const pick = (available: ResolvedProxyConfig[]) =>
                this.resolveHosts(
                    entry,
                    entry.selectFrom,
                    host,
                    available,
                    deadline,
                    priorityPrefixes,
                );
            const cached = selections?.get(selectionKey);
            let picked = cached ?? (await pick(pool));
            const bind = async (sources: ResolvedProxyConfig[]) => {
                if (!bindAutoselect || sources.length === 0) return sources;
                const resolved = await bindAutoselect(
                    host.metadata.uuid,
                    sources.map((source) => source.metadata.uuid),
                );
                const byId = new Map(resolved.map((source) => [source.metadata.uuid, source]));
                return filterPoolAddresses(
                    entry,
                    sources.flatMap((source) => {
                        const match = byId.get(source.metadata.uuid);
                        return match ? [match] : [];
                    }),
                );
            };
            let selected = await bind(picked);
            if (
                !cached &&
                picked.length &&
                !selected.length &&
                (entry.mode === 'random' || entry.mode === 'group')
            ) {
                const unavailable = new Set(picked.map((source) => source.metadata.uuid));
                picked = await pick(
                    pool.filter((source) => !unavailable.has(source.metadata.uuid)),
                );
                selected = await bind(picked);
            }
            selections?.set(selectionKey, picked);
            // A new bounded pool with no eligible member must not emit an invalid balancer
            // or silently fall back to the recipient's placeholder address.
            if (
                (entry.mode || (entry.addressFamily && entry.addressFamily !== 'any')) &&
                selected.length === 0
            ) {
                onEmptyPool?.(index + 1);
                return null;
            }
            firstSource ??= selected[0];
            injectedOutbounds.push(
                ...this.buildTaggedOutbounds(selected, {
                    tagPrefix: entry.tagPrefix,
                    useHostRemarkAsTag: entry.useHostRemarkAsTag,
                    useHostTagAsTag: entry.useHostTagAsTag,
                }),
            );
        }

        const config: XrayJsonConfig = {
            ...template,
            outbounds: [...injectedOutbounds, ...template.outbounds],
            remarks: host.finalRemark,
        };

        if (isExtendedClient) {
            config.meta = {
                alwaysAvailable: host.metadata.alwaysAvailable === true,
                isRemark: host.metadata.uuid === '00000000-0000-0000-0000-000000000000',
                serverDescription: Buffer.from(
                    host.clientOverrides.serverDescription ?? '',
                    'base64',
                ).toString(),
            };
        }

        const selectedPolicy = firstSource?.metadata.domainRules;
        if (injectedOutbounds.length === 1 && selectedPolicy?.mode === 'ALLOW_ONLY') {
            const ownerPolicy = host.metadata.domainRules;
            const domainRules = {
                ...routeDestinations(ownerPolicy, selectedPolicy),
                directFallback:
                    !ownerPolicy || ownerPolicy.mode === 'OFF'
                        ? selectedPolicy.directFallback
                        : ownerPolicy.directFallback,
            };
            const {
                observatory: _observatory,
                burstObservatory: _burstObservatory,
                ...single
            } = config as XrayJsonConfig & { observatory?: unknown; burstObservatory?: unknown };
            const { balancers: _balancers, ...routing } = config.routing ?? {};
            const outbound = injectedOutbounds[0];
            return this.applyHostDestinationRules(
                { ...host, metadata: { ...host.metadata, domainRules } },
                {
                    ...single,
                    routing,
                    outbounds: [
                        outbound,
                        ...template.outbounds.filter(({ protocol }) => protocol === 'dns'),
                    ],
                },
                { outboundTag: outbound.tag },
            );
        }

        const defaultPoolRule = template.routing?.rules?.find(
            (rule) =>
                rule.network === 'tcp,udp' &&
                Object.keys(rule).every((key) =>
                    ['type', 'ruleTag', 'network', 'outboundTag', 'balancerTag'].includes(key),
                ),
        );
        const defaultPool = template.routing?.balancers?.find(
            (balancer) =>
                balancer.tag === defaultPoolRule?.balancerTag &&
                balancer.selector?.some((prefix) =>
                    injectedOutbounds.some((outbound) => outbound.tag.startsWith(prefix)),
                ),
        );
        const proxy =
            injectedOutbounds.find((outbound) => outbound.tag === defaultPoolRule?.outboundTag) ??
            injectedOutbounds[0];
        const proxyTarget = defaultPool?.tag
            ? { balancerTag: defaultPool.tag }
            : proxy && { outboundTag: proxy.tag };
        return this.applyHostDestinationRules(host, config, proxyTarget);
    }
}
