import { QueryBus } from '@nestjs/cqrs';

import { isStandaloneLocalProxyProfile } from '../config-profiles/local-proxy-profile';
import { GetConfigProfileByUuidQuery } from '../config-profiles/queries/get-config-profile-by-uuid/get-config-profile-by-uuid.query';
import type { NodesEntity } from './entities/nodes.entity';

export async function nodeProfileCanStart(
    node: Pick<NodesEntity, 'activeConfigProfileUuid' | 'activeInbounds'>,
    queryBus: QueryBus,
): Promise<boolean> {
    if (!node.activeConfigProfileUuid) return false;
    if (node.activeInbounds.length) return true;

    const profile = await queryBus.execute(
        new GetConfigProfileByUuidQuery(node.activeConfigProfileUuid),
    );
    if (!profile.isOk) throw new Error('Assigned node profile could not be loaded');
    return isStandaloneLocalProxyProfile(profile.response);
}
