import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { Prisma } from '@prisma/client';
import { sql } from 'kysely';
import { IReorderHost } from 'src/modules/hosts/interfaces/reorder-host.interface';

import { Injectable } from '@nestjs/common';

import { TxKyselyService } from '@common/database';
import { getKyselyUuid } from '@common/helpers';
import { values } from '@common/helpers/kysely/values';
import { ICrud } from '@common/types/crud-port';
import { INTERNAL_SQUADS_MODE } from '@libs/contracts/constants';

import { HostsEntity } from '../entities/hosts.entity';
import { HostsConverter } from '../hosts.converter';

const INCLUDE_RELATED = {
    nodes: {
        select: {
            nodeUuid: true,
        },
    },
    internalSquads: {
        select: {
            squadUuid: true,
        },
    },
} as const;

@Injectable()
export class HostsRepository implements ICrud<HostsEntity> {
    constructor(
        private readonly prisma: TransactionHost<TransactionalAdapterPrisma>,
        private readonly qb: TxKyselyService,
        private readonly hostsConverter: HostsConverter,
    ) {}

    public async policyBindings() {
        return this.prisma.tx.configProfileInboundsToNodes.findMany({
            select: { configProfileInboundUuid: true, nodeUuid: true },
        });
    }

    public async managedPolicyHostIds(): Promise<Set<string>> {
        const result = await sql<{
            uuid: string;
        }>`SELECT key AS uuid FROM xera_limit_scopes WHERE kind='HOST'
            UNION SELECT host_uuid::text AS uuid FROM xera_host_identities
            UNION SELECT host_uuid::text AS uuid FROM xera_host_cascades`.execute(this.qb.kysely);
        return new Set(result.rows.map((row) => row.uuid));
    }

    public async lockPolicies(): Promise<void> {
        await this.prisma.tx.$executeRaw`SELECT pg_advisory_xact_lock(20260926, 44)`;
    }

    public async create(entity: HostsEntity): Promise<HostsEntity> {
        const model = this.hostsConverter.fromEntityToPrismaModel(entity);
        const result = await this.prisma.tx.hosts.create({
            data: {
                ...model,
                domainRules:
                    model.domainRules == null
                        ? Prisma.DbNull
                        : (model.domainRules as Prisma.InputJsonValue),
                sniRegeneration:
                    model.sniRegeneration == null
                        ? Prisma.DbNull
                        : (model.sniRegeneration as Prisma.InputJsonValue),
                xhttpExtraParams: model.xhttpExtraParams as Prisma.InputJsonValue,
                muxParams: model.muxParams as Prisma.InputJsonValue,
                sockoptParams: model.sockoptParams as Prisma.InputJsonValue,
                finalMask: model.finalMask as Prisma.InputJsonValue,
            },
            include: INCLUDE_RELATED,
        });

        return this.hostsConverter.fromPrismaModelToEntity(result);
    }

    public async findByUUID(uuid: string): Promise<HostsEntity | null> {
        const result = await this.prisma.tx.hosts.findUnique({
            where: { uuid },
            include: INCLUDE_RELATED,
        });
        if (!result) {
            return null;
        }
        return this.hostsConverter.fromPrismaModelToEntity(result);
    }

    public async update({
        uuid,
        ...data
    }: Partial<Omit<HostsEntity, 'internalSquads' | 'nodes'>>): Promise<HostsEntity> {
        const result = await this.prisma.tx.hosts.update({
            where: {
                uuid,
            },
            data: {
                ...data,
                domainRules:
                    data.domainRules === undefined
                        ? undefined
                        : data.domainRules === null
                          ? Prisma.DbNull
                          : (data.domainRules as Prisma.InputJsonValue),
                sniRegeneration:
                    data.sniRegeneration === undefined
                        ? undefined
                        : data.sniRegeneration === null
                          ? Prisma.DbNull
                          : (data.sniRegeneration as Prisma.InputJsonValue),
                xhttpExtraParams: data.xhttpExtraParams as Prisma.InputJsonValue,
                muxParams: data.muxParams as Prisma.InputJsonValue,
                sockoptParams: data.sockoptParams as Prisma.InputJsonValue,
                finalMask: data.finalMask as Prisma.InputJsonValue,
            },
            include: INCLUDE_RELATED,
        });

        return this.hostsConverter.fromPrismaModelToEntity(result);
    }

