import { Job } from 'bullmq';
import pMap from 'p-map';

import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnApplicationBootstrap } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';

import { AxiosService } from '@common/axios/axios.service';
import { TypedConfigService } from '@common/config/app-config';
import { RawCacheService } from '@common/raw-cache';
import { usageOwner } from '@common/utils/device-identity';
import { sessionObservations } from '@common/utils/session-observations';
import { EXPORT_TO_STREAM_KEYS } from '@libs/contracts/constants';
import { NODE_CONNECTIONS_STREAM_MESSAGE_VERSION } from '@libs/contracts/models';

import { NodesEntity } from '@modules/nodes';
import { FindNodesByCriteriaQuery } from '@modules/nodes/queries/find-nodes-by-criteria';
import { GetNodeByUuidQuery } from '@modules/nodes/queries/get-node-by-uuid';

import { QUEUES_NAMES } from '../../queue.enum';
import { NODES_JOB_NAMES } from '../constants';
import { IGeocheckJobResult, IGeocheckPayload, IGetIpsListResult } from '../interfaces';

@Processor(
    {
        name: QUEUES_NAMES.NODES.QUERY_NODES,
    },
    {
        concurrency: 10,
    },
)
export class QueryNodesQueueProcessor extends WorkerHost implements OnApplicationBootstrap {
    private static readonly CONNECTIONS_EXPORT_MAX_AGE_MS = 3_600_000; // 1 hour

    private readonly logger = new Logger(QueryNodesQueueProcessor.name);
    private readonly CONCURRENCY: number;
    private readonly exportToStreamEnabled: boolean;

    constructor(
        private readonly axios: AxiosService,
        private readonly queryBus: QueryBus,
        private readonly rawCacheService: RawCacheService,
        private readonly configService: TypedConfigService,
    ) {
        super();
        this.CONCURRENCY = 20;

        this.exportToStreamEnabled = this.configService.getOrThrow('EXPORT_TO_STREAM_ENABLED');
    }

    onApplicationBootstrap() {
        if (this.exportToStreamEnabled) {
            this.logger.log(
                `[STREAM] key "${EXPORT_TO_STREAM_KEYS.PREFIX}${EXPORT_TO_STREAM_KEYS.NODE_CONNECTIONS}", retention ${QueryNodesQueueProcessor.CONNECTIONS_EXPORT_MAX_AGE_MS / 60_000} min.`,
            );
        }
    }

    async process(job: Job) {
        switch (job.name) {
            case NODES_JOB_NAMES.CONNECTIONS_BY_USER:
                return await this.handleConnectionsByUser(job);
            case NODES_JOB_NAMES.CONNECTIONS_BY_NODE:
                return await this.handleConnectionsByNode(job);
            case NODES_JOB_NAMES.GEOCHECK_BY_NODE:
                return await this.handleGeocheckByNode(job);
            case NODES_JOB_NAMES.EXPORT_NODE_CONNECTIONS:
                return await this.handleExportNodeConnectionsJob(job);
            default:
                this.logger.warn(`Job "${job.name}" is not handled.`);
                break;
        }
    }

    private async handleConnectionsByUser(
        job: Job<{ userId: number; lastConnectedNodeUuid?: string }>,
    ) {
        try {
            const findNodesByCriteriaResult = await this.queryBus.execute(
                new FindNodesByCriteriaQuery({
                    isDisabled: false,
                    isConnected: true,
                    isConnecting: false,
                }),
            );

            if (!findNodesByCriteriaResult.isOk) {
                return {
                    success: false,
                    userId: job.data.userId,
                    nodes: [],
                };
            }

            const { response: nodes } = findNodesByCriteriaResult;

            if (nodes.length === 0) {
                return {
                    success: true,
                    userId: job.data.userId,
                    nodes: [],
                };
            }

            let nodesCompleted = 0;
            const failedNodes: { nodeUuid: string; nodeName: string }[] = [];

            const mapper = async (node: NodesEntity) => {
                try {
                    const ips = await this.readUserIps(
                        node,
                        job.data.userId.toString(),
                        node.uuid === job.data.lastConnectedNodeUuid,
                    );
                    if (!ips.length) return;

                    return {
                        nodeUuid: node.uuid,
                        nodeName: node.name,
                        countryCode: node.countryCode,
                        ips: ips.sort(
                            (a, b) =>
                                new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime(),
                        ),
                    };
                } catch (error) {
                    failedNodes.push({ nodeUuid: node.uuid, nodeName: node.name });
                    this.logger.warn(`Failed to fetch IPs from node ${node.uuid}: ${error}`);
                } finally {
                    nodesCompleted++;
                    await job.updateProgress({
                        total: nodes.length,
                        completed: nodesCompleted,
                        percent: Math.round((nodesCompleted / nodes.length) * 100),
                    });
                }
            };

            const mapped = await pMap(nodes, mapper, { concurrency: this.CONCURRENCY });

            const result = mapped.filter((node) => node !== undefined);

            return {
                success: failedNodes.length < nodes.length,
                userId: job.data.userId,
                nodes: result,
                failedNodes,
            } satisfies IGetIpsListResult['result'];
        } catch (error) {
            this.logger.error(`Failed to fetch IPs list: ${error}`);
            return {
                success: false,
                userId: job.data.userId,
                nodes: [],
            };
        }
    }

