import { CoreManagementFeature } from '@features/dashboard/nodes/core-management/core-management.feature'
import { NodeUpgradeFeature } from '@features/dashboard/nodes/core-management/node-upgrade.feature'
import { GetActiveSessionsOnNodeFeature } from '@features/ui/dashboard/nodes/get-active-sesions-on-node'
import { GetNodeGeocheckFeature } from '@features/ui/dashboard/nodes/get-node-geocheck'
import { GetNodeInboundsHostsFeature } from '@features/ui/dashboard/nodes/get-node-inbounds-hosts'
import { GetNodeLinkedHostsFeature } from '@features/ui/dashboard/nodes/get-node-linked-hosts'
import { GetNodeUsersUsageFeature } from '@features/ui/dashboard/nodes/get-node-users-usage'
import { OpenNodeSshFeature } from '@features/ui/dashboard/nodes/open-node-ssh'
import { githubDarkTheme } from '@json-edit-react/themes'
import {
    ActionIcon,
    Badge,
    Box,
    Divider,
    Group,
    Loader,
    Paper,
    Progress,
    SimpleGrid,
    Text,
    ThemeIconProps,
    Tooltip
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { GetNodeCommand, UpdateNodeCommand } from '@remnawave/backend-contract'
import { JsonViewer } from 'json-edit-react'
import { memo, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
    PiArrowsCounterClockwise,
    PiCloudArrowUpDuotone,
    PiPulseDuotone,
    PiUsersDuotone,
    PiWarningCircle
} from 'react-icons/pi'
import { TbJson, TbPower, TbWifi, TbWifiOff } from 'react-icons/tb'

import { queryClient } from '@shared/api'
import { QueryKeys, useDisableNode, useEnableNode, useGetNodeMetadata } from '@shared/api/hooks'
import { translateUiText as uiText } from '@shared/i18n/interface-text'
import { Logo } from '@shared/ui'
import { XrayLogo } from '@shared/ui/logos'
import { NodeHealthDetails } from '@shared/ui/node-health/node-health'
import { BaseOverlayHeader } from '@shared/ui/overlays/base-overlay-header'
import { SectionCard } from '@shared/ui/section-card'
import { prettifyBytesUtil } from '@shared/utils/bytes'
import { getNodeHealth } from '@shared/utils/node-health'
import { hasNodeMetric } from '@shared/utils/node-metric'
import { nodeNeedsCustomUpgrade } from '@shared/utils/node-policy-status'
import { getNodeResetDaysUtil, getXrayUptimeUtil } from '@shared/utils/time-utils'

import { getNodeStatus } from '../node-status'
import classes from './node-details-card.module.css'

interface IProps {
    node: GetNodeCommand.Response['response']
}

export const NodeDetailsCardWidget = memo((props: IProps) => {
    const { node } = props

    const { t } = useTranslation()
    const connectionStatus = getNodeStatus(node)
    const healthLevel = getNodeHealth(node).level
    const resetDays = getNodeResetDaysUtil(
        node.isTrafficTrackingActive ? node.trafficResetDay : null
    )

    const mutationParams = {
        route: {
            uuid: node.uuid
        },
        mutationFns: {
            onSuccess: async (node: UpdateNodeCommand.Response['response']) => {
                await queryClient.setQueryData(
                    QueryKeys.nodes.getNode({ uuid: node.uuid }).queryKey,
                    node
                )
            }
        }
    }

    const { data: metadata, isLoading: isMetadataLoading } = useGetNodeMetadata({
        route: { uuid: node.uuid }
    })
    const { mutate: disableNode, isPending: isDisableNodePending } = useDisableNode(mutationParams)
    const { mutate: enableNode, isPending: isEnableNodePending } = useEnableNode(mutationParams)

    const isConfigMissing = useMemo(() => {
        return (
            node.configProfile.activeConfigProfileUuid === null ||
            node.configProfile.activeInbounds.length === 0
        )
    }, [node.configProfile])

    const { IconComponent, themeIconColor } = useMemo(() => {
        let IconComponent: React.ComponentType<{ size: number }>
        let themeIconColor: ThemeIconProps['color'] = 'red'

        if (node.isDisabled) {
            IconComponent = TbWifiOff
            themeIconColor = 'gray'
            return { IconComponent, themeIconColor }
        }

        if (node.isConnecting) {
            IconComponent = PiCloudArrowUpDuotone
            themeIconColor = 'yellow'
        } else if (isConfigMissing) {
            IconComponent = PiWarningCircle
            themeIconColor = 'red'
        } else if (node.isConnected && nodeNeedsCustomUpgrade(node.lastStatusMessage)) {
            IconComponent = TbWifi
            themeIconColor = 'violet'
        } else if (
            node.isConnected &&
            (healthLevel === 'attention' || healthLevel === 'critical')
        ) {
            IconComponent = PiWarningCircle
            themeIconColor = 'yellow'
        } else if (connectionStatus === 'limited') {
            IconComponent = PiPulseDuotone
            themeIconColor = 'blue'
        } else if (connectionStatus === 'connected') {
            IconComponent = TbWifi
            themeIconColor = 'teal'
        } else {
            IconComponent = PiWarningCircle
            themeIconColor = 'red'
        }

        return { IconComponent, themeIconColor }
    }, [
        node.isConnected,
        node.isConnecting,
        node.isDisabled,
        node.lastStatusMessage,
        isConfigMissing,
        connectionStatus,
        healthLevel
    ])

    const trafficData = useMemo(() => {
        let maxData = '∞'
        let percentage = 0

        const prettyUsedData = prettifyBytesUtil(node.trafficUsedBytes || 0) || '0 B'

        if (node.isTrafficTrackingActive) {
            maxData = prettifyBytesUtil(node.trafficLimitBytes || 0) || '∞'
            if (node.trafficLimitBytes === 0) {
                percentage = 100
            } else {
                percentage = Math.floor(
                    ((node.trafficUsedBytes ?? 0) * 100) / (node.trafficLimitBytes ?? 0)
                )
            }
        }

        return {
            maxData,
            percentage,
            prettyUsedData,
            isUnlimited: !node.isTrafficTrackingActive || node.trafficLimitBytes === 0
        }
    }, [node.trafficUsedBytes, node.trafficLimitBytes, node.isTrafficTrackingActive])

    const getProgressColor = useCallback(() => {
        if (trafficData.isUnlimited) return 'teal'
        if (trafficData.percentage > 95) return 'red'
        if (trafficData.percentage > 80) return 'yellow.4'
        return 'teal'
    }, [trafficData.percentage, trafficData.isUnlimited])

    const handleToggleNodeStatus = () => {
        if (node.isDisabled) {
            enableNode({})
        } else {
            disableNode({})
        }
    }

    return (
        <SectionCard.Root>
            <SectionCard.Section>
                <Group gap="sm" wrap="wrap">
                    <CoreManagementFeature nodes={[node]} />
                    <NodeUpgradeFeature node={node} />
                </Group>
            </SectionCard.Section>
            <SectionCard.Section>
                <Group align="flex-center" justify="space-between">
                    <BaseOverlayHeader
                        iconColor={themeIconColor}
                        IconComponent={IconComponent}
                        iconSize={20}
                        iconVariant="soft"
                        title={t('node-details-card.widget.node-details')}
                        titleOrder={5}
                    />

                    <Group gap="xs">
                        {(connectionStatus === 'connected' || connectionStatus === 'limited') && (
                            <Tooltip
                                label={t(
                                    connectionStatus === 'limited'
                                        ? 'xera-node-health.limited-help'
                                        : 'node-stats.card.represents-the-uptime-of-the-xray-core'
                                )}
                            >
                                <Badge
                                    color={connectionStatus === 'limited' ? 'blue' : 'teal'}
                                    h={28}
                                    leftSection={<XrayLogo size={14} />}
                                    size="lg"
                                    variant="light"
                                    visibleFrom="sm"
                                >
                                    {connectionStatus === 'limited'
                                        ? '—'
                                        : getXrayUptimeUtil(node.xrayUptime)}
                                </Badge>
                            </Tooltip>
                        )}
                        {!isConfigMissing && (
                            <Tooltip
                                label={
                                    node.isDisabled
                                        ? t('node-details-card.widget.enable-node')
                                        : t('node-details-card.widget.disable-node')
                                }
                            >
                                <ActionIcon
                                    color={node.isDisabled ? 'teal' : 'red'}
                                    disabled={isDisableNodePending || isEnableNodePending}
                                    onClick={handleToggleNodeStatus}
                                    size="md"
                                    style={{
                                        backgroundColor: node.isDisabled
                                            ? 'rgba(45, 212, 191, 0.15)'
                                            : 'rgba(239, 68, 68, 0.15)',
                                        border: `1px solid ${
                                            node.isDisabled
                                                ? 'rgba(45, 212, 191, 0.3)'
                                                : 'rgba(239, 68, 68, 0.3)'
                                        }`,
                                        boxShadow: `0 0 10px ${
                                            node.isDisabled
                                                ? 'rgba(45, 212, 191, 0.2)'
                                                : 'rgba(239, 68, 68, 0.2)'
                                        }`
                                    }}
                                    variant="light"
                                >
                                    {isDisableNodePending || isEnableNodePending ? (
                                        <Loader
                                            color={node.isDisabled ? 'teal' : 'red'}
                                            size="xs"
                                        />
                                    ) : (
                                        <TbPower
                                            size={16}
                                            style={{
                                                color: node.isDisabled
                                                    ? 'var(--mantine-color-teal-4)'
                                                    : 'var(--mantine-color-red-4)'
                                            }}
                                        />
                                    )}
                                </ActionIcon>
                            </Tooltip>
                        )}

                        {isConfigMissing && (
                            <Tooltip
                                label={t(
                                    'node-details-card.widget.config-profile-or-inbounds-is-missing'
                                )}
                            >
                                <ActionIcon
                                    color="gray"
                                    disabled
                                    size="md"
                                    style={{
                                        backgroundColor: 'rgba(107, 114, 128, 0.15)',
                                        border: `1px solid rgba(107, 114, 128, 0.3)`,
                                        boxShadow: `0 0 10px rgba(107, 114, 128, 0.2)`,
                                        opacity: 0.7
                                    }}
                                    variant="light"
                                >
                                    <TbPower
                                        size={16}
                                        style={{
                                            color: 'var(--mantine-color-teal-4)'
                                        }}
                                    />
                                </ActionIcon>
                            </Tooltip>
                        )}
                    </Group>
                </Group>
            </SectionCard.Section>

            <SectionCard.Section>
                <NodeHealthDetails node={node} />
            </SectionCard.Section>

            <SectionCard.Section>
                <Group gap="xs" justify="flex-end">
                    <Group gap="xs" justify="center">
                        <Tooltip label={uiText('metadata-9eddf57')}>
                            <ActionIcon
                                color="teal"
                                disabled={!metadata}
                                loading={isMetadataLoading}
                                onClick={() => {
                                    if (!metadata) return
                                    modals.open({
                                        centered: true,
                                        size: 'auto',
                                        title: (
                                            <BaseOverlayHeader
                                                iconColor="teal"
                                                IconComponent={TbJson}
                                                iconVariant="soft"
                                                title={uiText('metadata-9eddf57')}
                                            />
                                        ),
                                        children: (
                                            <Box>
                                                <JsonViewer
                                                    collapse={3}
                                                    data={metadata.metadata as object}
                                                    indent={4}
                                                    maxWidth="100%"
                                                    rootName=""
                                                    theme={githubDarkTheme}
                                                />
                                            </Box>
                                        )
                                    })
                                }}
                                size="lg"
                                variant="soft"
                            >
                                <TbJson size={22} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>

                    <Divider opacity={0.3} orientation="vertical" />

                    <Group gap="xs" justify="center">
                        <GetNodeLinkedHostsFeature nodeUuid={node.uuid} />
                        <GetNodeInboundsHostsFeature nodeUuid={node.uuid} />
                    </Group>

                    <Divider opacity={0.3} orientation="vertical" />

                    <Group gap="xs" justify="center">
                        <GetNodeGeocheckFeature node={node} />
                        <OpenNodeSshFeature node={node} />
                        <GetNodeUsersUsageFeature nodeUuid={node.uuid} />
                        <GetActiveSessionsOnNodeFeature nodeUuid={node.uuid} />
                    </Group>
                </Group>
            </SectionCard.Section>

            <SectionCard.Section>
                <Box>
                    <Group gap="xs" justify="space-between" mb={6}>
                        <Group gap={6}>
                            <Text c="gray.3" ff="monospace" fw={600} size="sm">
                                {trafficData.prettyUsedData}
                            </Text>
                        </Group>
                        <Text c="dimmed" size="xs">
                            {trafficData.maxData}
                        </Text>
                    </Group>

                    <Progress
                        color={getProgressColor()}
                        radius="sm"
                        size="sm"
                        value={trafficData.isUnlimited ? 100 : trafficData.percentage}
                    />

                    {resetDays !== null && (
                        <Group gap={4} justify="center" mt={6}>
                            <PiArrowsCounterClockwise
                                color="var(--mantine-color-dimmed)"
                                size={12}
                            />
                            <Text c="dimmed" size="xs">
                                {t('node-stats.card.traffic-refill-in-days')} {resetDays}
                            </Text>
                        </Group>
                    )}
                </Box>
            </SectionCard.Section>
            {node.isConnected && (
                <SectionCard.Section>
                    <SimpleGrid
                        cols={{
                            base: 1,
                            xs: 2,
                            sm: 3
                        }}
                        spacing="xs"
                    >
                        <Paper
                            className={classes.stat}
                            p="xs"
                            radius="md"
                            style={{
                                background:
                                    node.usersOnline! > 0
                                        ? 'rgba(45, 212, 191, 0.08)'
                                        : 'rgba(107, 114, 128, 0.08)',
                                border: `1px solid ${
                                    node.usersOnline! > 0
                                        ? 'rgba(45, 212, 191, 0.2)'
                                        : 'rgba(107, 114, 128, 0.2)'
                                }`
                            }}
                        >
                            <Group
                                className={classes.statRow}
                                gap={6}
                                justify="center"
                                wrap="nowrap"
                            >
                                <PiUsersDuotone
                                    color={
                                        node.usersOnline! > 0
                                            ? 'var(--mantine-color-teal-5)'
                                            : 'var(--mantine-color-gray-6)'
                                    }
                                    size={16}
                                />
                                <Text
                                    c={node.usersOnline! > 0 ? 'teal.5' : 'gray.6'}
                                    fw={600}
                                    size="sm"
                                >
                                    {hasNodeMetric(node.usersOnline) ? node.usersOnline : '—'}
                                </Text>
                            </Group>
                        </Paper>

                        {node.versions && (
                            <Paper
                                className={classes.stat}
                                p="xs"
                                radius="md"
                                style={{
                                    background: 'rgba(139, 92, 246, 0.08)',
                                    border: '1px solid rgba(139, 92, 246, 0.2)'
                                }}
                            >
                                <Tooltip
                                    label={`${t('node-details-card.widget.xray-core-version')}: ${node.versions.xray}`}
                                >
                                    <Group
                                        className={classes.statRow}
                                        gap={6}
                                        justify="center"
                                        wrap="nowrap"
                                    >
                                        <XrayLogo color="var(--mantine-color-violet-5)" size={16} />
                                        <Text c="violet.5" fw={600} size="xs" truncate>
                                            {node.versions.xray}
                                        </Text>
                                    </Group>
                                </Tooltip>
                            </Paper>
                        )}

                        {connectionStatus === 'connected' && (
                            <Paper
                                className={classes.stat}
                                hiddenFrom="sm"
                                p="xs"
                                radius="md"
                                style={{
                                    background: 'rgba(20, 184, 166, 0.08)', // teal-500 at 8%
                                    border: '1px solid rgba(20, 184, 166, 0.2)' // teal-500 at 20%
                                }}
                            >
                                <Tooltip
                                    label={t(
                                        'node-stats.card.represents-the-uptime-of-the-xray-core'
                                    )}
                                >
                                    <Group
                                        className={classes.statRow}
                                        gap={6}
                                        justify="center"
                                        wrap="nowrap"
                                    >
                                        <XrayLogo color="var(--mantine-color-teal-5)" size={16} />
                                        <Text
                                            c="teal.5"
                                            fw={600}
                                            size="sm"
                                            truncate
                                            style={{ textTransform: 'uppercase' }}
                                        >
                                            {getXrayUptimeUtil(node.xrayUptime)}
                                        </Text>
                                    </Group>
                                </Tooltip>
                            </Paper>
                        )}

                        {node.versions && (
                            <Paper
                                className={classes.stat}
                                p="xs"
                                radius="md"
                                style={{
                                    background: 'rgba(99, 102, 241, 0.08)',
                                    border: '1px solid rgba(99, 102, 241, 0.2)'
                                }}
                            >
                                <Tooltip
                                    label={`${t('node-details-card.widget.remnawave-node-version')}: ${node.versions.node}`}
                                >
                                    <Group
                                        className={classes.statRow}
                                        gap={6}
                                        justify="center"
                                        wrap="nowrap"
                                    >
                                        <Logo color="var(--mantine-color-indigo-5)" size={16} />
                                        <Text c="indigo.5" fw={600} size="xs" truncate>
                                            {node.versions.node}
                                        </Text>
                                    </Group>
                                </Tooltip>
                            </Paper>
                        )}
                    </SimpleGrid>
                </SectionCard.Section>
            )}
        </SectionCard.Root>
    )
})
