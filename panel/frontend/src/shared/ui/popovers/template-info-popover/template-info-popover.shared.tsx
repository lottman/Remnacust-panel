import { Box, SimpleGrid, Stack, Text, TextInput, Tooltip } from '@mantine/core'
import { modals } from '@mantine/modals'
import { TEMPLATE_KEYS, TemplateKeys } from '@remnawave/backend-contract'
import { TSubscriptionPageTemplateKey } from '@remnawave/subscription-page-types'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbInfoCircle, TbInfoSquare } from 'react-icons/tb'

import { useIsMobile } from '@shared/hooks'
import { CopyableCodeBlock } from '@shared/ui/copyable-code-block'
import { FieldActionButton } from '@shared/ui/field-action-button/field-action-button'
import { BaseOverlayHeader } from '@shared/ui/overlays/base-overlay-header'

interface IProps {
    compact?: boolean
    copyOnly?: boolean
    disabled?: boolean
    templateKeys?:
        | readonly (TemplateKeys | 'HOST_SPEED')[]
        | readonly TSubscriptionPageTemplateKey[]
}

function TemplateVariableList({
    templateKeys,
    copyOnly,
    grouped
}: {
    templateKeys: NonNullable<IProps['templateKeys']>
    copyOnly: boolean
    grouped: boolean
}) {
    const { t } = useTranslation()
    const [search, setSearch] = useState('')
    const query = search.trim().replace(/[{}]/g, '').trim().toLowerCase()
    const matches = templateKeys.filter(
        (key) =>
            key.toLowerCase().includes(query) ||
            t(`template-info-popover.shared.descriptions.${key}`).toLowerCase().includes(query)
    )
    const host = matches.filter((key) => key.startsWith('TRAFFICLOCATION') && !key.endsWith('TEG'))
    const tag = matches.filter((key) => key.startsWith('TRAFFICLOCATION') && key.endsWith('TEG'))
    const remaining = matches.filter((key) => !key.startsWith('TRAFFICLOCATION'))
    const traffic = remaining.filter(
        (key) =>
            key.startsWith('TRAFFIC_') ||
            key.startsWith('TOTAL_TRAFFIC') ||
            key === 'LIFETIME_USED_BYTES'
    )
    const groups = grouped
        ? [
              { title: t('template-info-popover.shared.host-traffic'), keys: host },
              { title: t('template-info-popover.shared.tag-traffic'), keys: tag },
              { title: t('template-info-popover.shared.subscription-traffic'), keys: traffic },
              {
                  title: t('template-info-popover.shared.other-variables'),
                  keys: remaining.filter((key) => !traffic.includes(key))
              }
          ]
        : [{ title: '', keys: matches }]

    return (
        <Stack>
            {!copyOnly && (
                <Text size="sm">
                    {t('template-info-popover.shared.you-can-use-template-variables-in-this-field')}
                </Text>
            )}
            {grouped && (
                <TextInput
                    label={t('template-info-popover.shared.search-variables')}
                    onChange={(event) => setSearch(event.currentTarget.value)}
                    value={search}
                />
            )}
            {grouped && matches.length === 0 && (
                <Text c="dimmed" size="sm">
                    {t('template-info-popover.shared.no-matching-variables')}
                </Text>
            )}
            {groups
                .filter(({ keys }) => keys.length > 0)
                .map(({ title, keys }) => (
                    <Stack gap="xs" key={title}>
                        {title && (
                            <Text fw={600} size="sm">
                                {title}
                            </Text>
                        )}
                        <SimpleGrid cols={{ base: 1, xs: 2 }} spacing="xs">
                            {keys.map((key) => (
                                <Tooltip
                                    events={{ hover: true, focus: true, touch: true }}
                                    key={key}
                                    label={t(`template-info-popover.shared.descriptions.${key}`)}
                                    maw="calc(100vw - 32px)"
                                    openDelay={200}
                                    w={320}
                                    multiline
                                    withArrow
                                >
                                    <Box>
                                        <CopyableCodeBlock size="small" value={`{{${key}}}`} />
                                    </Box>
                                </Tooltip>
                            ))}
                        </SimpleGrid>
                    </Stack>
                ))}
        </Stack>
    )
}

export const TemplateInfoPopoverShared = (props: IProps) => {
    const { templateKeys, compact = false, copyOnly = false, disabled } = props
    const isMobile = useIsMobile()
    const { t } = useTranslation()

    const handleClick = () => {
        modals.open({
            children: (
                <TemplateVariableList
                    copyOnly={copyOnly}
                    grouped={!templateKeys}
                    templateKeys={templateKeys ?? TEMPLATE_KEYS}
                />
            ),
            size: 'auto',
            fullScreen: isMobile,
            title: (
                <BaseOverlayHeader
                    IconComponent={TbInfoSquare}
                    iconVariant="soft"
                    title={t('template-info-popover.shared.template-variables')}
                />
            )
        })
    }

    return (
        <FieldActionButton
            compact={compact}
            disabled={disabled}
            label={t('template-info-popover.shared.template-variables')}
            onClick={handleClick}
        >
            <TbInfoCircle size={16} aria-hidden />
        </FieldActionButton>
    )
}