    public async updateMany({
        uuids,
        data,
    }: {
        uuids: string[];
        data: Partial<Omit<HostsEntity, 'internalSquads' | 'nodes'>>;
    }): Promise<number> {
        const result = await this.prisma.tx.hosts.updateMany({
            where: {
                uuid: {
                    in: uuids,
                },
            },
            data: {
                ...data,
                xhttpExtraParams: data.xhttpExtraParams as Prisma.InputJsonValue,
                muxParams: data.muxParams as Prisma.InputJsonValue,
                sockoptParams: data.sockoptParams as Prisma.InputJsonValue,
                finalMask: data.finalMask as Prisma.InputJsonValue,
            },
        });

        return result.count;
    }

    public async findByCriteria(
        dto: Omit<
            Partial<HostsEntity>,
            | 'domainRules'
            | 'sniRegeneration'
            | 'xhttpExtraParams'
            | 'muxParams'
            | 'sockoptParams'
            | 'nodes'
            | 'internalSquads'
            | 'excludeFromSubscriptionTypes'
            | 'finalMask'
            | 'tags'
            | 'mapper'
            | 'includeInSrrRules'
        >,
    ): Promise<HostsEntity[]> {
        const list = await this.prisma.tx.hosts.findMany({
            where: dto,
            include: INCLUDE_RELATED,
        });
        return this.hostsConverter.fromPrismaModelsToEntities(list);
    }

    public async findAll(): Promise<HostsEntity[]> {
        const list = await this.prisma.tx.hosts.findMany({
            orderBy: {
                viewPosition: 'asc',
            },
            include: INCLUDE_RELATED,
        });
        return this.hostsConverter.fromPrismaModelsToEntities(list);
    }

    public async deleteByUUID(uuid: string): Promise<boolean> {
        const result = await this.prisma.tx.hosts.delete({ where: { uuid } });
        return !!result;
    }

    public async deleteMany(uuids: string[]): Promise<boolean> {
        const result = await this.prisma.tx.hosts.deleteMany({ where: { uuid: { in: uuids } } });
        return !!result;
    }

    public async enableMany(uuids: string[]): Promise<boolean> {
        const result = await this.prisma.tx.hosts.updateMany({
            where: { uuid: { in: uuids } },
            data: { isDisabled: false },
        });
        return !!result;
    }

    public async disableMany(uuids: string[]): Promise<boolean> {
        const result = await this.prisma.tx.hosts.updateMany({
            where: { uuid: { in: uuids } },
            data: { isDisabled: true },
        });
        return !!result;
    }

    public async findActiveHostsByUserId(
        userId: bigint,
        returnDisabledHosts: boolean = false,
        returnHiddenHosts: boolean = false,
    ) {
        return await this.qb.kysely
            .selectFrom('hosts')
            .selectAll('hosts')
            .select(sql<boolean>`false`.as('ambiguousTraffic'))
            .select(
                sql<boolean>`era_host_available(${userId}, ${sql.ref('hosts.configProfileInboundUuid')})`.as(
                    'eligibleAlwaysAvailable',
                ),
            )
            .innerJoinLateral(
                sql<{
                    usedBytes: string;
                    effectiveLimitBytes: string;
                    trafficPaused: boolean;
                }>`(SELECT used_bytes::text AS used_bytes,effective_limit::text AS effective_limit_bytes,paused AS traffic_paused FROM xera_limit_state('HOST',${sql.ref('hosts.uuid')}::text,${userId}))`.as(
                    'quota',
                ),
                (join) => join.onTrue(),
            )
            .select(['quota.usedBytes', 'quota.effectiveLimitBytes', 'quota.trafficPaused'])
            .where((eb) =>
                eb.exists(
                    eb
                        .selectFrom('internalSquadInbounds')
                        .innerJoin(
                            'internalSquadMembers',
                            'internalSquadMembers.internalSquadUuid',
                            'internalSquadInbounds.internalSquadUuid',
                        )
                        .whereRef(
                            'internalSquadInbounds.inboundUuid',
                            '=',
                            'hosts.configProfileInboundUuid',
                        )
                        .where('internalSquadMembers.userId', '=', userId)
                        .where((eb2) =>
                            eb2(
                                eb2.exists(
                                    eb2
                                        .selectFrom('internalSquadHostLinks')
                                        .whereRef(
                                            'internalSquadHostLinks.hostUuid',
                                            '=',
                                            'hosts.uuid',
                                        )
                                        .whereRef(
                                            'internalSquadHostLinks.squadUuid',
                                            '=',
                                            'internalSquadInbounds.internalSquadUuid',
                                        )
                                        .select(eb2.val(1).as('one')),
                                ),
                                '=',
                                eb2.parens(
                                    'hosts.internalSquadsMode',
                                    '=',
                                    INTERNAL_SQUADS_MODE.ALLOW_ONLY,
                                ),
                            ),
                        )
                        .select(eb.val(1).as('one')),
                ),
            )
            .$if(!returnDisabledHosts, (eb) => eb.where('hosts.isDisabled', '=', false))
            .$if(!returnHiddenHosts, (eb) => eb.where('hosts.isHidden', '=', false))
            .orderBy('hosts.viewPosition', 'asc')
            .execute();
    }

