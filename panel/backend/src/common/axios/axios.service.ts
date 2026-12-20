import { ERRORS } from '@contract/constants';
import axios, {
    AxiosError,
    AxiosInstance,
    AxiosRequestConfig,
    AxiosResponse,
    RawAxiosRequestHeaders,
} from 'axios';
import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { constants as zlibConstants, zstdCompress, ZstdOptions } from 'node:zlib';

import { Injectable, Logger } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';

import {
    AddUserCommand,
    AddUsersCommand,
    BlockIpsCommand,
    CollectReportsCommand,
    DropIpsCommand,
    DropUsersConnectionsCommand,
    GetAllInboundsStatsCommand,
    GetAllOutboundsStatsCommand,
    GetCombinedStatsCommand,
    GetGeocheckCommand,
    GetNetworkAddressesCommand,
    GetNodeHealthCheckCommand,
    GetSystemStatsCommand,
    GetUserIpListCommand,
    GetUsersIpListCommand,
    GetUsersStatsCommand,
    RecreateTablesCommand,
    RemoveUserCommand,
    RemoveUsersCommand,
    StartXrayCommand,
    StopXrayCommand,
    SyncCommand,
    UnblockIpsCommand,
} from '@remnawave/node-contract';

import { TypedConfigService } from '@common/config/app-config/typed-config.service';
import { RawCacheService } from '@common/raw-cache';
import { prettyBytesUtil } from '@common/utils/bytes';
import { deriveSni } from '@common/utils/certs';
import { formatExecutionTime, getTime } from '@common/utils/get-elapsed-time';
import {
    nodeLacksNetworkAddressInventory,
    nodeSupportsBulkUsers,
    nodeSupportsCompression,
    nodeSupportsPlugins,
    nodeSupportsWrappedConfig,
} from '@common/utils/node-version';
import { customCoreConfigPaths, withCoreFlavor } from '@common/xray-mode/xray-mode-policy';
import { XrayModeService } from '@common/xray-mode/xray-mode.service';

import { GetNodeJwtCommand } from '@modules/keygen/commands/get-node-jwt';

import { recoveryFenceSchema, type RecoveryFence } from '../host-policy/quota-recovery-fence';
import {
    recoveryPolicyTransportProof,
    RECOVERY_POLICY_PROOF_HEADER,
    parseRecoveryPolicyTransportProof,
    recoveryPolicyRequestSchema,
    recoveryPolicyReplyMatches,
    type RecoveryPolicyRequest,
    type RecoveryPolicyReply,
} from '../host-policy/quota-recovery-policy';
import {
    recoveryReleaseRequestSchema,
    recoveryReleaseReplyMatches,
    type RecoveryReleaseRequest,
    type RecoveryReleaseReply,
} from '../host-policy/quota-recovery-release';
import {
    recoveryQuiescenceReplySchema,
    recoveryQuiescenceReplyMatches,
} from '../host-policy/recovery-quiescence';
import {
    recoveryUsageAckRequest,
    recoveryUsageAckMatches,
    type RecoveryUsageAckRequest,
    type RecoveryUsageAckReply,
} from '../host-policy/recovery-usage-ack';
import {
    recoveryUsageSampleRequest,
    recoveryUsageSampleMatches,
    type RecoveryUsageSampleRequest,
    type RecoveryUsageSampleReply,
} from '../host-policy/recovery-usage-sample';
import { fail, ok, TResult } from '../types';
import {
    INodeConnectionOpts,
    INodeRequestOpts,
    IMtlsOptions,
    INodeStartResponse,
    INodeSystemStatsResponse,
} from './axios.interfaces';
import { MtlsSocksProxyAgent } from './mtls-agent';
import {
    NodeControlRouteResolver,
    NodeRouteRegistry,
    NodeRouteBusyError,
    NodeRouteDisabledError,
    normalizeNodeAddress,
    nodeUsesLegacyHttp,
    routeCandidates,
    routeFailure,
    routeRevision,
    type NodeRouteConfiguration,
    type ConnectionRoute,
} from './node-control-route';

const EMPTY_BODY: Readonly<Record<string, never>> = {};
const MAX_NODE_ERROR_LENGTH = 2000;
const ZSTD_HEADERS: RawAxiosRequestHeaders = { 'Content-Encoding': 'zstd' };
const HOST_POLICY_PATH = '/node/xray/host-policy';

type NodeCallResult<T> = TResult<T> & { nodeControlRevision?: string };
type NodeVersionResult = NodeCallResult<string> & { strictPluginAck?: boolean };
type NodeRequestOpts = INodeRequestOpts & { nodeControlRevision?: string };

function isCoreManagementBusy(error: unknown, sessionRead = false): boolean {
    return (
        error instanceof AxiosError &&
        error.response?.status === 503 &&
        error.response.data?.statusCode === 503 &&
        error.response.data?.error === 'Service Unavailable' &&
        (error.response.data?.message ===
            'Core configuration is changing; retry after synchronization' ||
            (sessionRead &&
                error.response.data?.message ===
                    'Xray Core is not ready; retry after synchronization'))
    );
}

const zstdCompressAsync = promisify(zstdCompress);

const ZSTD_OPTIONS: ZstdOptions = {
    params: {
        [zlibConstants.ZSTD_c_compressionLevel]: 1,
        [zlibConstants.ZSTD_c_enableLongDistanceMatching]: 1,
        [zlibConstants.ZSTD_c_windowLog]: 25,
    },
    chunkSize: 1024 * 1024,
};

@Injectable()
export class AxiosService {
    private initialization?: Promise<void>;
    private readonly recoveryProofs = new Map<string, string>();
    private rememberRecoveryProof(opts: INodeConnectionOpts, status: unknown) {
        const key = this.connectionKey(opts);
        this.recoveryProofs.delete(key);
        try {
            const proof = recoveryPolicyTransportProof(
                status as Parameters<typeof recoveryPolicyTransportProof>[0],
            );
            if (proof) {
                if (this.recoveryProofs.size >= 10000) {
                    const oldest = this.recoveryProofs.keys().next().value;
                    if (oldest !== undefined) this.recoveryProofs.delete(oldest);
                }
                this.recoveryProofs.set(key, proof);
            }
        } catch {
            /* An unverified status cannot supply a transport binding. */
        }
    }

    private readonly nodeVersions = new Map<
        string,
        { version: string; expires: number; strictPluginAck: boolean }
    >();
    private readonly versionRequests = new Map<string, Promise<NodeVersionResult>>();

    private connectionKey(opts: INodeConnectionOpts): string {
        return JSON.stringify([opts.uuid, opts.address, opts.port, opts.proxyUrl]);
    }

    private versionKey(opts: INodeConnectionOpts, nodeControlRevision?: string): string {
        return this.routeRegistry
            ? JSON.stringify([opts.uuid, nodeControlRevision])
            : this.connectionKey(opts);
    }

    private inboundTagsKey(opts: INodeConnectionOpts): string {
        return `remnacust:node-api:inbounds:${createHash('sha256').update(this.connectionKey(opts)).digest('hex')}`;
    }

