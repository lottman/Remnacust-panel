import {
    Alert,
    Badge,
    Button,
    Container,
    Group,
    List,
    Radio,
    SimpleGrid,
    Stack,
    Text,
    Title,
    UnstyledButton
} from '@mantine/core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbCpu } from 'react-icons/tb'
import { z } from 'zod'

import { instance } from '@shared/api/axios'
import {
    useXrayMode,
    XRAY_MODE_ENDPOINT,
    XRAY_MODE_QUERY_KEY,
    xrayModeSchema,
    type XrayModeState
} from '@shared/api/hooks/xray-mode'
import { LoadingScreen, Page, PageHeaderShared } from '@shared/ui'
import { SectionCard } from '@shared/ui/section-card'

const compatibilitySchema = z.object({
    blockers: z.array(
        z.object({
            code: z.string(),
            id: z.string().optional(),
            name: z.string().optional(),
            paths: z.array(z.string()).optional()
        })
    )
})
const features = [
    'host-limits',
    'device-speed-limits',
    'destination-rules',
    'inactive-host-access',
    'autoselect-quota-owner',
    'live-port-plans',
    'xera-http'
] as const

export function XraySettingsPage() {
    const { t } = useTranslation()
    const settings = useXrayMode()
    const client = useQueryClient()
    const [draft, setDraft] = useState<XrayModeState | null>(null)
    const outdated = !!draft && draft.revision !== settings.data?.revision
    const selected = (!outdated && draft ? draft.mode : settings.data?.mode) ?? 'custom'
    const check = useQuery({
        queryKey: [...XRAY_MODE_QUERY_KEY, 'default-check', settings.data?.revision],
        queryFn: async () =>
            compatibilitySchema.parse(
                (await instance.get(`${XRAY_MODE_ENDPOINT}/default-check`, { timeout: 25000 })).data
                    .response
            ),
        enabled: selected === 'default' && settings.isSuccess,
        retry: false,
        staleTime: 0
    })
    const save = useMutation({
        mutationFn: async ({ mode, revision }: XrayModeState) =>
            xrayModeSchema.parse(
                (
                    await instance.patch(
                        XRAY_MODE_ENDPOINT,
                        { mode, expectedRevision: revision },
                        { timeout: 30000 }
                    )
                ).data.response
            ),
        onError: () => client.invalidateQueries({ queryKey: XRAY_MODE_QUERY_KEY }),
        onSuccess: async (state) => {
            client.setQueryData(XRAY_MODE_QUERY_KEY, state)
            setDraft(null)
            await client.invalidateQueries({ queryKey: XRAY_MODE_QUERY_KEY })
        }
    })
    const blockers = check.data?.blockers ?? []
    const dirty = !!settings.data && selected !== settings.data.mode
    if (settings.isPending) return <LoadingScreen />
    return (
        <Page title={t('xray-settings.title' as never)}>
            <PageHeaderShared
                icon={<TbCpu size={24} />}
                title={t('xray-settings.title' as never)}
            />
            <Container fluid p={0} size="xl">
                <Stack gap="lg">
                    {settings.isError ? (
                        <Alert color="red">
                            <Group justify="space-between">
                                <Text>{t('xray-settings.read-error' as never)}</Text>
                                <Button onClick={() => void settings.refetch()}>
                                    {t('common.action.refresh')}
                                </Button>
                            </Group>
                        </Alert>
                    ) : (
                        <>
                            <SectionCard.Root>
                                <SectionCard.Section>
                                    <Stack gap="sm">
                                        <Group justify="space-between">
                                            <Title order={4}>
                                                {t('xray-settings.selection' as never)}
                                            </Title>
                                            <Badge variant="light">
                                                {t(
                                                    `xray-settings.${settings.data?.mode}-title` as never
                                                )}
                                            </Badge>
                                        </Group>
                                        <Text c="dimmed" size="sm">
                                            {t('xray-settings.scope' as never)}
                                        </Text>
                                        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                                            {(['custom', 'default'] as const).map((mode) => (
                                                <UnstyledButton
                                                    key={mode}
                                                    disabled={save.isPending}
                                                    onClick={() => {
                                                        setDraft({
                                                            mode,
                                                            revision: settings.data.revision
                                                        })
                                                        save.reset()
                                                    }}
                                                    aria-pressed={selected === mode}
                                                    p="md"
                                                    style={{
                                                        border: `1px solid ${selected === mode ? 'var(--mantine-primary-color-filled)' : 'var(--panel-border)'}`,
                                                        borderRadius: 'var(--mantine-radius-md)',
                                                        background:
                                                            selected === mode
                                                                ? 'var(--mantine-primary-color-light)'
                                                                : 'var(--panel-surface)'
                                                    }}
                                                >
                                                    <Stack gap="sm">
                                                        <Group justify="space-between">
                                                            <Text fw={600}>
                                                                {t(
                                                                    `xray-settings.${mode}-title` as never
                                                                )}
                                                            </Text>
                                                            <Radio.Indicator
                                                                checked={selected === mode}
                                                                aria-hidden
                                                                style={{ flexShrink: 0 }}
                                                            />
                                                        </Group>
                                                        <Text c="dimmed" size="sm">
                                                            {t(
                                                                `xray-settings.${mode}-description` as never
                                                            )}
                                                        </Text>
                                                    </Stack>
                                                </UnstyledButton>
                                            ))}
                                        </SimpleGrid>
                                        <Text size="sm" c="dimmed">
                                            {t('xray-settings.restart-note' as never)}
                                        </Text>
                                        {outdated && (
                                            <Alert color="yellow" role="status">
                                                {t('xray-settings.changed' as never)}
                                            </Alert>
                                        )}
                                        {selected === 'default' && check.isFetching && (
                                            <Text size="sm">
                                                {t('xray-settings.checking' as never)}
                                            </Text>
                                        )}
                                        {selected === 'default' && check.isError && (
                                            <Alert color="red">
                                                <Group justify="space-between">
                                                    <Text>
                                                        {t('xray-settings.check-error' as never)}
                                                    </Text>
                                                    <Button
                                                        loading={check.isFetching}
                                                        onClick={() => void check.refetch()}
                                                    >
                                                        {t('common.action.refresh')}
                                                    </Button>
                                                </Group>
                                            </Alert>
                                        )}
                                        {selected === 'default' && blockers.length > 0 && (
                                            <Alert
                                                color="yellow"
                                                title={t('xray-settings.blocked' as never)}
                                            >
                                                <Stack gap="sm">
                                                    <Text size="sm">
                                                        {t('xray-settings.blocked-help' as never)}
                                                    </Text>
                                                    <List size="sm">
                                                        {blockers.map((blocker, index) => (
                                                            <List.Item
                                                                key={`${blocker.code}:${blocker.id ?? index}`}
                                                            >
                                                                {t(
                                                                    `xray-settings.blockers.${blocker.code}` as never
                                                                )}
                                                                {blocker.name
                                                                    ? ` · ${blocker.name}`
                                                                    : ''}
                                                                {blocker.paths?.length
                                                                    ? ` · ${blocker.paths.join(', ')}`
                                                                    : ''}
                                                            </List.Item>
                                                        ))}
                                                    </List>
                                                </Stack>
                                            </Alert>
                                        )}
                                        {save.isError && (
                                            <Alert color="red">
                                                {t('xray-settings.save-error' as never)}
                                            </Alert>
                                        )}
                                        {save.isSuccess && (
                                            <Alert color="teal">
                                                {t('xray-settings.applied' as never)}
                                            </Alert>
                                        )}
                                        <Group justify="flex-end">
                                            <Button
                                                disabled={
                                                    !dirty ||
                                                    outdated ||
                                                    save.isPending ||
                                                    settings.isFetching ||
                                                    (selected === 'default' &&
                                                        (check.isPending ||
                                                            check.isFetching ||
                                                            check.isError ||
                                                            blockers.length > 0))
                                                }
                                                loading={save.isPending}
                                                onClick={() => draft && save.mutate(draft)}
                                            >
                                                {t('xray-settings.apply' as never)}
                                            </Button>
                                        </Group>
                                    </Stack>
                                </SectionCard.Section>
                            </SectionCard.Root>
                            <SectionCard.Root>
                                <SectionCard.Section>
                                    <Stack gap="md">
                                        <Title order={4}>
                                            {t('xray-settings.features-title' as never)}
                                        </Title>
                                        <Text size="sm" c="dimmed">
                                            {t('xray-settings.base-features' as never)}
                                        </Text>
                                        <SimpleGrid cols={{ base: 1, sm: 2 }}>
                                            {features.map((feature) => (
                                                <Group
                                                    key={feature}
                                                    justify="space-between"
                                                    wrap="wrap"
                                                >
                                                    <Text size="sm">
                                                        {t(
                                                            `xray-settings.features.${feature}` as never
                                                        )}
                                                    </Text>
                                                    <Badge
                                                        color={
                                                            selected === 'custom' ? 'teal' : 'gray'
                                                        }
                                                        variant="light"
                                                    >
                                                        {t(
                                                            `xray-settings.${selected === 'custom' ? 'available' : 'requires-custom'}` as never
                                                        )}
                                                    </Badge>
                                                </Group>
                                            ))}
                                        </SimpleGrid>
                                    </Stack>
                                </SectionCard.Section>
                            </SectionCard.Root>
                        </>
                    )}
                </Stack>
            </Container>
        </Page>
    )
}