    public async regenerateInboundShortIds(
        hostUuid: string,
        inboundUuid: string,
        shortIds: string[],
    ): Promise<boolean> {
        const inbound = await this.prisma.tx.configProfileInbounds.findUnique({
            where: { uuid: inboundUuid },
        });
        if (!inbound?.rawInbound) {
            return false;
        }
        const raw = structuredClone(inbound.rawInbound) as Record<string, unknown>;
        const reality = (raw.realitySettings ?? raw.reality) as Record<string, unknown> | undefined;
        if (!reality || !shortIds.length) return false;
        reality.shortIds = shortIds;
        const result = await this.prisma.tx.configProfileInbounds.updateMany({
            where: {
                uuid: inboundUuid,
                rawInbound: { equals: inbound.rawInbound },
                hosts: { some: { uuid: hostUuid }, every: { uuid: hostUuid } },
            },
            data: { rawInbound: raw as Prisma.InputJsonValue },
        });
        return result.count === 1;
    }

    public async getInboundsByUuids(uuids: string[]) {
        if (uuids.length === 0) {
            return [];
        }

        return await this.qb.kysely
            .selectFrom('configProfileInbounds')
            .select(['uuid', 'rawInbound', 'tag'])
            .where(
                'uuid',
                'in',
                uuids.map((u) => getKyselyUuid(u)),
            )
            .execute();
    }

    public async getXrayAssignmentCatalog() {
        return this.qb.kysely
            .selectFrom('subscriptionTemplates')
            .select([
                'uuid',
                'name',
                sql<object>`jsonb_build_object('remnawave', jsonb_build_object(
                'assignments', template_json #> '{remnawave,assignments}',
                'assignTo', template_json #> '{remnawave,assignTo}'
            ))`.as('templateJson'),
            ])
            .where('templateType', '=', 'XRAY_JSON')
            .orderBy('viewPosition', 'asc')
            .orderBy('uuid', 'asc')
            .execute();
    }

    public async getAssignedXrayTemplates(): Promise<
        Array<{ uuid: string; name: string; templateJson: object | null; geofilesEnabled: boolean }>
    > {
        const result = await this.qb.kysely
            .selectFrom('subscriptionTemplates')
            .select(['uuid', 'name', 'templateJson', 'geofilesEnabled'])
            .where('templateType', '=', 'XRAY_JSON')
            .where(
                sql<boolean>`(template_json->'remnawave'->'assignTo' IS NOT NULL OR template_json->'remnawave'->'assignments' IS NOT NULL)`,
            )
            .orderBy('viewPosition', 'asc')
            .orderBy('uuid', 'asc')
            .execute();
        return result as Array<{
            uuid: string;
            name: string;
            templateJson: object | null;
            geofilesEnabled: boolean;
        }>;
    }

    public async getTemplatesByUuids(uuids: string[]) {
        if (uuids.length === 0) {
            return [];
        }

        return await this.qb.kysely
            .selectFrom('subscriptionTemplates')
            .select(['uuid', 'templateJson', 'geofilesEnabled'])
            .where(
                'uuid',
                'in',
                uuids.map((u) => getKyselyUuid(u)),
            )
            .execute();
    }

