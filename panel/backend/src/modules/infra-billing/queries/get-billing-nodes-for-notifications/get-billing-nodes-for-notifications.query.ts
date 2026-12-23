import { Query } from '@nestjs/cqrs';

import { TResult } from '@common/types';

import type { BillingReminderRow } from '@modules/infra-billing/billing-reminder';

export class GetBillingNodesForNotificationsQuery extends Query<TResult<BillingReminderRow[]>> {
    constructor() {
        super();
    }
}
