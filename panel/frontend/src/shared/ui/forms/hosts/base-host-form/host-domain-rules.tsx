import {
    ActionIcon,
    Button,
    Group,
    Pill,
    Stack,
    TagsInput,
    Tooltip,
    UnstyledButton
} from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
    TbBrandApple,
    TbBrandDiscord,
    TbBrandGoogle,
    TbBrandNetflix,
    TbBrandOpenai,
    TbBrandReddit,
    TbBrandSpotify,
    TbBrandTelegram,
    TbBrandTiktok,
    TbBrandTwitch,
    TbBrandWhatsapp,
    TbBrandYoutube,
    TbMessageCircle,
    TbSparkles,
    TbUsers,
    TbInfoCircle,
    TbWorld,
    TbCheck
} from 'react-icons/tb'

import { useUiText } from '@shared/i18n/interface-text'
import { normalizeDestinationRule } from '@shared/utils/destination-rule'

import {
    DOMAIN_PRESETS,
    editPresetDomains,
    inferPresetState,
    presetDomains,
    togglePreset
} from './domain-presets'

const icons = {
    telegram: TbBrandTelegram,
    chatgpt: TbBrandOpenai,
    social: TbUsers,
    youtube: TbBrandYoutube,
    discord: TbBrandDiscord,
    whatsapp: TbBrandWhatsapp,
    signal: TbMessageCircle,
    twitch: TbBrandTwitch,
    tiktok: TbBrandTiktok,
    spotify: TbBrandSpotify,
    netflix: TbBrandNetflix,
    gemini: TbSparkles,
    claude: TbSparkles,
    'google-workspace': TbBrandGoogle,
    icloud: TbBrandApple,
    reddit: TbBrandReddit
}

const MAX_DOMAINS = 200

export function HostDomainRules({
    value,
    onChange,
    mode,
    directFallback
}: {
    value: string[]
    onChange: (value: string[]) => void
    mode: string
    directFallback?: boolean
}) {
    const uiText = useUiText()
    const { t } = useTranslation()

    const [savedPresets, setPresets] = useState(() => inferPresetState(value))
    // A reset is derived from the new form values without a second effect-driven render.
    const presets =
        JSON.stringify(presetDomains(savedPresets)) === JSON.stringify(value)
            ? savedPresets
            : inferPresetState(value)
    let error: string | undefined
    for (const domain of value) {
        try {
            normalizeDestinationRule(domain)
        } catch {
            error = uiText('invalid-destination-c414988') + domain.slice(0, 80)
            break
        }
    }
    const hint = uiText('domains-include-subdomains-http-s-urls-ipv4-ipv6-cidr-and-inte-bd63ed5')
    return (
        <Stack gap={8}>
            <TagsInput
                label={uiText('domains-and-ips-813c598')}
                description={
                    mode === 'ALLOW_ONLY'
                        ? uiText(
                              directFallback
                                  ? 'host-selected-destinations-via-vpn'
                                  : 'allow-only-selected-destinations-8f26f18'
                          )
                        : uiText('block-selected-destinations-b979531')
                }
                placeholder={
                    value.length
                        ? uiText('add-destination-48b7df1')
                        : 'example.com, 149.154.160.0/20'
                }
                leftSection={<TbWorld size={16} />}
                rightSection={
                    <Tooltip
                        label={hint}
                        multiline
                        w={300}
                        withArrow
                        events={{ hover: true, focus: true, touch: true }}
                    >
                        <ActionIcon
                            variant="subtle"
                            color="gray"
                            size="sm"
                            aria-label={uiText('address-and-ping-help-2b2063f')}
                        >
                            <TbInfoCircle size={17} />
                        </ActionIcon>
                    </Tooltip>
                }
                styles={{ input: { maxHeight: 160, overflowY: 'auto' } }}
                maxTags={MAX_DOMAINS}
                splitChars={[',', ';', '\n']}
                value={value}
                error={error}
                renderPill={({ value: address, onRemove, disabled }) => {
                    const removeLabel = t('node-control-addresses.remove', { address })
                    return (
                        <Pill
                            disabled={disabled}
                            onRemove={onRemove}
                            removeButtonProps={{ 'aria-label': removeLabel, tabIndex: -1 }}
                            withRemoveButton={!disabled}
                        >
                            <UnstyledButton
                                aria-label={removeLabel}
                                disabled={disabled}
                                onClick={(event) => {
                                    event.stopPropagation()
                                    onRemove?.()
                                }}
                                onMouseDown={(event) => event.preventDefault()}
                                style={{ font: 'inherit', color: 'inherit' }}
                                type="button"
                            >
                                <bdi>{address}</bdi>
                            </UnstyledButton>
                        </Pill>
                    )
                }}
                onChange={(domains) => {
                    const next = editPresetDomains(presets, domains)
                    setPresets(next)
                    onChange(presetDomains(next))
                }}
            />
            <Group gap={6} role="group" aria-label={uiText('destination-presets-27cd6c9')}>
                {DOMAIN_PRESETS.map((preset) => {
                    const selected = presets.selected.includes(preset.id)
                    const Icon = selected ? TbCheck : icons[preset.id]
                    const next = togglePreset(presets, preset.id)
                    const nextDomains = presetDomains(next)
                    const full = !selected && nextDomains.length > MAX_DOMAINS
                    return (
                        <Tooltip
                            key={preset.id}
                            label={preset.domains.join(', ')}
                            multiline
                            w={300}
                            withArrow
                            openDelay={500}
                        >
                            <Button
                                size="xs"
                                variant={selected ? 'light' : 'default'}
                                aria-pressed={selected}
                                disabled={full}
                                leftSection={<Icon size={14} />}
                                onClick={() => {
                                    if (full) return
                                    setPresets(next)
                                    onChange(nextDomains)
                                }}
                            >
                                {preset.label}
                            </Button>
                        </Tooltip>
                    )
                })}
            </Group>
        </Stack>
    )
}