    public async reorderMany(dto: IReorderHost[]): Promise<boolean> {
        if (dto.length === 0) return true;

        const v = values(
            dto.map(({ uuid, viewPosition }) => ({
                uuid: sql<string>`${uuid}::uuid`,
                viewPosition: sql<number>`${viewPosition}::int`,
            })),
            'v',
        );

        await this.qb.kysely
            .updateTable('hosts as h')
            .from(v)
            .set((eb) => ({ viewPosition: eb.ref('v.viewPosition') }))
            .whereRef('h.uuid', '=', 'v.uuid')
            .execute();

        await this.syncViewPositionSequence();

        return true;
    }

    public async shiftViewPositionsAfter(viewPosition: number): Promise<void> {
        await this.prisma.tx
            .$executeRaw`UPDATE hosts SET view_position = view_position + 1 WHERE view_position > ${viewPosition}`;
    }

    public async syncViewPositionSequence(): Promise<void> {
        await this.prisma.tx
            .$executeRaw`SELECT setval('hosts_view_position_seq', (SELECT MAX(view_position) FROM hosts) + 1)`;
    }

    public async findAllTags(): Promise<string[]> {
        const result = await sql<{ tag: string }>`
            SELECT tag FROM (
                SELECT unnest(tags) AS tag FROM hosts
                UNION SELECT tag FROM xera_host_tag_limits
            ) known_tags WHERE tag IS NOT NULL ORDER BY tag
        `.execute(this.qb.kysely);
        return result.rows.map((value) => value.tag);
    }

    public async addNodesToHost(hostUuid: string, nodes: string[]): Promise<boolean> {
        if (nodes.length === 0) {
            return true;
        }

        const result = await this.prisma.tx.hostsToNodes.createMany({
            data: nodes.map((node) => ({ hostUuid, nodeUuid: node })),
            skipDuplicates: true,
        });
        return !!result;
    }

    public async addNodesToHosts(hostUuids: string[], nodes: string[]): Promise<boolean> {
        if (hostUuids.length === 0 || nodes.length === 0) {
            return true;
        }
        const result = await this.prisma.tx.hostsToNodes.createMany({
            data: hostUuids.flatMap((hostUuid) =>
                nodes.map((node) => ({ hostUuid, nodeUuid: node })),
            ),
            skipDuplicates: true,
        });
        return !!result.count;
    }

    public async clearNodesFromHost(hostUuid: string): Promise<boolean> {
        const result = await this.prisma.tx.hostsToNodes.deleteMany({
            where: { hostUuid },
        });
        return !!result;
    }

    public async clearNodesFromHosts(hostUuids: string[]): Promise<boolean> {
        const result = await this.prisma.tx.hostsToNodes.deleteMany({
            where: { hostUuid: { in: hostUuids } },
        });
        return !!result;
    }

    public async addInternalSquadsToHost(hostUuid: string, squadUuids: string[]): Promise<boolean> {
        if (squadUuids.length === 0) {
            return true;
        }

        const result = await this.prisma.tx.internalSquadHostLinks.createMany({
            data: squadUuids.map((squad) => ({ hostUuid, squadUuid: squad })),
            skipDuplicates: true,
        });
        return !!result;
    }

    public async addInternalSquadsToHosts(
        hostUuids: string[],
        squadUuids: string[],
    ): Promise<boolean> {
        if (hostUuids.length === 0 || squadUuids.length === 0) {
            return true;
        }

        const result = await this.prisma.tx.internalSquadHostLinks.createMany({
            data: hostUuids.flatMap((hostUuid) =>
                squadUuids.map((squad) => ({ hostUuid, squadUuid: squad })),
            ),
            skipDuplicates: true,
        });
        return !!result;
    }

    public async clearInternalSquadsFromHost(hostUuid: string): Promise<boolean> {
        const result = await this.prisma.tx.internalSquadHostLinks.deleteMany({
            where: { hostUuid },
        });
        return !!result;
    }

    public async clearInternalSquadsFromHosts(hostUuids: string[]): Promise<boolean> {
        const result = await this.prisma.tx.internalSquadHostLinks.deleteMany({
            where: { hostUuid: { in: hostUuids } },
        });
        return !!result;
    }
}
