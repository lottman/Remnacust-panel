import { sql } from 'kysely';

import { ConflictException, Injectable, Logger } from '@nestjs/common';

import { TxKyselyService } from '@common/database';
import { settleConcurrent } from '@common/utils/settle-concurrent';

import { HostAccessService } from './host-access.service';
import { HostPolicyService } from './host-policy.service';
import { identityAccessQuery } from './identity-access-query';

@Injectable()
export class HostCascadeService {
    private readonly logger = new Logger(HostCascadeService.name);

    constructor(
        private readonly db: TxKyselyService,
        private readonly policies: HostPolicyService,
        private readonly access: HostAccessService,
    ) {}

    private eligible(userId: bigint, hostUuid?: string) {
        return identityAccessQuery(sql`SELECT u.id AS user_id,h.uuid AS host_uuid,
            h.uuid AS owner_uuid,h.uuid AS source_uuid,NULL::text AS hwid,u.vless_uuid AS parent
            FROM users u CROSS JOIN hosts h
            JOIN config_profile_inbounds i ON i.uuid=h.config_profile_inbound_uuid
            WHERE u.id=${userId} AND u.status='ACTIVE' AND u.expire_at>(now() AT TIME ZONE 'UTC')
            AND i.raw_inbound->>'protocol'='vless'
            ${hostUuid ? sql`AND h.uuid=${hostUuid}::uuid` : sql``}`);
    }

    async list(userId: bigint) {
        const state = await this.policies.scopes(undefined, undefined, false, {
            identities: false,
        });
        const result = await sql<{
            uuid: string;
            remark: string;
            address: string;
            port: number;
            inbound: string;
            enabled: boolean | null;
            pending: boolean;
            allowed: boolean;
        }>`SELECT h.uuid,h.remark,h.address,h.port,h.config_profile_inbound_uuid AS inbound,
            c.enabled,c.delivery_due_at IS NOT NULL AS pending,COALESCE(a.allowed,false) AS allowed
            FROM hosts h LEFT JOIN xera_host_cascades c ON c.host_uuid=h.uuid
            LEFT JOIN (${this.eligible(userId)}) a ON a."hostUuid"=h.uuid
            WHERE c.user_id=${userId} OR (c.host_uuid IS NULL AND a.allowed)
            ORDER BY h.remark,h.uuid`.execute(this.db.kysely);
        return result.rows.flatMap(({ inbound, allowed, ...host }) => {
            const available = allowed && state.protectedInboundIds.has(inbound);
            return available || host.enabled !== null ? [{ ...host, available }] : [];
        });
    }

    async change(userId: bigint, hostUuid: string, action: 'enable' | 'disable' | 'show') {
        if (action !== 'disable') {
            const state = await this.policies.scopes(undefined, undefined, false, {
                identities: false,
            });
            const host = state.hosts.find((h) => h.uuid === hostUuid);
            if (!host?.inboundUuid || !state.protectedInboundIds.has(host.inboundUuid))
                throw new ConflictException('Cascade unavailable');
        }
        const query =
            action === 'show'
                ? sql<{
                      uuid: string;
                      pending: boolean;
                  }>`SELECT c.credential_uuid AS uuid,c.delivery_due_at IS NOT NULL AS pending
                FROM xera_host_cascades c JOIN (${this.eligible(userId, hostUuid)}) a ON a."hostUuid"=c.host_uuid
                WHERE c.user_id=${userId} AND c.enabled AND a.allowed`
                : action === 'enable'
                  ? sql<{
                        uuid: string;
                        pending: boolean;
                    }>`INSERT INTO xera_host_cascades AS c (host_uuid,user_id)
                    SELECT a."hostUuid",a."userId"::bigint FROM (${this.eligible(userId, hostUuid)}) a WHERE a.allowed
                    ON CONFLICT(host_uuid) DO UPDATE SET enabled=true,
                      delivery_revision=CASE WHEN c.enabled THEN c.delivery_revision ELSE gen_random_uuid() END,
                      delivery_due_at=CASE WHEN c.enabled THEN c.delivery_due_at ELSE now() END
                    WHERE c.user_id=excluded.user_id
                    RETURNING credential_uuid AS uuid,delivery_due_at IS NOT NULL AS pending`
                  : sql<{
                        uuid: string;
                        pending: boolean;
                    }>`UPDATE xera_host_cascades SET enabled=false,
                    delivery_revision=CASE WHEN enabled THEN gen_random_uuid() ELSE delivery_revision END,
                    delivery_due_at=CASE WHEN enabled THEN now() ELSE delivery_due_at END
                    WHERE host_uuid=${hostUuid}::uuid AND user_id=${userId}
                    RETURNING credential_uuid AS uuid,delivery_due_at IS NOT NULL AS pending`;
        const {
            rows: [key],
        } = await query.execute(this.db.kysely);
        if (!key) throw new ConflictException('Cascade unavailable');
        return action === 'disable'
            ? { ready: !key.pending }
            : { ready: !key.pending, uuid: key.uuid };
    }

    async reconcile(): Promise<void> {
        const { rows } = await sql<{
            hostUuid: string;
            userId: string;
            enabled: boolean;
            revision: string;
            lease: string;
        }>`WITH due AS (
                SELECT host_uuid FROM xera_host_cascades
                WHERE user_id IS NOT NULL AND delivery_due_at<=now()
                  AND (delivery_leased_until IS NULL OR delivery_leased_until<=now())
                ORDER BY delivery_due_at,host_uuid LIMIT 8 FOR UPDATE SKIP LOCKED
            ) UPDATE xera_host_cascades c
            SET delivery_lease=gen_random_uuid(),delivery_leased_until=now()+interval '10 minutes'
            FROM due WHERE c.host_uuid=due.host_uuid
            RETURNING c.host_uuid AS "hostUuid",c.user_id::text AS "userId",c.enabled,
                c.delivery_revision AS revision,c.delivery_lease AS lease`.execute(this.db.kysely);
        const results = await settleConcurrent(rows, 2, async (job) => {
            let ready = false;
            try {
                ready = await this.access.synchronizeCascade(
                    BigInt(job.userId),
                    job.hostUuid,
                    job.enabled,
                );
            } catch {
                this.logger.warn(`Cascade delivery pending for host ${job.hostUuid}`);
            }
            await sql`UPDATE xera_host_cascades SET delivery_lease=NULL,delivery_leased_until=NULL,
                   delivery_due_at=CASE
                     WHEN delivery_revision<>${job.revision}::uuid THEN delivery_due_at
                     WHEN ${ready} THEN NULL
                     ELSE now()+interval '30 seconds'
                   END
                WHERE host_uuid=${job.hostUuid}::uuid AND delivery_lease=${job.lease}::uuid`.execute(
                this.db.kysely,
            );
        });
        if (results.some((r) => r.status === 'rejected'))
            this.logger.warn('Cascade delivery will retry from the database');
    }
}