    private async readUserIps(node: NodesEntity, userId: string, verifyEmpty: boolean) {
        const opts = {
            uuid: node.uuid,
            address: node.address,
            port: node.port,
            proxyUrl: node.proxyUrl,
        };
        const direct = await this.axios.getIpsList({ userId }, opts);
        if (
            direct.isOk &&
            Array.isArray(direct.response?.ips) &&
            (!verifyEmpty || direct.response.ips.length > 0)
        ) {
            return direct.response.ips.map((ip) =>
                typeof ip === 'string'
                    ? { ip, lastSeen: new Date(0) }
                    : { ip: ip.ip, lastSeen: ip.lastSeen },
            );
        }
        if (!direct.isOk && /^NODE_(?:HTTP_40[13]$|ROUTE_)/.test(direct.code ?? '')) {
            throw new Error('Node refused the session lookup');
        }

        const snapshot = await this.axios.getUsersIpsList(opts);
        if (!snapshot.isOk || !Array.isArray(snapshot.response?.users)) {
            throw new Error('Node did not return a valid IP list');
        }
        const matchingUsers = snapshot.response.users.filter(
            (user) => typeof user?.userId === 'string' && usageOwner(user.userId) === userId,
        );
        return sessionObservations(matchingUsers).users[0]?.ips ?? [];
    }

    private async handleConnectionsByNode(job: Job<{ nodeUuid: string }>) {
        try {
            const nodeResult = await this.queryBus.execute(
                new GetNodeByUuidQuery(job.data.nodeUuid),
            );
            if (!nodeResult.isOk) {
                return {
                    success: false,
                    nodeUuid: job.data.nodeUuid,
                    users: [],
                };
            }

            if (!nodeResult.response.isConnected) {
                return {
                    success: false,
                    nodeUuid: job.data.nodeUuid,
                    users: [],
                };
            }

            const result = await this.axios.getUsersIpsList({
                uuid: nodeResult.response.uuid,
                address: nodeResult.response.address,
                port: nodeResult.response.port,
                proxyUrl: nodeResult.response.proxyUrl,
            });

            if (!result.isOk) {
                return {
                    success: false,
                    nodeUuid: job.data.nodeUuid,
                    users: [],
                };
            }

            return {
                success: true,
                nodeUuid: job.data.nodeUuid,
                ...sessionObservations(result.response.users),
            };
        } catch (error) {
            this.logger.error(`Failed to fetch users IPs list: ${error}`);
            return {
                success: false,
                nodeUuid: job.data.nodeUuid,
                users: [],
            };
        }
    }

    private async handleGeocheckByNode(job: Job<IGeocheckPayload>): Promise<IGeocheckJobResult> {
        const { nodeUuid, ip, interface: networkInterface } = job.data;

        const failed = (message: string): IGeocheckJobResult => ({
            success: false,
            nodeUuid,
            image: null,
            rawReport: null,
            message,
        });

        try {
            const nodeResult = await this.queryBus.execute(new GetNodeByUuidQuery(nodeUuid));

            if (!nodeResult.isOk) {
                return failed('Node not found.');
            }

            const result = await this.axios.getGeocheck(
                { ip, interface: networkInterface },
                {
                    uuid: nodeResult.response.uuid,
                    address: nodeResult.response.address,
                    port: nodeResult.response.port,
                    proxyUrl: nodeResult.response.proxyUrl,
                },
            );

            if (!result.isOk) {
                return failed(result.message ?? 'Node did not return a geocheck.');
            }

            const { image, ...rawReport } = result.response;

            return {
                success: true,
                nodeUuid,
                image,
                rawReport,
                message: null,
            };
        } catch (error) {
            this.logger.error(`Failed to fetch geocheck for node ${nodeUuid}: ${error}`);

            return failed(error instanceof Error ? error.message : String(error));
        }
    }

    private async handleExportNodeConnectionsJob(job: Job<{ nodeUuid: string }>): Promise<void> {
        try {
            if (!this.exportToStreamEnabled) {
                return;
            }

            const nodeResult = await this.queryBus.execute(
                new GetNodeByUuidQuery(job.data.nodeUuid),
            );

            if (!nodeResult.isOk || !nodeResult.response.isConnected) {
                return;
            }

            const result = await this.axios.getUsersIpsList({
                uuid: nodeResult.response.uuid,
                address: nodeResult.response.address,
                port: nodeResult.response.port,
                proxyUrl: nodeResult.response.proxyUrl,
            });

            if (!result.isOk || !result.response.users.length) {
                return;
            }

            await this.rawCacheService.xaddTrimmedByAge(
                EXPORT_TO_STREAM_KEYS.NODE_CONNECTIONS,
                QueryNodesQueueProcessor.CONNECTIONS_EXPORT_MAX_AGE_MS,
                {
                    v: NODE_CONNECTIONS_STREAM_MESSAGE_VERSION,
                    nodeId: nodeResult.response.id.toString(),
                    ts: new Date().toISOString(),
                    users: JSON.stringify(result.response.users),
                },
            );
        } catch (error) {
            this.logger.error(`Failed to export node connections to stream: ${error}`);
        }
    }
}