    private rememberVersion(
        opts: INodeConnectionOpts,
        version: string,
        strictPluginAck?: boolean,
        nodeControlRevision?: string,
    ): void {
        if (this.routeRegistry && !nodeControlRevision) return;
        const key = this.versionKey(opts, nodeControlRevision);
        const previous = this.nodeVersions.get(key);
        this.nodeVersions.delete(key);
        if (this.nodeVersions.size >= 1000)
            this.nodeVersions.delete(this.nodeVersions.keys().next().value!);
        this.nodeVersions.set(key, {
            version,
            expires: Date.now() + 60_000,
            strictPluginAck: strictPluginAck ?? previous?.strictPluginAck ?? false,
        });
    }

    private async readNodeControlRevision(
        opts: INodeConnectionOpts,
    ): Promise<TResult<string | undefined>> {
        try {
            const registered = await this.routeRegistry?.get(opts);
            if (registered && (registered.isDisabled || routeCandidates(registered).length === 0))
                throw new NodeRouteDisabledError();
            return ok(registered && (registered.revision ?? routeRevision(registered)));
        } catch (error) {
            if (error instanceof NodeRouteBusyError || error instanceof NodeRouteDisabledError)
                return { isOk: false, code: error.code, message: error.message };
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                    error instanceof Error
                        ? error.message.slice(0, 500)
                        : 'Node version context is unavailable',
                ),
            );
        }
    }

    private async getNodeVersion(
        opts: INodeConnectionOpts,
        expectedControlRevision?: string,
    ): Promise<NodeVersionResult> {
        const context = await this.readNodeControlRevision(opts);
        if (!context.isOk) return context;
        const nodeControlRevision = context.response;
        if (
            this.routeRegistry &&
            expectedControlRevision !== undefined &&
            expectedControlRevision !== nodeControlRevision
        ) {
            const error = new NodeRouteBusyError(
                'Node desired state changed before configuration delivery',
            );
            return { isOk: false, code: error.code, message: error.message };
        }
        const key = this.versionKey(opts, nodeControlRevision);
        const known = this.nodeVersions.get(key);
        if (known && known.expires > Date.now())
            return {
                ...ok(known.version),
                ...(nodeControlRevision && { nodeControlRevision }),
                strictPluginAck: known.strictPluginAck,
            };
        const existing = this.versionRequests.get(key);
        if (existing) return existing;
        const request = this.getNodeHealth(opts, nodeControlRevision)
            .then((result): NodeVersionResult =>
                result.isOk
                    ? {
                          ...ok(result.response.nodeVersion),
                          ...(result.nodeControlRevision && {
                              nodeControlRevision: result.nodeControlRevision,
                          }),
                          strictPluginAck: result.response.pluginSyncAckSupported === true,
                      }
                    : result,
            )
            .finally(() => this.versionRequests.delete(key));
        this.versionRequests.set(key, request);
        return request;
    }
    public nodeRuntime(opts: INodeConnectionOpts): Promise<TResult<unknown>> {
        return this.request<{ response: unknown }>({
            label: 'NODE RUNTIME',
            opts,
            path: '/node/stats/runtime',
            method: 'get',
            timeout: 6000,
            logAxiosError: false,
        });
    }
    public async hostPolicy<T>(
        opts: INodeConnectionOpts,
        data?: unknown,
        recoveryProof?: string,
        maxResponseBytes?: number,
    ): Promise<TResult<T>> {
        if (recoveryProof !== undefined) {
            try {
                if (!data) throw new Error('Unexpected recovery policy proof');
                parseRecoveryPolicyTransportProof(recoveryProof);
            } catch {
                return fail(
                    ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid recovery policy proof'),
                );
            }
        }
        const result = await this.request<{ response: T }>({
            label: 'HOST POLICY',
            opts,
            maxResponseBytes,
            ...(recoveryProof === undefined ? {} : { recoveryProof }),
            path: HOST_POLICY_PATH,
            method: data ? 'post' : 'get',
            data,
            timeout: 8_000,
            logAxiosError: false,
        });
        if (!data && result.isOk) this.rememberRecoveryProof(opts, result.response);
        return result;
    }
    public async hostQuotaState<T>(opts: INodeConnectionOpts, data: unknown): Promise<TResult<T>> {
        return this.request<{ response: T }>({
            label: 'HOST QUOTA STATE',
            opts,
            path: '/node/xray/host-policy/quota-state',
            method: 'post',
            data,
            timeout: 8_000,
            logAxiosError: false,
        });
    }
    public async hostQuotaSnapshot<T>(
        opts: INodeConnectionOpts,
        data: unknown,
    ): Promise<TResult<T>> {
        return this.request<{ response: T }>({
            label: 'HOST QUOTA SNAPSHOT',
            opts,
            path: '/node/xray/host-policy/quota-snapshot',
            method: 'post',
            data,
            timeout: 18_000,
            maxResponseBytes: 48 * 1024 * 1024,
            logAxiosError: false,
        });
    }
    public async hostQuotaRecoveryFence<T>(
        opts: INodeConnectionOpts,
        data: unknown,
    ): Promise<TResult<T>> {
        return this.request<{ response: T }>({
            label: 'HOST QUOTA RECOVERY PAUSE',
            opts,
            path: '/node/xray/host-policy/quota-recovery-fence',
            method: 'post',
            data,
            timeout: 8_000,
            maxResponseBytes: 16 * 1024,
            logAxiosError: false,
        });
    }
    public async hostQuotaRecoveryPolicy(
        opts: INodeConnectionOpts,
        data: RecoveryPolicyRequest,
    ): Promise<TResult<RecoveryPolicyReply>> {
        const parsed = recoveryPolicyRequestSchema.safeParse(data);
        if (!parsed.success)
            return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid recovery policy request'));
        const result = await this.request<{ response: RecoveryPolicyReply }>({
            label: 'HOST QUOTA RECOVERY POLICY',
            opts,
            path: '/node/xray/host-policy/quota-recovery-policy',
            method: 'post',
            data: parsed.data,
            timeout: 18_000,
            maxResponseBytes: 16 * 1024,
            logAxiosError: false,
        });
        if (!result.isOk) return result;
        if (!recoveryPolicyReplyMatches(parsed.data, result.response))
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Recovery policy acknowledgement changed'),
            );
        return result;
    }
    // Called only by a durable financially approved recovery delivery job.
    // No automatic policy/receipt path invokes this transition.
    public async hostQuotaRecoveryRelease(
        opts: INodeConnectionOpts,
        data: RecoveryReleaseRequest,
        previous: RecoveryFence,
    ): Promise<TResult<RecoveryReleaseReply>> {
        const parsed = recoveryReleaseRequestSchema.safeParse(data),
            prior = recoveryFenceSchema.safeParse(previous);
        if (
            !parsed.success ||
            !prior.success ||
            prior.data.state !== 'FENCED' ||
            prior.data.digest !== parsed.data.previous ||
            prior.data.generation !== parsed.data.generation
        )
            return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid recovery release source'));
        const result = await this.request<{ response: RecoveryReleaseReply }>({
            label: 'HOST QUOTA RECOVERY RELEASE',
            opts,
            path: '/node/xray/host-policy/quota-recovery-release',
            method: 'post',
            data: parsed.data,
            timeout: 18000,
            maxResponseBytes: 16 * 1024,
            logAxiosError: false,
        });
        if (!result.isOk) return result;
        if (!recoveryReleaseReplyMatches(parsed.data, prior.data, result.response))
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Recovery release acknowledgement changed'),
            );
        return result;
    }
    public async usageReceipt<T>(opts: INodeConnectionOpts, data: unknown): Promise<TResult<T>> {
        const ack = (data as { action?: unknown } | null)?.action === 'ack';
        const key = this.connectionKey(opts);
        const proof = ack ? this.recoveryProofs.get(key) : undefined;
        const send = (binding?: string) =>
            this.request<{ response: T }>({
                label: 'NODE USAGE RECEIPT',
                opts,
                path: '/node/xray/usage-receipts',
                method: 'post',
                data,
                ...(binding === undefined ? {} : { recoveryProof: binding }),
                timeout: 18000,
                maxResponseBytes: 16 * 1024 * 1024,
                logAxiosError: false,
            });
        const result = await send(proof);
        if (!ack || result.isOk) return result;
        // The node always validates its current gate. Normal ACKs need no
        // additional status read; a changed binding refreshes on rejection.
        const status =
            await this.hostPolicy<Parameters<typeof recoveryPolicyTransportProof>[0]>(opts);
        if (!status.isOk) return result;
        const refreshed = this.recoveryProofs.get(key);
        if (!refreshed || refreshed === proof) return result;
        // One bounded retry, preserving the exact original frame and digest.
        return send(refreshed);
    }
    public async usageRecoveryAck(
        opts: INodeConnectionOpts,
        data: RecoveryUsageAckRequest,
    ): Promise<TResult<RecoveryUsageAckReply>> {
        const parsed = recoveryUsageAckRequest.safeParse(data);
        if (!parsed.success)
            return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid recovery receipt request'));
        const result = await this.request<{ response: RecoveryUsageAckReply }>({
            label: 'RECOVERY USAGE ACK',
            opts,
            path: '/node/xray/usage-receipts/recovery-ack',
            method: 'post',
            data: parsed.data,
            timeout: 30000,
            maxResponseBytes: 16 * 1024,
            logAxiosError: false,
        });
        if (!result.isOk) return result;
        if (!recoveryUsageAckMatches(parsed.data, result.response))
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Recovery receipt acknowledgement changed'),
            );
        return result;
    }
    public async usageRecoverySample(
        opts: INodeConnectionOpts,
        data: RecoveryUsageSampleRequest,
    ): Promise<TResult<RecoveryUsageSampleReply>> {
        const parsed = recoveryUsageSampleRequest.safeParse(data);
        if (!parsed.success)
            return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid prepared recovery sample'));
        const result = await this.request<{ response: RecoveryUsageSampleReply }>({
            label: 'RECOVERY USAGE SAMPLE',
            opts,
            path: '/node/xray/usage-receipts/recovery-sample',
            method: 'post',
            data: parsed.data,
            timeout: 30000,
            maxResponseBytes: 16 * 1024 * 1024,
            logAxiosError: false,
        });
        if (!result.isOk) return result;
        if (!recoveryUsageSampleMatches(parsed.data, result.response))
            return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage('Prepared recovery sample changed'));
        return result;
    }
    public async usageRecoveryQuiescence(
        opts: INodeConnectionOpts,
        data: RecoveryUsageSampleRequest,
    ) {
        const parsed = recoveryUsageSampleRequest.safeParse(data);
        if (!parsed.success)
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Invalid recovery quiescence request'),
            );
        const result = await this.request<{ response: { witness: unknown } }>({
            label: 'RECOVERY QUIESCENCE',
            opts,
            path: '/node/xray/usage-receipts/recovery-quiescence',
            method: 'post',
            data: parsed.data,
            timeout: 18000,
            maxResponseBytes: 16384,
            logAxiosError: false,
        });
        if (!result.isOk) return result;
        const decoded = recoveryQuiescenceReplySchema.safeParse(result.response);
        if (!decoded.success || !recoveryQuiescenceReplyMatches(parsed.data, decoded.data))
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Recovery quiescence binding changed'),
            );
        return { isOk: true as const, response: decoded.data };
    }
    public async usageArchive<T>(opts: INodeConnectionOpts, data: unknown): Promise<TResult<T>> {
        return this.request<{ response: T }>({
            label: 'NODE USAGE ARCHIVE',
            opts,
            path: '/node/xray/usage-receipts/archive',
            method: 'post',
            data,
            timeout: 18000,
            maxResponseBytes: 20 * 1024 * 1024,
            logAxiosError: false,
        });
    }
    public async managedCore<T>(opts: INodeConnectionOpts, data?: unknown): Promise<TResult<T>> {
        return this.request<{ response: T }>({
            label: 'MANAGED CORE',
            opts,
            path: data ? '/node/xray/managed-core/actions' : '/node/xray/managed-core',
            method: data ? 'post' : 'get',
            data,
            timeout: data ? 15_000 : 8_000,
            logAxiosError: false,
        });
    }
    private readonly logger = new Logger(AxiosService.name);

    public axiosInstance: AxiosInstance;
    private mtlsOptions: IMtlsOptions;
    private servername: string | undefined;
    private readonly socksAgentCache = new Map<string, MtlsSocksProxyAgent>();
    private readonly nodeProxyAgents = new Map<string, string>();
    private nodeRoutes?: NodeControlRouteResolver;

    constructor(
        private readonly commandBus: CommandBus,
        private readonly rawCacheService: RawCacheService,
        private readonly configService: TypedConfigService,
        private readonly routeRegistry?: NodeRouteRegistry,
        private readonly xrayModes?: XrayModeService,
    ) {
        this.axiosInstance = axios.create({
            proxy: false,
            timeout: 45_000,
            // Match the SDK receive ceiling; a compromised node cannot buffer an
            // unlimited HTTP response in the panel, including decompressed bytes.
            maxContentLength: 100_000_000,
            headers: {
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
        });
    }

    public async setJwt() {
        try {
            const result = await this.commandBus.execute(new GetNodeJwtCommand());

            if (!result.isOk) {
                throw new Error(
                    'There are a problem with the JWT token. Please restart Remnawave.',
                );
            }

            const jwt = result.response;

            this.axiosInstance.defaults.headers.common['Authorization'] = `Bearer ${jwt.jwtToken}`;

            this.servername = this.configService.getOrThrow('SERVICE_SNI_VERIFICATION')
                ? deriveSni(jwt.caCert, jwt.jwtPublicKey)
                : undefined;

            this.mtlsOptions = {
                cert: jwt.clientCert,
                key: jwt.clientKey,
                ca: jwt.caCert,
            };

            const httpsAgent = new https.Agent({
                ...this.mtlsOptions,
                checkServerIdentity: () => undefined,
                rejectUnauthorized: true,
                keepAlive: true,
                minVersion: 'TLSv1.3',
                servername: this.servername,
            });

            this.axiosInstance.defaults.httpsAgent = httpsAgent;

            this.logger.log('Interceptor registered');
            this.logger.log(`Node SNI: ${this.servername}`);
        } catch (error) {
            this.logger.error(`Error in onApplicationBootstrap: ${error}`);
            throw error;
        }
    }

    private resolveAgent(proxyUrl: null | string, owner = 'unregistered'): https.Agent {
        const key = createHash('sha256')
            .update(JSON.stringify([owner, proxyUrl]))
            .digest('hex');
        const previous = this.nodeProxyAgents.get(owner);
        if (previous && previous !== key) {
            this.socksAgentCache.get(previous)?.destroy();
            this.socksAgentCache.delete(previous);
            this.nodeProxyAgents.delete(owner);
        }
        if (!proxyUrl) {
            return this.axiosInstance.defaults.httpsAgent as https.Agent;
        }

        const cached = this.socksAgentCache.get(key);
        if (cached) {
            this.socksAgentCache.delete(key);
            this.socksAgentCache.set(key, cached);
            return cached;
        }

        const httpsAgent = new MtlsSocksProxyAgent(proxyUrl, this.mtlsOptions, this.servername);
        if (this.socksAgentCache.size >= 128) {
            const oldest = this.socksAgentCache.keys().next().value!;
            this.socksAgentCache.get(oldest)?.destroy();
            this.socksAgentCache.delete(oldest);
            for (const [node, agent] of this.nodeProxyAgents)
                if (agent === oldest) this.nodeProxyAgents.delete(node);
        }
        this.socksAgentCache.set(key, httpsAgent);
        this.nodeProxyAgents.set(owner, key);

        return httpsAgent;
    }

    private getNodeUrl(url: string, path: string, port: null | number): string {
        const normalized = normalizeNodeAddress(url);
        if (!normalized || (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)))
            throw new Error('Invalid node API address or port');
        const host = isIP(normalized) === 6 ? `[${normalized}]` : normalized;
        const authority = port ? `${host}:${port}` : host;
        // Pre-1.5 nodes used HTTP. Never downgrade after a TLS/authentication error.
        // A tunnel endpoint must be explicitly listed by the operator.
        const legacyHttp = nodeUsesLegacyHttp(normalized, port);
        return `${legacyHttp ? 'http' : 'https'}://${authority}${path}`;
    }

    private extractNodeError(error: AxiosError): string {
        const data = error.response?.data;

        let reason: string | undefined;

        if (typeof data === 'string') {
            reason = data;
        } else if (data && typeof data === 'object') {
            const body = data as { error?: unknown; message?: unknown };

            reason =
                typeof body.message === 'string'
                    ? body.message
                    : typeof body.error === 'string'
                      ? body.error
                      : JSON.stringify(data);
        }

        reason = reason?.trim();

        if (!reason) {
            return error.message;
        }

        return reason.length > MAX_NODE_ERROR_LENGTH
            ? `${reason.slice(0, MAX_NODE_ERROR_LENGTH)}…`
            : reason;
    }

    private async request<TResponse extends { response: unknown }>(
        params: NodeRequestOpts,
    ): Promise<NodeCallResult<TResponse['response']>> {
        const {
            label,
            opts,
            path,
            data,
            compress: useCompression = false,
            handle500 = false,
            internalError = false,
            logAxiosError = true,
            method = 'post',
            timeout,
            maxResponseBytes,
            recoveryProof,
        } = params;

        const deadline = Date.now() + (timeout ?? 45_000);
        const allowDisabled =
            (label === 'STOP XRAY' && path === StopXrayCommand.url) ||
            (label === 'NODE USAGE ARCHIVE' &&
                method === 'post' &&
                path === '/node/xray/usage-receipts/archive');
        let registered: NodeRouteConfiguration | undefined;
        let selected = opts;
        let dispatched = false;
        try {
            // API and scheduler processes also send direct node commands. Only
            // processors initialize eagerly; every caller needs the same mTLS/JWT setup.
            if (!this.mtlsOptions) {
                this.initialization ??= this.setJwt().catch((error) => {
                    this.initialization = undefined;
                    throw error;
                });
                let initializationTimer: ReturnType<typeof setTimeout> | undefined;
                try {
                    await Promise.race([
                        this.initialization,
                        new Promise<never>((_resolve, reject) => {
                            initializationTimer = setTimeout(
                                () =>
                                    reject(
                                        new NodeRouteBusyError(
                                            'Node credentials are temporarily unavailable',
                                        ),
                                    ),
                                Math.max(1, deadline - Date.now()),
                            );
                        }),
                    ]);
                } finally {
                    if (initializationTimer) clearTimeout(initializationTimer);
                }
            }
            if (this.routeRegistry && !params.routeProbe) {
                registered = await this.routeRegistry.get(opts, Math.max(1, deadline - Date.now()));
                if (
                    params.nodeControlRevision !== undefined &&
                    params.nodeControlRevision !==
                        (registered.revision ?? routeRevision(registered))
                )
                    throw new NodeRouteBusyError('Node capabilities changed before dispatch');
                this.nodeRoutes ??= new NodeControlRouteResolver(this.rawCacheService);
                if (registered.isDisabled && !allowDisabled) throw new Error('Node is disabled');
                const candidates = routeCandidates(registered);
                selected =
                    candidates.length === 1
                        ? { ...registered, address: candidates[0] }
                        : await this.nodeRoutes.select(
                              registered,
                              (candidate, budget) => this.probeRoute(candidate, budget),
                              Math.max(1, deadline - Date.now()),
                              allowDisabled,
                          );
                if (
                    !(await this.routeRegistry.isCurrent(
                        registered,
                        allowDisabled,
                        Math.max(1, deadline - Date.now()),
                    ))
                )
                    throw new NodeRouteBusyError(
                        'Node connection configuration changed before dispatch',
                    );
            }
            const url = this.getNodeUrl(selected.address, path, selected.port);
            const httpsAgent = this.resolveAgent(
                selected.proxyUrl,
                registered?.uuid ?? opts.uuid ?? `${opts.address}:${opts.port}`,
            );
            let body: unknown = EMPTY_BODY;
            let headers: RawAxiosRequestHeaders | undefined;

            if (method === 'post') {
                body = data ?? EMPTY_BODY;

                if (
                    useCompression &&
                    nodeSupportsCompression(
                        this.nodeVersions.get(
                            this.versionKey(
                                registered ?? opts,
                                registered && (registered.revision ?? routeRevision(registered)),
                            ),
                        )?.version,
                    )
                ) {
                    const startTime = getTime();
                    const { buffer: compressedData, size } = await this.compressData(data);

                    this.logger.log(
                        `[ZSTD] [${label}] ${formatExecutionTime(startTime)} | ${prettyBytesUtil(size)} -> ${prettyBytesUtil(compressedData.length)}`,
                    );

                    body = compressedData;
                    headers = ZSTD_HEADERS;
                }
            }

            if (recoveryProof !== undefined)
                headers = { ...headers, [RECOVERY_POLICY_PROOF_HEADER]: recoveryProof };

            // A node cannot redirect the panel's authenticated request to another service.
            const config: AxiosRequestConfig = {
                proxy: false,
                headers,
                httpsAgent,
                timeout: Math.max(1, deadline - Date.now()),
                signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
                maxRedirects: 0,
                ...(maxResponseBytes === undefined ? {} : { maxContentLength: maxResponseBytes }),
            };
            if (selected.proxyUrl) {
                const signal = config.signal as AbortSignal;
                config.transport = {
                    request: (
                        options: http.RequestOptions,
                        callback: (response: http.IncomingMessage) => void,
                    ) => {
                        const requestOptions = { ...options, signal, nodeControlSignal: signal };
                        return (options.protocol === 'http:' ? http : https).request(
                            requestOptions,
                            callback,
                        );
                    },
                };
            }
            if (selected.proxyUrl && url.startsWith('http://')) config.httpAgent = httpsAgent;
            if (Date.now() >= deadline)
                throw new Error('Node request deadline exceeded before dispatch');
            dispatched = true;

            const retryConfiguration =
                (method === 'get' && label === 'STOP XRAY' && path === StopXrayCommand.url) ||
                (method === 'post' &&
                    ((label === 'START XRAY' && path === StartXrayCommand.url) ||
                        (label === 'SYNC-NODE-PLUGINS' && path === SyncCommand.url) ||
                        (label === 'HOST POLICY' && path === HOST_POLICY_PATH)));
            const sessionRead =
                (method === 'post' &&
                    label === 'GET IPS LIST' &&
                    path === GetUserIpListCommand.url) ||
                (method === 'get' &&
                    label === 'GET USERS IPS LIST' &&
                    path === GetUsersIpListCommand.url);
            const retryCoreLock =
                sessionRead ||
                retryConfiguration ||
                (method === 'post' &&
                    ((label === 'GET USERS STATS' && path === GetUsersStatsCommand.url) ||
                        (label === 'ADD USER' && path === AddUserCommand.url) ||
                        (label === 'DELETE USER' && path === RemoveUserCommand.url) ||
                        (label === 'DELETE LEGACY USER' && path === RemoveUserCommand.url)));
            let response: AxiosResponse<TResponse>;
            for (let attempt = 0; ; attempt++) {
                try {
                    response =
                        method === 'get'
                            ? await this.axiosInstance.get<TResponse>(url, config)
                            : await this.axiosInstance.post<TResponse>(url, body, config);
                    break;
                } catch (error) {
                    const retryDelay = 75 * 2 ** attempt + Math.floor(Math.random() * 75);
                    if (
                        !retryCoreLock ||
                        attempt >= (retryConfiguration ? 4 : 2) ||
                        deadline - Date.now() <= retryDelay ||
                        !isCoreManagementBusy(error, sessionRead)
                    )
                        throw error;
                    await delay(retryDelay);
                    if (
                        registered &&
                        this.routeRegistry &&
                        !(await this.routeRegistry.isCurrent(
                            registered,
                            allowDisabled,
                            Math.max(1, deadline - Date.now()),
                        ))
                    )
                        throw new NodeRouteBusyError(
                            'Node connection configuration changed before retry',
                        );
                    if (Date.now() >= deadline) throw error;
                }
            }

            if (
                !response.data ||
                !Object.hasOwn(response.data, 'response') ||
                response.data.response === undefined
            ) {
                return fail(
                    ERRORS.NODE_ERROR_WITH_MSG.withMessage('Node returned an invalid API response'),
                );
            }
            if (
                registered &&
                this.routeRegistry &&
                !(await this.routeRegistry.isCurrent(
                    registered,
                    allowDisabled,
                    Math.max(1, deadline - Date.now()),
                ))
            )
                throw new NodeRouteBusyError(
                    'Node connection configuration changed during request',
                );
            if (registered && this.nodeRoutes)
                this.nodeRoutes.confirmed(registered, selected.address);
            return {
                ...ok(response.data.response),
                ...(registered && {
                    nodeControlRevision: registered.revision ?? routeRevision(registered),
                }),
            };
        } catch (error) {
            if (error instanceof NodeRouteBusyError || error instanceof NodeRouteDisabledError)
                return { isOk: false, code: error.code, message: error.message };
            const optionalCapabilityReset =
                method === 'get' &&
                [
                    '/node/xray/host-policy',
                    '/node/stats/runtime',
                    '/node/xray/managed-core',
                    '/node/xray/logs',
                    '/node/stats/network-addresses',
                ].includes(path) &&
                error instanceof AxiosError &&
                !error.response &&
                error.code === 'ECONNRESET';
            if (
                dispatched &&
                registered &&
                this.nodeRoutes &&
                error instanceof AxiosError &&
                !optionalCapabilityReset &&
                (!error.response || error.response.status === 401 || error.response.status === 403)
            ) {
                await this.nodeRoutes
                    .failed(
                        registered,
                        selected.address,
                        routeFailure(error.code, error.response?.status),
                    )
                    .catch(() => undefined);
            }
            if (internalError) {
                return this.failWithInternalError(label, error);
            }

            if (error instanceof AxiosError) {
                if (error.code === 'ERR_CANCELED' && Date.now() >= deadline) {
                    return {
                        ...fail(
                            ERRORS.NODE_ERROR_WITH_MSG.withMessage('Node API request timed out'),
                        ),
                        code: 'ETIMEDOUT',
                    };
                }
                if (logAxiosError) {
                    this.logger.error(`Error in Axios ${label} request: ${error.message}`);
                }

                if (label === 'MANAGED CORE') {
                    const detail = error.response?.status
                        ? `Node API returned HTTP ${error.response.status}`
                        : `Node connection failed (${error.code ?? 'network error'})`;
                    return fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage(detail));
                }

                if (handle500 && error.response?.status === 500) {
                    return fail(
                        ERRORS.NODE_ERROR_500_WITH_MSG.withMessage(this.extractNodeError(error)),
                    );
                }
                if (
                    label === 'START XRAY' &&
                    path === StartXrayCommand.url &&
                    isCoreManagementBusy(error)
                ) {
                    return {
                        isOk: false,
                        code: 'NODE_CORE_MANAGEMENT_BUSY',
                        message: 'Core management is busy',
                    };
                }

                return {
                    ...fail(ERRORS.NODE_ERROR_WITH_MSG.withMessage(error.message)),
                    code: error.response?.status
                        ? `NODE_HTTP_${error.response.status}`
                        : error.code,
                };
            }

            this.logger.error(`Error in ${label}: ${error}`);

            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                    error instanceof Error && error.message.trim()
                        ? error.message.slice(0, 500)
                        : 'Unknown node control error',
                ),
            );
        }
    }

    private async probeRoute(opts: INodeConnectionOpts, timeout: number) {
        const deadline = Date.now() + timeout;
        let result = await this.request<{ response: { isAlive?: unknown; nodeVersion?: unknown } }>(
            {
                label: 'GET NODE HEALTH',
                opts,
                path: GetNodeHealthCheckCommand.url,
                method: 'get',
                timeout,
                routeProbe: true,
                logAxiosError: false,
                maxResponseBytes: 65536,
            },
        );
        if (!result.isOk && ['NODE_HTTP_404', 'NODE_HTTP_405'].includes(result.code ?? '')) {
            const legacy = await this.request<{ response: { isRunning?: unknown } }>({
                label: 'GET LEGACY NODE STATUS',
                opts,
                path: '/node/xray/status',
                method: 'get',
                timeout: Math.max(1, deadline - Date.now()),
                routeProbe: true,
                logAxiosError: false,
                maxResponseBytes: 65536,
            });
            if (!legacy.isOk)
                return {
                    healthy: false,
                    code: routeFailure(
                        legacy.code,
                        legacy.code?.startsWith('NODE_HTTP_')
                            ? Number(legacy.code.slice(10))
                            : undefined,
                    ),
                };
            return {
                healthy: typeof legacy.response?.isRunning === 'boolean',
                code: 'invalid-response' as const,
            };
        }
        if (!result.isOk)
            return {
                healthy: false,
                code: routeFailure(
                    result.code,
                    result.code?.startsWith('NODE_HTTP_')
                        ? Number(result.code.slice(10))
                        : undefined,
                ),
            };
        return { healthy: result.response?.isAlive === true, code: 'invalid-response' as const };
    }

    public async connectionRoute(opts: INodeConnectionOpts): Promise<ConnectionRoute | undefined> {
        if (!this.routeRegistry) return undefined;
        const config = await this.routeRegistry.get(opts);
        this.nodeRoutes ??= new NodeControlRouteResolver(this.rawCacheService);
        return this.nodeRoutes.diagnostics(config);
    }

    /*
     * XRAY MANAGEMENT
     */

    public async startXray(
        data: StartXrayCommand.Request,
        opts: INodeConnectionOpts,
        expectedControlRevision?: string,
    ): Promise<TResult<INodeStartResponse>> {
        const version = await this.getNodeVersion(opts, expectedControlRevision);
        if (!version.isOk) return version;
        if (this.xrayModes) {
            const { mode } = await this.xrayModes.assertCurrent();
            if (mode === 'default' && customCoreConfigPaths(data.xrayConfig).length) {
                return fail(
                    ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                        'The configuration requires custom Xray',
                    ),
                );
            }
            data = {
                ...data,
                xrayConfig: withCoreFlavor(data.xrayConfig, mode),
                internals: {
                    ...data.internals,
                    hashes: {
                        ...data.internals.hashes,
                        emptyConfig: createHash('sha256')
                            .update(JSON.stringify([data.internals.hashes.emptyConfig, mode]))
                            .digest('hex'),
                    },
                },
            };
        }
        const result = await this.request<{ response: INodeStartResponse }>({
            label: 'START XRAY',
            path: StartXrayCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data: nodeSupportsWrappedConfig(version.response) ? data : data.xrayConfig,
            compress: true,
            logAxiosError: false,
            timeout: 60_000,
        });
        if (!result.isOk) return result;
        let response = result.response;
        if (!response || typeof response.isStarted !== 'boolean') {
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Node returned an invalid start response'),
            );
        }
        if (
            !data.internals.forceRestart &&
            !response.isStarted &&
            typeof response.error === 'string' &&
            response.error.includes('Global core settings changed; preserve current sessions')
        ) {
            const [health, stats] = await Promise.all([
                this.getNodeHealth(opts),
                this.getSystemStats(opts),
            ]);
            if (
                health.isOk &&
                health.response.isAlive === true &&
                health.response.xrayInternalStatusCached === true &&
                stats.isOk &&
                stats.response.xrayInfo !== null
            ) {
                response = {
                    ...response,
                    isStarted: true,
                    version: health.response.xrayVersion ?? response.version,
                };
            }
        }
        const actualVersion = response.nodeInformation?.version ?? version.response;
        this.rememberVersion(opts, actualVersion ?? '', undefined, result.nodeControlRevision);
        if (response.isStarted && !response.error) {
            const inbounds = data.xrayConfig.inbounds;
            if (Array.isArray(inbounds)) {
                await this.rawCacheService.setMany([
                    {
                        key: this.inboundTagsKey(opts),
                        value: inbounds
                            .map((inbound) => inbound.tag)
                            .filter((tag): tag is string => typeof tag === 'string'),
                    },
                ]);
            }
        }
        return {
            ...result,
            response: {
                ...response,
                nodeInformation: { version: actualVersion || null },
                system: response.system ?? null,
            },
        };
    }

    public async stopXray(
        opts: INodeConnectionOpts,
    ): Promise<TResult<StopXrayCommand.Response['response']>> {
        return this.request<StopXrayCommand.Response>({
            label: 'STOP XRAY',
            path: StopXrayCommand.url,
            opts,
            method: 'get',
        });
    }

    public async getNodeHealth(
        opts: INodeConnectionOpts,
        nodeControlRevision?: string,
        timeout = 15_000,
    ): Promise<
        NodeCallResult<
            GetNodeHealthCheckCommand.Response['response'] & {
                profileGraphDeliverySupported?: boolean;
                coreLifecycleQueueSupported?: boolean;
            }
        >
    > {
        if (nodeControlRevision === undefined) {
            const context = await this.readNodeControlRevision(opts);
            if (!context.isOk) return context;
            nodeControlRevision = context.response;
        }
        let result = await this.request<{
            response: GetNodeHealthCheckCommand.Response['response'] & {
                profileGraphDeliverySupported?: boolean;
                coreLifecycleQueueSupported?: boolean;
            };
        }>({
            label: 'GET NODE HEALTH',
            path: GetNodeHealthCheckCommand.url,
            opts,
            nodeControlRevision,
            method: 'get',
            logAxiosError: false,
            timeout,
        });
        if (!result.isOk && ['NODE_HTTP_404', 'NODE_HTTP_405'].includes(result.code ?? '')) {
            const legacy = await this.request<{
                response: { isRunning: boolean; version: string | null };
            }>({
                label: 'GET LEGACY NODE STATUS',
                path: '/node/xray/status',
                opts,
                nodeControlRevision,
                method: 'get',
                logAxiosError: false,
                timeout,
            });
            if (!legacy.isOk) return legacy;
            if (!legacy.response || typeof legacy.response.isRunning !== 'boolean') {
                return fail(
                    ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                        'Node returned an invalid status response',
                    ),
                );
            }
            result = {
                ...legacy,
                response: {
                    isAlive: true,
                    xrayInternalStatusCached: legacy.response.isRunning,
                    xrayVersion: legacy.response.version,
                    nodeVersion: '',
                },
            };
        }
        if (!result.isOk) return result;
        if (!result.response || typeof result.response.isAlive !== 'boolean') {
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Node returned an invalid health response'),
            );
        }
        const version =
            typeof result.response.nodeVersion === 'string' ? result.response.nodeVersion : '';
        this.rememberVersion(
            opts,
            version,
            result.response.pluginSyncAckSupported === true,
            result.nodeControlRevision,
        );
        return { ...result, response: { ...result.response, nodeVersion: version } };
    }

    public async getNodeXrayLogs(opts: INodeConnectionOpts): Promise<TResult<{ lines: string[] }>> {
        return this.request<{ response: { lines: string[] } }>({
            label: 'GET NODE XRAY LOGS',
            path: '/node/xray/logs',
            opts,
            method: 'get',
            logAxiosError: false,
            timeout: 15_000,
        });
    }

    /*
     * STATS MANAGEMENT
     */

    public async getUsersStats(
        data: GetUsersStatsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<GetUsersStatsCommand.Response['response']>> {
        return this.request<GetUsersStatsCommand.Response>({
            label: 'GET USERS STATS',
            path: GetUsersStatsCommand.url,
            opts,
            data,
            timeout: 15_000,
        });
    }

    public async getNodeNetworkAddresses(
        opts: INodeConnectionOpts,
        nodeControlRevision: string,
    ): Promise<TResult<GetNetworkAddressesCommand.Response['response']>> {
        const result = await this.request<GetNetworkAddressesCommand.Response>({
            label: 'GET NODE NETWORK ADDRESSES',
            path: GetNetworkAddressesCommand.url,
            opts,
            nodeControlRevision,
            method: 'get',
            timeout: 5_000,
            maxResponseBytes: 65_536,
            logAxiosError: false,
        });
        if (result.isOk || result.code !== 'ECONNRESET') return result;

        const health = await this.getNodeHealth(opts, nodeControlRevision, 3_000);
        if (!health.isOk)
            return ['NODE_ROUTE_BUSY', 'NODE_ROUTE_DISABLED'].includes(health.code ?? '')
                ? health
                : result;
        if (
            health.response.isAlive &&
            nodeLacksNetworkAddressInventory(health.response.nodeVersion)
        )
            return { ...result, code: 'NODE_NETWORK_ADDRESSES_UNSUPPORTED' };
        return result;
    }

    public async getIpsList(
        data: GetUserIpListCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<GetUserIpListCommand.Response['response']>> {
        return this.request<GetUserIpListCommand.Response>({
            label: 'GET IPS LIST',
            path: GetUserIpListCommand.url,
            opts,
            data,
            logAxiosError: false,
            timeout: 5_000,
        });
    }

    public async getUsersIpsList(
        opts: INodeConnectionOpts,
    ): Promise<TResult<GetUsersIpListCommand.Response['response']>> {
        return this.request<GetUsersIpListCommand.Response>({
            label: 'GET USERS IPS LIST',
            path: GetUsersIpListCommand.url,
            opts,
            method: 'get',
            logAxiosError: false,
            timeout: 10_000,
        });
    }

    public async getSystemStats(
        opts: INodeConnectionOpts,
    ): Promise<TResult<INodeSystemStatsResponse>> {
        const result = await this.request<{
            response: INodeSystemStatsResponse & { uptime?: number };
        }>({
            label: 'GET SYSTEM STATS',
            path: GetSystemStatsCommand.url,
            opts,
            method: 'get',
            handle500: true,
            logAxiosError: false,
            timeout: 15_000,
        });
        if (!result.isOk) return result;
        const response = result.response;
        const xray =
            response && (Object.hasOwn(response, 'xrayInfo') ? response.xrayInfo : response);
        if (!response || (xray !== null && (!xray || !Number.isFinite(xray.uptime)))) {
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage('Node returned invalid system statistics'),
            );
        }
        return ok({
            ...response,
            xrayInfo: Object.hasOwn(response, 'xrayInfo')
                ? response.xrayInfo
                : (response as unknown as NonNullable<INodeSystemStatsResponse['xrayInfo']>),
            system: response.system ?? null,
        });
    }

    public async getCombinedStats(
        data: GetCombinedStatsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<GetCombinedStatsCommand.Response['response']>> {
        const result = await this.request<GetCombinedStatsCommand.Response>({
            label: 'GET COMBINED STATS',
            path: GetCombinedStatsCommand.url,
            opts,
            data,
            handle500: true,
            logAxiosError: false,
        });
        if (result.isOk || !['NODE_HTTP_404', 'NODE_HTTP_405'].includes(result.code ?? ''))
            return result;
        const [inbounds, outbounds] = await Promise.all([
            this.request<GetAllInboundsStatsCommand.Response>({
                label: 'GET LEGACY INBOUND STATS',
                path: GetAllInboundsStatsCommand.url,
                opts,
                data,
                handle500: true,
                logAxiosError: false,
            }),
            this.request<GetAllOutboundsStatsCommand.Response>({
                label: 'GET LEGACY OUTBOUND STATS',
                path: GetAllOutboundsStatsCommand.url,
                opts,
                data,
                handle500: true,
                logAxiosError: false,
            }),
        ]);
        if (!inbounds.isOk) return inbounds;
        if (!outbounds.isOk) return outbounds;
        return ok({
            inbounds: inbounds.response.inbounds,
            outbounds: outbounds.response.outbounds,
        });
    }

    public async getGeocheck(
        data: GetGeocheckCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<GetGeocheckCommand.Response['response']>> {
        return this.request<GetGeocheckCommand.Response>({
            label: 'GET GEO CHECK',
            path: GetGeocheckCommand.url,
            opts,
            data,
            handle500: true,
            logAxiosError: false,
            timeout: 55_000,
        });
    }

    /*
     * User management
     */

    public async addUser(
        data: AddUserCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<AddUserCommand.Response['response']>> {
        const version = await this.getNodeVersion(opts);
        if (!version.isOk) return version;
        const userData = nodeSupportsWrappedConfig(version.response)
            ? data
            : {
                  ...data,
                  data: data.data.map((item) =>
                      item.type === 'shadowsocks22'
                          ? { ...item, type: 'shadowsocks2022', key: item.password }
                          : item,
                  ),
              };
        return this.request<AddUserCommand.Response>({
            label: 'ADD USER',
            path: AddUserCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data: userData,
            timeout: 20_000,
        });
    }

    public async deleteUser(
        data: RemoveUserCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<RemoveUserCommand.Response['response']>> {
        const result = await this.request<RemoveUserCommand.Response>({
            label: 'DELETE USER',
            path: RemoveUserCommand.url,
            opts,
            data,
            logAxiosError: false,
            timeout: 20_000,
        });
        if (result.isOk || result.code !== 'NODE_HTTP_400') return result;
        const version = await this.getNodeVersion(opts);
        if (!version.isOk) return version;
        if (nodeSupportsWrappedConfig(version.response)) return result;
        let tags = await this.rawCacheService.get<string[]>(this.inboundTagsKey(opts));
        if (!tags?.length) {
            const inbounds = await this.request<GetAllInboundsStatsCommand.Response>({
                label: 'GET LEGACY INBOUND TAGS',
                path: GetAllInboundsStatsCommand.url,
                opts,
                nodeControlRevision: version.nodeControlRevision,
                data: { reset: false },
                logAxiosError: false,
            });
            if (!inbounds.isOk) return inbounds;
            tags = inbounds.response.inbounds.map((inbound) => inbound.inbound);
        }
        if (!tags?.length)
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                    'Legacy node inbound tags are unavailable; restart the node from the panel before removing users',
                ),
            );
        return this.request<RemoveUserCommand.Response>({
            label: 'DELETE LEGACY USER',
            path: RemoveUserCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data: { ...data, tags },
            logAxiosError: false,
            timeout: 20_000,
        });
    }

    public async addUsers(
        data: AddUsersCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<AddUsersCommand.Response['response']>> {
        const version = await this.getNodeVersion(opts);
        if (!version.isOk) return version;
        if (!nodeSupportsBulkUsers(version.response)) {
            return this.legacyBulk(data.users, async ({ inboundData, userData }) =>
                this.addUser(
                    {
                        hashData: { vlessUuid: userData.hashUuid },
                        data: inboundData.map((inbound): AddUserCommand.Request['data'][number] => {
                            const common = { tag: inbound.tag, username: userData.userId };
                            switch (inbound.type) {
                                case 'vless':
                                    return {
                                        ...common,
                                        type: 'vless',
                                        uuid: userData.vlessUuid,
                                        flow: inbound.flow,
                                    };
                                case 'trojan':
                                    return {
                                        ...common,
                                        type: 'trojan',
                                        password: userData.trojanPassword,
                                    };
                                case 'shadowsocks':
                                    return {
                                        ...common,
                                        type: 'shadowsocks',
                                        password: userData.ssPassword,
                                        cipherType: 7,
                                        ivCheck: false,
                                    };
                                case 'shadowsocks22':
                                    return {
                                        ...common,
                                        type: 'shadowsocks22',
                                        password:
                                            inbound.password ??
                                            Buffer.from(userData.ssPassword).toString('base64'),
                                    };
                                case 'hysteria':
                                    return {
                                        ...common,
                                        type: 'hysteria',
                                        password: userData.vlessUuid,
                                    };
                                case 'masque':
                                    return {
                                        ...common,
                                        type: 'masque',
                                        password: userData.vlessUuid,
                                    };
                            }
                        }),
                    },
                    opts,
                ),
            );
        }
        return this.request<AddUsersCommand.Response>({
            label: 'ADD USERS',
            path: AddUsersCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data,
            compress: true,
            timeout: 20_000,
        });
    }

    public async deleteUsers(
        data: RemoveUsersCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<RemoveUsersCommand.Response['response']>> {
        const version = await this.getNodeVersion(opts);
        if (!version.isOk) return version;
        if (!nodeSupportsBulkUsers(version.response)) {
            return this.legacyBulk(data.users, (user) =>
                this.deleteUser(
                    {
                        username: user.userId,
                        hashData: { vlessUuid: user.hashUuid },
                    },
                    opts,
                ),
            );
        }
        return this.request<RemoveUsersCommand.Response>({
            label: 'DELETE USERS',
            path: RemoveUsersCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data,
            compress: true,
            internalError: true,
            timeout: 20_000,
        });
    }

    public async dropUsersConnections(
        data: DropUsersConnectionsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<DropUsersConnectionsCommand.Response['response']>> {
        return this.request<DropUsersConnectionsCommand.Response>({
            label: 'DROP USERS CONNECTIONS',
            path: DropUsersConnectionsCommand.url,
            opts,
            data,
            timeout: 10_000,
        });
    }

    public async dropIpsConnections(
        data: DropIpsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<DropIpsCommand.Response['response']>> {
        return this.request<DropIpsCommand.Response>({
            label: 'DROP IPS CONNECTIONS',
            path: DropIpsCommand.url,
            opts,
            data,
            timeout: 10_000,
        });
    }

    public async syncNodePlugins(
        data: SyncCommand.Request,
        opts: INodeConnectionOpts,
        expectedControlRevision?: string,
    ): Promise<TResult<SyncCommand.Response['response']>> {
        const version = await this.getNodeVersion(opts, expectedControlRevision);
        if (!version.isOk) return version;
        if (!nodeSupportsPlugins(version.response)) {
            if (data.plugin === null) return { ...version, response: { accepted: true } };
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                    'This node does not support plugins; Remnawave 2.7.0 or Remnacust 1.1.1 is required',
                ),
            );
        }
        const result = await this.request<SyncCommand.Response>({
            label: 'SYNC-NODE-PLUGINS',
            path: SyncCommand.url,
            opts,
            nodeControlRevision: version.nodeControlRevision,
            data,
            compress: true,
            logAxiosError: false,
            timeout: 10_000,
        });
        // Older nodes return false for an already absent plugin. New nodes advertise strict ACKs.
        if (
            result.isOk &&
            result.response.accepted === false &&
            data.plugin === null &&
            !(
                version.strictPluginAck ??
                this.nodeVersions.get(this.versionKey(opts, result.nodeControlRevision))
                    ?.strictPluginAck
            )
        )
            return { ...result, response: { accepted: true } };
        if (result.isOk && result.response.accepted !== true)
            return fail(
                ERRORS.NODE_ERROR_WITH_MSG.withMessage(
                    'Node did not accept the plugin configuration',
                ),
            );
        return result;
    }

    public async collectTorrentBlockerReports(
        opts: INodeConnectionOpts,
    ): Promise<TResult<CollectReportsCommand.Response['response']>> {
        return this.request<CollectReportsCommand.Response>({
            label: 'COLLECT TORRENT BLOCKER REPORTS',
            path: CollectReportsCommand.url,
            opts,
            logAxiosError: false,
            timeout: 20_000,
        });
    }

    public async blockIps(
        data: BlockIpsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<BlockIpsCommand.Response['response']>> {
        return this.request<BlockIpsCommand.Response>({
            label: 'BLOCK IPS',
            path: BlockIpsCommand.url,
            opts,
            data,
            timeout: 10_000,
        });
    }

    public async unblockIps(
        data: UnblockIpsCommand.Request,
        opts: INodeConnectionOpts,
    ): Promise<TResult<UnblockIpsCommand.Response['response']>> {
        return this.request<UnblockIpsCommand.Response>({
            label: 'UNBLOCK IPS',
            path: UnblockIpsCommand.url,
            opts,
            data,
            timeout: 10_000,
        });
    }

    public async recreateTables(
        opts: INodeConnectionOpts,
    ): Promise<TResult<RecreateTablesCommand.Response['response']>> {
        return this.request<RecreateTablesCommand.Response>({
            label: 'RECREATE TABLES',
            path: RecreateTablesCommand.url,
            opts,
            timeout: 10_000,
        });
    }

    private failWithInternalError<T>(label: string, error: unknown): TResult<T> {
        if (error instanceof AxiosError) {
            this.logger.error(`Error in ${label}: ${error.code ?? 'HTTP'} ${error.message}`);
        } else {
            this.logger.error(`Error in ${label}: ${error}`);
        }

        return fail(ERRORS.INTERNAL_SERVER_ERROR);
    }

    private async legacyBulk<T>(
        items: readonly T[],
        action: (item: T) => Promise<TResult<{ success: boolean; error: string | null }>>,
    ): Promise<TResult<{ success: boolean; error: string | null }>> {
        for (let offset = 0; offset < items.length; offset += 8) {
            const results = await Promise.all(items.slice(offset, offset + 8).map(action));
            const failed = results.find((result) => !result.isOk || !result.response.success);
            if (failed) return failed;
        }
        return ok({ success: true, error: null });
    }

    private async compressData(data: unknown): Promise<{
        buffer: Buffer;
        size: number;
    }> {
        const buffer = Buffer.from(JSON.stringify(data));

        return {
            buffer: await zstdCompressAsync(buffer, {
                ...ZSTD_OPTIONS,
                pledgedSrcSize: buffer.length,
            }),
            size: buffer.length,
        };
    }
}
