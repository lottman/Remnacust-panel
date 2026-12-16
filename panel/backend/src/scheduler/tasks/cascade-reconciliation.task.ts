import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';

import { HostCascadeService } from '@common/host-policy/host-cascade.service';

@Injectable()
export class CascadeReconciliationTask {
    constructor(private readonly cascades: HostCascadeService) {}

    @Cron('*/10 * * * * *', { name: 'cascadeReconciliation', waitForCompletion: true })
    async run(): Promise<void> {
        await this.cascades.reconcile();
    }
}
