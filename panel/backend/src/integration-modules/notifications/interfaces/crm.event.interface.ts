import { TCRMEvents } from '@libs/contracts/constants';

import type { BillingReminderRow } from '@modules/infra-billing/billing-reminder';

interface ICrmEvent {
    providerName: string;
    nodeName: string;
    nextBillingAt: Date;
    loginUrl: string;
    billingSummary?: {
        date: string;
        items: BillingReminderRow[];
        totals: Array<{ currency: string; amountMinor: number }>;
        message: string;
    };
}

export class CrmEvent {
    eventName: TCRMEvents;
    data: ICrmEvent;
    skipTelegramNotification?: boolean;

    constructor(data: ICrmEvent, event: TCRMEvents, skipTelegramNotification?: boolean) {
        this.eventName = event;
        this.data = data;
        this.skipTelegramNotification = skipTelegramNotification ?? false;
    }
}
