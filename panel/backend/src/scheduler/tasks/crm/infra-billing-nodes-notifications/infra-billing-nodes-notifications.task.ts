import { Injectable, Logger } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Cron } from '@nestjs/schedule';

import { EVENTS } from '@libs/contracts/constants/events/events';

import { CrmEvent } from '@integration-modules/notifications/interfaces';

import {
    billingReminderTotals,
    formatBillingReminder,
} from '@modules/infra-billing/billing-reminder';
import { GetBillingNodesForNotificationsQuery } from '@modules/infra-billing/queries/get-billing-nodes-for-notifications/get-billing-nodes-for-notifications.query';

import { JOBS_INTERVALS } from '../../../intervals';

@Injectable()
export class InfraBillingNodesNotificationsTask {
    private static readonly CRON_NAME = 'infraBillingNodesNotifications';
    private readonly logger = new Logger(InfraBillingNodesNotificationsTask.name);

    constructor(
        private readonly queryBus: QueryBus,
        private readonly eventEmitter: EventEmitter2,
    ) {}

    @Cron(JOBS_INTERVALS.CRM.INFRA_BILLING_NODES_NOTIFICATIONS, {
        name: InfraBillingNodesNotificationsTask.CRON_NAME,
        waitForCompletion: true,
        timeZone: 'UTC',
    })
    async handleCron() {
        try {
            const result = await this.queryBus.execute(new GetBillingNodesForNotificationsQuery());

            if (!result.isOk) {
                this.logger.error(result);
                return;
            }

            const items = result.response;
            if (items.length === 0) return;

            const event = EVENTS.CRM.INFRA_BILLING_PAYMENT_REMINDER;
            await this.eventEmitter.emitAsync(
                event,
                new CrmEvent(
                    {
                        nodeName: items[0].nodeName,
                        nextBillingAt: items[0].nextBillingAt,
                        providerName: '',
                        loginUrl: '',
                        billingSummary: {
                            date: new Date().toISOString().slice(0, 10),
                            items,
                            totals: billingReminderTotals(items),
                            message: formatBillingReminder(items),
                        },
                    },
                    event,
                ),
            );
        } catch (error) {
            this.logger.error(error);
        }
    }
}
