import { sql } from 'kysely';

import { ConflictException, Injectable } from '@nestjs/common';

import { TxKyselyService } from '@common/database';

import { HostAccessService } from './host-access.service';
import { HostPolicyService } from './host-policy.service';
import { identityAccessQuery } from './identity-access-query';

@Injectable()
export class HostCascadeService {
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
            allowed: boolean;
        }>`SELECT h.uuid,h.remark,h.address,h.port,h.config_profile_inbound_uuid AS inbound,
            c.enabled,COALESCE(a.allowed,false) AS allowed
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
        const enabled = action !== 'disable';
        if (enabled) {
            const host = (await this.list(userId)).find((h) => h.uuid === hostUuid);
            if (!host?.available) throw new ConflictException('Cascade unavailable');
        }
        const query =
            action === 'show'
                ? sql`SELECT host_uuid FROM xera_host_cascades
                WHERE host_uuid=${hostUuid}::uuid AND user_id=${userId} AND enabled`
                : enabled
                  ? sql`INSERT INTO xera_host_cascades(host_uuid,user_id)
                SELECT a."hostUuid",a."userId"::bigint FROM (${this.eligible(userId, hostUuid)}) a WHERE a.allowed
                ON CONFLICT(host_uuid) DO UPDATE SET enabled=true
                WHERE xera_host_cascades.user_id=excluded.user_id RETURNING host_uuid`
                  : sql`UPDATE xera_host_cascades SET enabled=false
                WHERE host_uuid=${hostUuid}::uuid AND user_id=${userId} RETURNING host_uuid`;
        const delivery =
            action === 'show'
                ? query
                : sql`WITH changed AS (${query})
            INSERT INTO xera_user_access_reconciliation(user_id,base_pending)
            SELECT ${userId}::bigint,false FROM changed
            ON CONFLICT(user_id) DO UPDATE SET revision=gen_random_uuid(),attempts=0,next_attempt_at=now()
            RETURNING user_id`;
        const result = await delivery.execute(this.db.kysely);
        if (!result.rows.length) throw new ConflictException('Cascade unavailable');
        const ready = await this.access.synchronizeCascade(userId, hostUuid, enabled);
        if (!ready) return { ready: false };
        const state = await this.policies.scopes(userId);
        const host = state.hosts.find((h) => h.uuid === hostUuid);
        const key = state.identities.find((i) => i.hostUuid === hostUuid && i.cascadeUuid);
        if (
            !host?.inboundUuid ||
            !state.protectedInboundIds.has(host.inboundUuid) ||
            !key ||
            key.allowed !== enabled
        )
            return { ready: false };
        return enabled ? { ready: true, uuid: key.cascadeUuid } : { ready: true };
    }
}
