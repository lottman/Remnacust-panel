import { InfraBillingNodes } from '@prisma/client';

import { NodesEntity } from '@modules/nodes/entities';

import { InfraProviderEntity } from './infra-provider.entity';

export class InfraBillingNodeEntity implements InfraBillingNodes {
    public uuid: string;
    public nodeUuid: null | string;
    public providerUuid: string;
    public name: null | string;
    public nextBillingAt: Date;
    public amountMinor: number | null;
    public currency: string;

    public createdAt: Date;
    public updatedAt: Date;

    public provider: Pick<InfraProviderEntity, 'uuid' | 'name' | 'faviconLink' | 'loginUrl'>;
    public node: null | Pick<NodesEntity, 'uuid' | 'name' | 'countryCode'>;

    constructor(billingNode: Partial<InfraBillingNodes>) {
        Object.assign(this, billingNode);
        return this;
    }
}
