import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';

import { PrometheusReporterModule } from '@integration-modules/prometheus-reporter/prometheus-reporter.module';

import { BackupsModule } from '@modules/backups/backups.module';
import { HostsModule } from '@modules/hosts/hosts.module';
import { HwidUserDevicesModule } from '@modules/hwid-user-devices/hwid-user-devices.module';
import { NodeHealthLogService } from '@modules/nodes/node-health-log.service';
import { NodesModule } from '@modules/nodes/nodes.module';
import { SubscriptionTemplateModule } from '@modules/subscription-template/subscription-template.module';

import { ENQUEUE_SERVICES } from './enqueue';
import { EVENT_LISTENERS } from './events';
import { METRIC_PROVIDERS } from './metrics-providers';
import { JOBS_SERVICES } from './tasks';
import { CascadeReconciliationTask } from './tasks/cascade-reconciliation.task';
import { DeviceReconciliationTask } from './tasks/device-reconciliation.task';
import { NodeMetricsSubscriber } from './tasks/export-metrics/node-metrics.subscriber';
import { FrozenUsersResumeTask } from './tasks/frozen-users-resume.task';
import { GeofilesRefreshTask } from './tasks/geofiles-refresh.task';
import { HostPolicyTask } from './tasks/host-policy.task';
import { NodeHealthLogCleanupTask } from './tasks/node-health-log-cleanup.task';
import { PortPlanDispatchTask } from './tasks/port-plan-dispatch.task';
import { QuotaCoordinatorTask } from './tasks/quota-coordinator.task';
import { QuotaFinalizationDispatchTask } from './tasks/quota-finalization-dispatch.task';
import { XrayModeApplyTask } from './tasks/xray-mode-apply.task';

@Module({
    imports: [
        CqrsModule,
        NodesModule,
        PrometheusReporterModule,
        BackupsModule,
        HostsModule,
        HwidUserDevicesModule,
        SubscriptionTemplateModule,
    ],
    controllers: [],
    providers: [
        ...ENQUEUE_SERVICES,
        ...JOBS_SERVICES,
        ...METRIC_PROVIDERS,
        ...EVENT_LISTENERS,
        NodeMetricsSubscriber,
        NodeHealthLogService,
        NodeHealthLogCleanupTask,
        HostPolicyTask,
        CascadeReconciliationTask,
        DeviceReconciliationTask,
        FrozenUsersResumeTask,
        GeofilesRefreshTask,
        PortPlanDispatchTask,
        QuotaCoordinatorTask,
        QuotaFinalizationDispatchTask,
        XrayModeApplyTask,
    ],
})
export class SchedulerModule {}
