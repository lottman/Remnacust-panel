import { ERRORS, EVENTS, NODES_BULK_ACTIONS } from '@contract/constants';
import { Prisma } from '@prisma/client';

import { Injectable, Logger } from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { EventEmitter2 } from '@nestjs/event-emitter';

import { NodeRouteRegistryService } from '@common/axios/node-route-registry.service';
import { fail, ok, TResult } from '@common/types';
import { atLeastOneDefined, mapDefined, wrapBigInt } from '@common/utils';
import { toNano } from '@common/utils/nano';
import { rethrowXrayModeConflict } from '@common/xray-mode/xray-mode-conflict';

import { NodeEvent } from '@integration-modules/notifications/interfaces';

import { GetConfigProfileByUuidQuery } from '@modules/config-profiles/queries/get-config-profile-by-uuid';
import { isStandaloneLocalProxyProfile } from '@modules/config-profiles/local-proxy-profile';

import { NodesQueuesService } from '@queue/_nodes';
import {
    NodeDeliveryBusyError,
    NodeDeliveryLostError,
} from '@queue/_nodes/port-plan-lease.service';

import {
    BulkNodesActionsBodyDto,
    BulkNodesUpdateBodyDto,
    CreateNodeBodyDto,
    ProfileModificationBodyDto,
    ReorderNodesBodyDto,
    UpdateNodeBodyDto,
} from './dtos';
import { NodesEntity } from './entities';
import { NodeResponseModel } from './models';
import {
    canonicalNodeControlAddresses,
    NodeControlAddressLimitError,
    NodeControlRevisionConflictError,
    NodeLastControlAddressError,
} from './node-control-addresses';
import { NodesSystemCacheService } from './nodes-system-cache.service';
import { NodesRepository } from './repositories/nodes.repository';
import { nodeProfileCanStart } from './node-profile-activation';

@Injectable()
export class NodesService {
    private readonly logger = new Logger(NodesService.name);

    constructor(
        private readonly nodesRepository: NodesRepository,
        private readonly eventEmitter: EventEmitter2,
        private readonly nodesQueuesService: NodesQueuesService,
        private readonly queryBus: QueryBus,
        _commandBus: CommandBus,
        private readonly nodesSystemCacheService: NodesSystemCacheService,
        private readonly routeRegistry?: NodeRouteRegistryService,
    ) {}

    private async invalidateRoutesAfterCommit(): Promise<void> {
        try {
            await this.routeRegistry?.invalidate();
        } catch {
            this.logger.warn('Node saved; route cache refresh will retry');
        }
    }

