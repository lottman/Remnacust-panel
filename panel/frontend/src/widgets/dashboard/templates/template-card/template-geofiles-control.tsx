import type { GetSubscriptionTemplatesCommand } from '@remnawave/backend-contract'

import { Alert, Button, Menu, Stack, ThemeIcon, Tooltip } from '@mantine/core'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { subscriptionSettingsQueryKeys } from '@shared/api/hooks/subscription-settings/subscription-settings.query.hooks'
import { cacheCreatedTemplate } from '@shared/api/hooks/subscription-template/subscription-template-cache'
import { useUpdateSubscriptionTemplate } from '@shared/api/hooks/subscription-template/subscription-template.mutation.hooks'
import { subscriptionTemplateQueryKeys } from '@shared/api/hooks/subscription-template/subscription-template.query.hooks'
import { GeofileIcon } from '@shared/ui/geofile-icon/geofile-icon'

type Template = GetSubscriptionTemplatesCommand.Response['response']['templates'][number]

export function TemplateGeofilesStatus({
    enabled,
    requiresJson = false
}: {
    enabled: boolean
    requiresJson?: boolean
}) {
    const { t } = useTranslation()
    const label = t(
        requiresJson
            ? 'geofiles.requires-json'
            : enabled
              ? 'geofiles.template-on'
              : 'geofiles.template-off'
    )
    return (
        <Tooltip label={label} withArrow>
            <ThemeIcon
                aria-label={label}
                role="img"
                tabIndex={0}
                variant={enabled ? 'light' : 'transparent'}
                size={30}
                c={enabled ? 'var(--panel-accent)' : 'dimmed'}
            >
                <GeofileIcon disabled={!enabled} />
            </ThemeIcon>
        </Tooltip>
    )
}

function useTemplateGeofilesUpdate(uuid: string) {
    const client = useQueryClient()
    return useUpdateSubscriptionTemplate({
        mutationFns: {
            onSuccess: async (data) => {
                await cacheCreatedTemplate(
                    client,
                    subscriptionTemplateQueryKeys.getSubscriptionTemplates.queryKey,
                    data
                )
                client.setQueryData(
                    subscriptionTemplateQueryKeys.getSubscriptionTemplate({ uuid: data.uuid })
                        .queryKey,
                    data
                )
                await client.invalidateQueries({
                    queryKey: subscriptionSettingsQueryKeys.getSubscriptionSettings.queryKey
                })
            },
            onError: async () => {
                await Promise.all([
                    client.invalidateQueries({
                        queryKey: subscriptionSettingsQueryKeys.getSubscriptionSettings.queryKey
                    }),
                    client.invalidateQueries({
                        queryKey: subscriptionTemplateQueryKeys.getSubscriptionTemplates.queryKey
                    }),
                    client.invalidateQueries({
                        queryKey: subscriptionTemplateQueryKeys.getSubscriptionTemplate({
                            uuid
                        }).queryKey
                    })
                ])
            }
        }
    })
}

export function TemplateGeofilesActivation({
    template,
    allowEnable
}: {
    template: Pick<Template, 'uuid' | 'geofilesEnabled'>
    allowEnable: boolean
}) {
    const { t } = useTranslation()
    const update = useTemplateGeofilesUpdate(template.uuid)
    const enabled = template.geofilesEnabled === true
    if (!allowEnable && !enabled) return <Alert color="yellow">{t('geofiles.requires-json')}</Alert>

    return (
        <Stack align="start">
            {!allowEnable ? (
                <Alert color="yellow">{t('geofiles.requires-json')}</Alert>
            ) : !enabled ? (
                <Alert color="blue">{t('geofiles.template-off')}</Alert>
            ) : null}
            <Button
                variant={enabled ? 'light' : 'filled'}
                loading={update.isPending}
                onClick={() => {
                    if (!update.isPending)
                        update.mutate({ variables: { uuid: template.uuid, geofilesEnabled: !enabled } })
                }}
                leftSection={<GeofileIcon />}
            >
                {t(enabled ? 'geofiles.template-disable' : 'geofiles.template-enable')}
            </Button>
        </Stack>
    )
}

export function TemplateGeofilesMenuItem({
    template,
    allowEnable,
    inactive = false
}: {
    template: Template
    allowEnable: boolean
    inactive?: boolean
}) {
    const { t } = useTranslation()
    const enabled = template.geofilesEnabled === true
    const update = useTemplateGeofilesUpdate(template.uuid)
    const disabled = inactive || update.isPending || (!enabled && !allowEnable)
    return (
        <Tooltip label={t('geofiles.requires-json')} disabled={enabled || allowEnable} withArrow>
            <Menu.Item
                disabled={disabled}
                leftSection={<GeofileIcon disabled={!enabled} />}
                onClick={(event) => {
                    event.stopPropagation()
                    if (disabled) return
                    update.mutate({ variables: { uuid: template.uuid, geofilesEnabled: !enabled } })
                }}
            >
                {t(enabled ? 'geofiles.template-disable' : 'geofiles.template-enable')}
            </Menu.Item>
        </Tooltip>
    )
}
