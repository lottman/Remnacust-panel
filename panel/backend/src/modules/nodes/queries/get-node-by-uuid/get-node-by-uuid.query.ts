import { Query } from '@nestjs/cqrs';

import { TResult } from '@common/types';

import { NodesEntity } from '../../entities/nodes.entity';

export type NodeHealthState = Pick<
    NodesEntity,
    'isConnected' | 'isConnecting' | 'isDisabled' | 'controlRevision' | 'lastStatusMessage'
>;

export class GetNodeByUuidQuery<Projection extends 'full' | 'health' = 'full'> extends Query<
    TResult<Projection extends 'health' ? NodeHealthState : NodesEntity>
> {
    constructor(
        public readonly uuid: string,
        public readonly projection?: Projection,
    ) {
        super();
    }
}