    public async createNode(body: CreateNodeBodyDto): Promise<TResult<NodeResponseModel>> {
        try {
            const { configProfile, ...nodeData } = body;

            const configProfileResponse = await this.queryBus.execute(
                new GetConfigProfileByUuidQuery(configProfile.activeConfigProfileUuid),
            );
            if (!configProfileResponse.isOk) {
                return configProfileResponse;
            }
            const inbounds = configProfileResponse.response.inbounds;
            if (
                (!configProfile.activeInbounds.length &&
                    !isStandaloneLocalProxyProfile(configProfileResponse.response)) ||
                !configProfile.activeInbounds.every((uuid) =>
                    inbounds.some((inbound) => inbound.uuid === uuid),
                )
            ) {
                return fail(ERRORS.CONFIG_PROFILE_INBOUND_NOT_FOUND_IN_SPECIFIED_PROFILE);
            }

            const nodeEntity = new NodesEntity({
                ...nodeData,
                name: nodeData.name.trim(),
                address: (nodeData.address ?? nodeData.controlAddresses![0].address).trim(),
                isConnected: false,
                isConnecting: false,
                isDisabled: false,
                lastStatusMessage:
                    nodeData.controlAddresses?.some((row) => row.enabled) === false
                        ? '[NODE_CONTROL_DISABLED]'
                        : '[NODE_UPDATE_PENDING]',
                trafficLimitBytes: wrapBigInt(nodeData.trafficLimitBytes),
                consumptionMultiplier: mapDefined(nodeData.consumptionMultiplier, toNano),
                nodeConsumptionMultiplier: mapDefined(nodeData.nodeConsumptionMultiplier, toNano),
                activeConfigProfileUuid: configProfile.activeConfigProfileUuid,
            });

            // Prisma's nested write commits the node and all inbound links together.
            const result = await this.nodesRepository.create(nodeEntity, [
                ...new Set(configProfile.activeInbounds),
            ]);
            // Creation is committed. An unavailable queue/cache must not turn it
            // into a failed create response and invite a duplicate-name retry.
            try {
                await this.invalidateRoutesAfterCommit();
                if (result.controlAddresses?.some((row) => row.enabled) !== false)
                    await this.nodesQueuesService.startNode({ nodeUuid: result.uuid });
            } catch {
                this.logger.warn(
                    `Node ${result.uuid} created; startup queue unavailable. Health checks will retry.`,
                );
                result.lastStatusMessage = '[NODE_UPDATE_PENDING]';
            }
            try {
                this.eventEmitter.emit(
                    EVENTS.NODE.CREATED,
                    new NodeEvent(result, EVENTS.NODE.CREATED),
                );
            } catch {
                this.logger.warn(
                    `Node ${result.uuid} created; creation notification could not be emitted.`,
                );
            }
            const system = await this.nodesSystemCacheService.getOne(result.uuid).catch(() => ({
                system: null,
                versions: null,
                xrayUptime: 0,
                onlineUsers: 0,
            }));
            return ok(new NodeResponseModel(result, system));
        } catch (error) {
            rethrowXrayModeConflict(error);
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002' &&
                error.meta?.modelName === 'Nodes' &&
                Array.isArray(error.meta.target)
            ) {
                const fields = error.meta.target as string[];
                if (fields.includes('name')) {
                    return fail(ERRORS.NODE_NAME_ALREADY_EXISTS);
                }
                if (fields.includes('address')) {
                    return fail(ERRORS.NODE_ADDRESS_ALREADY_EXISTS);
                }
            }
            this.logger.error(error);
            return fail(ERRORS.CREATE_NODE_ERROR);
        }
    }

    public async getAllNodes(): Promise<TResult<NodeResponseModel[]>> {
        try {
            const nodes = await this.nodesRepository.findByCriteria({});

            const systemInfoMap = await this.nodesSystemCacheService.getMany(nodes, true);
            const missing = nodes.filter((node) => {
                const cache = systemInfoMap.get(node.uuid);
                return node.isConnected && !node.isConnecting && !node.isDisabled &&
                    (!cache?.system || !cache.versions || cache.controlRevision !== node.controlRevision);
            });
            for (let offset = 0; offset < missing.length; offset += 16) {
                await Promise.all(missing.slice(offset, offset + 16).map(node => this.nodesQueuesService.refreshNodeMetrics(node)));
            }

            return ok(
                nodes.map(
                    (node) =>
                        new NodeResponseModel(
                            node,
                            systemInfoMap.get(node.uuid) ?? {
                                system: null,
                                onlineUsers: 0,
                                versions: null,
                                xrayUptime: 0,
                            },
                        ),
                ),
            );
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_ALL_NODES_ERROR);
        }
    }

    public async restartNode(uuid: string, force: boolean): Promise<TResult<boolean>> {
        try {
            const node = await this.nodesRepository.findByUUID(uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            if (node.isDisabled) {
                return fail(ERRORS.NODE_IS_DISABLED);
            }

            await this.nodesQueuesService.startNode({
                nodeUuid: node.uuid,
                force,
            });

            return ok(true);
        } catch (error) {
            this.logger.error(JSON.stringify(error));
            return fail(ERRORS.RESTART_NODE_ERROR);
        }
    }

    public async resetNodeTraffic(uuid: string): Promise<TResult<boolean>> {
        try {
            const node = await this.nodesRepository.findByUUID(uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            await this.nodesRepository.update({
                uuid: node.uuid,
                trafficUsedBytes: BigInt(0),
            });

            return ok(true);
        } catch (error) {
            this.logger.error(JSON.stringify(error));
            return fail(ERRORS.RESET_NODE_TRAFFIC_ERROR);
        }
    }

    public async restartAllNodes(forceRestart: boolean): Promise<TResult<boolean>> {
        try {
            const nodes = await this.nodesRepository.findByCriteria({
                isDisabled: false,
            });
            if (nodes.length === 0) {
                return fail(ERRORS.ENABLED_NODES_NOT_FOUND);
            }

            await this.nodesQueuesService.startAllNodes({
                emitter: NodesService.name,
                force: forceRestart,
            });

            return ok(true);
        } catch (error) {
            this.logger.error(JSON.stringify(error));
            return fail(ERRORS.RESTART_NODE_ERROR);
        }
    }

    public async getOneNode(uuid: string): Promise<TResult<NodeResponseModel>> {
        try {
            const node = await this.nodesRepository.findByUUID(uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            const cache = await this.nodesSystemCacheService.getOne(node.uuid, true);
            if (
                node.isConnected &&
                !node.isConnecting &&
                !node.isDisabled &&
                (cache.controlRevision !== node.controlRevision ||
                    !cache.system ||
                    !cache.versions || !cache.xrayUptime)
            )
                await this.nodesQueuesService.refreshNodeMetrics(node);

            return ok(new NodeResponseModel(node, cache));
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.GET_ONE_NODE_ERROR);
        }
    }

    public async deleteNode(uuid: string): Promise<TResult<boolean>> {
        try {
            return await this.nodesQueuesService.withNodeLifecycle(
                uuid,
                async (assertOwnership) => {
                    const node = await this.nodesRepository.findByUUID(uuid);
                    if (!node) {
                        return fail(ERRORS.NODE_NOT_FOUND);
                    }

                    await assertOwnership();
                    const deleted = await this.nodesRepository.deleteByUUID(node.uuid);
                    if (!deleted) {
                        return fail(ERRORS.DELETE_NODE_ERROR);
                    }

                    await this.invalidateRoutesAfterCommit();

                    try {
                        this.eventEmitter.emit(
                            EVENTS.NODE.DELETED,
                            new NodeEvent(node, EVENTS.NODE.DELETED),
                        );
                    } catch {
                        this.logger.warn(
                            `Node ${node.uuid} deleted; deletion notification could not be emitted.`,
                        );
                    }
                    try {
                        await this.nodesSystemCacheService.delete(node.uuid);
                    } catch {
                        this.logger.warn(
                            `Node ${node.uuid} deleted; telemetry cache could not be cleared.`,
                        );
                    }

                    return ok(true);
                },
            );
        } catch (error) {
            if (error instanceof NodeDeliveryBusyError || error instanceof NodeDeliveryLostError)
                return fail(ERRORS.NODE_DELETE_BUSY);
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.DELETE_NODE_ERROR);
        }
    }

    public async updateNode(body: UpdateNodeBodyDto): Promise<TResult<NodeResponseModel>> {
        try {
            const { configProfile, controlRevision, removedControlAddresses, ...nodeData } = body;

            const node = await this.nodesRepository.findByUUID(body.uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            if (configProfile) {
                const configProfileResponse = await this.queryBus.execute(
                    new GetConfigProfileByUuidQuery(configProfile.activeConfigProfileUuid),
                );
                if (!configProfileResponse.isOk) return configProfileResponse;

                const inbounds = configProfileResponse.response.inbounds;

                const areAllInboundsFromConfigProfile = configProfile.activeInbounds.every(
                    (activeInboundUuid) =>
                        inbounds.some((inbound) => inbound.uuid === activeInboundUuid),
                );

                if (
                    !areAllInboundsFromConfigProfile ||
                    (!configProfile.activeInbounds.length &&
                        !isStandaloneLocalProxyProfile(configProfileResponse.response))
                ) {
                    return fail(ERRORS.CONFIG_PROFILE_INBOUND_NOT_FOUND_IN_SPECIFIED_PROFILE);
                }
            }

            const labelsWithUnchangedAddresses =
                nodeData.ips !== undefined &&
                nodeData.controlAddresses !== undefined &&
                JSON.stringify(canonicalNodeControlAddresses(nodeData.controlAddresses)) ===
                    JSON.stringify(canonicalNodeControlAddresses(node.controlAddresses));
            const needsReconcile =
                !node.isDisabled &&
                atLeastOneDefined(
                    nodeData.integrationUuids,
                    nodeData.proxyUrl,
                    nodeData.port,
                    nodeData.address,
                    labelsWithUnchangedAddresses ? undefined : nodeData.controlAddresses,
                    nodeData.activePluginUuid,
                    configProfile,
                );
            const hasControlRoute =
                (nodeData.controlAddresses ?? node.controlAddresses)?.some((row) => row.enabled) !==
                false;
            const result = await this.nodesRepository.update(
                {
                    ...nodeData,
                    name: nodeData.name ? nodeData.name.trim() : undefined,
                    address: nodeData.address ? nodeData.address.trim() : undefined,
                    trafficLimitBytes: wrapBigInt(nodeData.trafficLimitBytes),
                    consumptionMultiplier: mapDefined(nodeData.consumptionMultiplier, toNano),
                    nodeConsumptionMultiplier: mapDefined(
                        nodeData.nodeConsumptionMultiplier,
                        toNano,
                    ),
                    activeConfigProfileUuid: configProfile?.activeConfigProfileUuid,
                    ...(needsReconcile && hasControlRoute
                        ? {
                              isConnected: false,
                              isConnecting: false,
                              lastStatusMessage: '[NODE_UPDATE_PENDING]',
                              lastStatusChange: new Date(),
                          }
                        : {}),
                },
                controlRevision,
                configProfile?.activeInbounds,
                removedControlAddresses,
            );
            await this.invalidateRoutesAfterCommit();

            if (!result) {
                return fail(ERRORS.UPDATE_NODE_ERROR);
            }

            if (needsReconcile && hasControlRoute) {
                try {
                    await this.nodesQueuesService.startNode({
                        nodeUuid: result.uuid,
                        force: nodeData.integrationUuids !== undefined,
                    });
                } catch {
                    this.logger.warn(
                        `Node ${result.uuid} saved; startup queue unavailable. Health checks will retry.`,
                    );
                }
            }

            try {
                this.eventEmitter.emit(
                    EVENTS.NODE.MODIFIED,
                    new NodeEvent(result, EVENTS.NODE.MODIFIED),
                );
            } catch {
                this.logger.warn(
                    `Node ${result.uuid} saved; modification notification could not be emitted.`,
                );
            }

            return ok(
                new NodeResponseModel(
                    result,
                    await this.nodesSystemCacheService.getOne(result.uuid).catch(() => ({
                        system: null,
                        versions: null,
                        xrayUptime: 0,
                        onlineUsers: 0,
                    })),
                ),
            );
        } catch (error) {
            rethrowXrayModeConflict(error);
            if (error instanceof NodeControlAddressLimitError)
                return fail(ERRORS.NODE_CONTROL_ADDRESS_LIMIT);
            if (error instanceof NodeControlRevisionConflictError)
                return fail(ERRORS.NODE_CONTROL_REVISION_CONFLICT);
            if (error instanceof NodeLastControlAddressError)
                return fail(ERRORS.NODE_LAST_CONTROL_ADDRESS);
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002' &&
                error.meta?.modelName === 'Nodes' &&
                Array.isArray(error.meta.target)
            ) {
                const fields = error.meta.target as string[];
                if (fields.includes('name')) {
                    return fail(ERRORS.NODE_NAME_ALREADY_EXISTS);
                }
                if (fields.includes('address')) {
                    return fail(ERRORS.NODE_ADDRESS_ALREADY_EXISTS);
                }
            }
            this.logger.error(error);
            return fail(ERRORS.UPDATE_NODE_ERROR);
        }
    }

    public async enableNode(uuid: string): Promise<TResult<NodeResponseModel>> {
        try {
            const node = await this.nodesRepository.findByUUID(uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            await this.nodesSystemCacheService.delete(node.uuid);

            if (!(await nodeProfileCanStart(node, this.queryBus))) {
                const result = await this.nodesRepository.update({
                    uuid: node.uuid,
                    isDisabled: true,
                    activeConfigProfileUuid: null,
                    isConnecting: false,
                    isConnected: false,
                    lastStatusMessage: null,
                    lastStatusChange: new Date(),
                });
                await this.invalidateRoutesAfterCommit();

                if (!result) {
                    return fail(ERRORS.ENABLE_NODE_ERROR);
                }

                return ok(
                    new NodeResponseModel(
                        result,
                        await this.nodesSystemCacheService.getOne(result.uuid),
                    ),
                );
            }

            const result = await this.nodesRepository.update({
                uuid: node.uuid,
                isDisabled: false,
                lastStatusMessage: '[NODE_UPDATE_PENDING]',
                lastStatusChange: new Date(),
            });
            await this.invalidateRoutesAfterCommit();

            if (!result) {
                return fail(ERRORS.ENABLE_NODE_ERROR);
            }

            await this.nodesQueuesService.startNode({ nodeUuid: result.uuid }).catch(() => {
                this.logger.warn(`Node ${result.uuid}: start is pending after a queue failure`);
            });

            this.eventEmitter.emit(EVENTS.NODE.ENABLED, new NodeEvent(result, EVENTS.NODE.ENABLED));

            return ok(
                new NodeResponseModel(
                    result,
                    await this.nodesSystemCacheService.getOne(result.uuid),
                ),
            );
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.ENABLE_NODE_ERROR);
        }
    }

    public async disableNode(uuid: string): Promise<TResult<NodeResponseModel>> {
        try {
            const node = await this.nodesRepository.findByUUID(uuid);
            if (!node) {
                return fail(ERRORS.NODE_NOT_FOUND);
            }

            if (!(await nodeProfileCanStart(node, this.queryBus))) {
                await this.nodesRepository.update({
                    uuid: node.uuid,
                    activeConfigProfileUuid: null,
                });
            }

            await this.nodesSystemCacheService.delete(node.uuid);

            const result = await this.nodesRepository.update({
                uuid: node.uuid,
                isDisabled: true,
                isConnecting: false,
                isConnected: false,
                lastStatusMessage: '[NODE_STOP_PENDING]',
                lastStatusChange: new Date(),
            });
            await this.invalidateRoutesAfterCommit();

            if (!result) {
                return fail(ERRORS.DISABLE_NODE_ERROR);
            }

            await this.nodesQueuesService
                .stopNode({ nodeUuid: result.uuid, isNeedToBeDeleted: false })
                .catch(() => {
                    this.logger.warn(`Node ${result.uuid}: stop is pending after a queue failure`);
                });

            this.eventEmitter.emit(
                EVENTS.NODE.DISABLED,
                new NodeEvent(result, EVENTS.NODE.DISABLED),
            );

            return ok(
                new NodeResponseModel(
                    result,
                    await this.nodesSystemCacheService.getOne(result.uuid),
                ),
            );
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.ENABLE_NODE_ERROR);
        }
    }

    public async reorderNodes(dto: ReorderNodesBodyDto): Promise<TResult<NodeResponseModel[]>> {
        try {
            await this.nodesRepository.reorderMany(dto.nodes);

            const nodes = await this.nodesRepository.findByCriteria({});
            const systemInfoMap = await this.nodesSystemCacheService.getMany(nodes, true);
            return ok(
                nodes.map(
                    (node) =>
                        new NodeResponseModel(
                            node,
                            systemInfoMap.get(node.uuid) ?? {
                                system: null,
                                onlineUsers: 0,
                                versions: null,
                                xrayUptime: 0,
                            },
                        ),
                ),
            );
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.REORDER_NODES_ERROR);
        }
    }

    public async getAllNodesTags(): Promise<TResult<string[]>> {
        try {
            return ok(await this.nodesRepository.findAllTags());
        } catch (error) {
            this.logger.error(error);
            return fail(ERRORS.INTERNAL_SERVER_ERROR);
        }
    }

    public async profileModification(body: ProfileModificationBodyDto): Promise<TResult<boolean>> {
        try {
            const { uuids, configProfile } = body;

            const configProfileResponse = await this.queryBus.execute(
                new GetConfigProfileByUuidQuery(configProfile.activeConfigProfileUuid),
            );

            if (!configProfileResponse.isOk) {
                return fail(ERRORS.CONFIG_PROFILE_NOT_FOUND);
            }

            const inbounds = configProfileResponse.response.inbounds;

            const allActiveInboundsExistInProfile = configProfile.activeInbounds.every(
                (activeInboundUuid) =>
                    inbounds.some((inbound) => inbound.uuid === activeInboundUuid),
            );

            if (!allActiveInboundsExistInProfile) {
                return fail(ERRORS.CONFIG_PROFILE_INBOUND_NOT_FOUND_IN_SPECIFIED_PROFILE);
            }

            await this.nodesRepository.assignProfile(
                uuids,
                configProfile.activeConfigProfileUuid,
                configProfile.activeInbounds,
            );
            await this.invalidateRoutesAfterCommit();

            try {
                await this.nodesQueuesService.startAllNodesByProfile({
                    profileUuid: configProfile.activeConfigProfileUuid,
                    emitter: 'bulkProfileModification',
                });
            } catch {
                this.logger.warn(
                    'Node profiles saved; startup queue unavailable. Health checks will retry.',
                );
            }

            return ok(true);
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.INTERNAL_SERVER_ERROR);
        }
    }

    public async bulkNodesActions(body: BulkNodesActionsBodyDto): Promise<TResult<boolean>> {
        try {
            const { uuids, action } = body;

            const actionMap: Record<string, (uuid: string) => Promise<unknown>> = {
                [NODES_BULK_ACTIONS.ENABLE]: (uuid) => this.enableNode(uuid),
                [NODES_BULK_ACTIONS.DISABLE]: (uuid) => this.disableNode(uuid),
                [NODES_BULK_ACTIONS.RESTART]: (uuid) => this.restartNode(uuid, true),
                [NODES_BULK_ACTIONS.RESET_TRAFFIC]: (uuid) => this.resetNodeTraffic(uuid),
            };

            const handler = actionMap[action];
            if (!handler) {
                this.logger.error(`Invalid action: ${action}`);
                return fail(ERRORS.INTERNAL_SERVER_ERROR);
            }

            for (const uuid of uuids) {
                await handler(uuid);
            }

            return ok(true);
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.INTERNAL_SERVER_ERROR);
        }
    }

    public async bulkNodesUpdate(body: BulkNodesUpdateBodyDto): Promise<TResult<boolean>> {
        try {
            const { uuids, fields } = body;

            const fieldsToUpdate: Partial<NodesEntity> = {
                countryCode: fields.countryCode,
                consumptionMultiplier: mapDefined(fields.consumptionMultiplier, toNano),
                nodeConsumptionMultiplier: mapDefined(fields.nodeConsumptionMultiplier, toNano),
                providerUuid: fields.providerUuid,
                tags: fields.tags,
                activePluginUuid: fields.activePluginUuid,
                integrationUuids: fields.integrationUuids,
                note: fields.note,
            };

            await this.nodesRepository.updateMany(uuids, fieldsToUpdate);
            await this.invalidateRoutesAfterCommit();

            if (fieldsToUpdate.activePluginUuid !== undefined) {
                await this.nodesQueuesService.syncNodePluginsBulk(
                    uuids.map((uuid) => ({ nodeUuid: uuid })),
                );
            }

            if (fieldsToUpdate.integrationUuids !== undefined) {
                const profileUuids = await this.nodesRepository.getProfileUuidsByNodeUuids(uuids);

                for (const profileUuid of profileUuids) {
                    await this.nodesQueuesService.startAllNodesByProfile({
                        profileUuid,
                        emitter: 'bulkNodesUpdate',
                        force: true,
                    });
                }
            }

            return ok(true);
        } catch (error) {
            rethrowXrayModeConflict(error);
            this.logger.error(error);
            return fail(ERRORS.INTERNAL_SERVER_ERROR);
        }
    }
}
