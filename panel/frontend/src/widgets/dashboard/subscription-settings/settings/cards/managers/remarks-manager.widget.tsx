import { useAutoAnimate } from '@formkit/auto-animate/react'
import {
    ActionIcon,
    Button,
    Card,
    DefaultMantineColor,
    Divider,
    Group,
    Menu,
    Paper,
    Select,
    Stack,
    Text,
    TextInput,
    ThemeIcon
} from '@mantine/core'
import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PiPlus, PiTrash, PiArrowUp, PiArrowDown, PiLink, PiGlobe } from 'react-icons/pi'

import { useGetHosts } from '@shared/api/hooks'
import { useUiText } from '@shared/i18n/interface-text'
import { usePanelReducedMotion } from '@shared/ui/appearance/appearance'
import { FlagTextarea, FlagTextInput } from '@shared/ui/flag-picker/flag-picker'
import { readHostRow, writeHostRow } from '@shared/ui/forms/custom-remarks/host-row'
import { TemplateInfoPopoverShared } from '@shared/ui/popovers/template-info-popover/template-info-popover.shared'

import classes from './remarks-manager.module.css'

const EMPTY_REMARKS = ['']

export const RemarksManager = ({
    initialRemarks = EMPTY_REMARKS,
    title,
    onChange,
    icon,
    iconColor,
    mode = 'legacy',
    textOnly = false
}: {
    icon: React.ReactNode
    iconColor: DefaultMantineColor
    initialRemarks?: string[]
    onChange: (remarks: string[]) => void
    title: string
    mode?: 'legacy' | 'activeExpiry' | 'geofile'
    textOnly?: boolean
}) => {
    const uiText = useUiText()

    const [localRemarks, setLocalRemarks] = useState<string[]>(initialRemarks)
    const { t } = useTranslation()

    const hosts = useGetHosts()
    const hostOptions = useMemo(
        () =>
            (hosts.data ?? [])
                .filter((host) => !host.isHidden && !host.isDisabled)
                .map((host) => ({ value: host.uuid, label: host.remark })),
        [hosts.data]
    )
    const reducedMotion = usePanelReducedMotion()
    const [parent, enableAnimation] = useAutoAnimate((el, action) => {
        let keyframes: Keyframe[] | undefined
        if (action === 'add') {
            keyframes = [
                { transform: 'scale(.98)', opacity: 0 },
                { transform: 'scale(1)', opacity: 1 }
            ]
        }
        if (action === 'remove') {
            keyframes = [
                { transform: 'scale(1)', opacity: 1 },
                { transform: 'scale(.98)', opacity: 0 }
            ]
        }
        if (action === 'remain') {
            keyframes = [{ opacity: 0.98 }, { opacity: 1 }]
        }

        return new KeyframeEffect(el, keyframes as Keyframe[], {
            duration: 160,
            easing: 'ease-in-out'
        })
    })

    useEffect(() => enableAnimation(!reducedMotion), [enableAnimation, reducedMotion])

    const [previousRemarks, setPreviousRemarks] = useState(initialRemarks)
    if (previousRemarks !== initialRemarks) {
        setPreviousRemarks(initialRemarks)
        setLocalRemarks(initialRemarks)
    }

    const commit = (next: string[]) => {
        setLocalRemarks(next)
        onChange(next)
    }
    const addLocalRemark = (value = '') => commit([...localRemarks, value])
    const removeLocalRemark = (index: number) => {
        const next = localRemarks.filter((_, i) => i !== index)
        commit(next.length ? next : [''])
    }
    const updateLocalRemark = (index: number, value: string) =>
        commit(localRemarks.map((item, i) => (i === index ? value : item)))
    const move = (index: number, delta: number) => {
        const next = [...localRemarks]
        ;[next[index], next[index + delta]] = [next[index + delta], next[index]]
        commit(next)
    }
    const linkValue = (
        remark: string
    ): { type: 'link'; text: string; buttonText: string; url: string } | null => {
        try {
            const value = JSON.parse(remark)
            return value?.type === 'link' ? value : null
        } catch {
            return null
        }
    }

    return (
        <Card withBorder radius="md" p="md" className={classes.manager}>
            <Stack gap="md">
                <Group align="center" gap="xs" justify="space-between">
                    <Group align="center" gap="xs" wrap="nowrap">
                        <ThemeIcon color={iconColor} size="lg" variant="light">
                            {icon}
                        </ThemeIcon>
                        <Text fw={600} size="md">
                            {title}
                        </Text>
                    </Group>

                    <Menu position="bottom-end" withinPortal>
                        <Menu.Target>
                            <Button
                                disabled={mode !== 'legacy' && localRemarks.length >= 24}
                                leftSection={<PiPlus size="16px" />}
                                size="sm"
                                variant="light"
                            >
                                {t('common.action.add')}
                            </Button>
                        </Menu.Target>
                        <Menu.Dropdown>
                            <Menu.Item onClick={() => addLocalRemark()}>
                                {uiText('text-71988c4')}
                            </Menu.Item>
                            {mode !== 'geofile' && (
                                <Menu.Item
                                    leftSection={<PiLink />}
                                    onClick={() =>
                                        addLocalRemark(
                                            JSON.stringify({
                                                type: 'link',
                                                text: '',
                                                buttonText: uiText('learn-more-1445799'),
                                                url: ''
                                            })
                                        )
                                    }
                                >
                                    {uiText('link-with-button-e7deb61')}
                                </Menu.Item>
                            )}
                            <Menu.Item
                                leftSection={<PiGlobe />}
                                disabled={localRemarks.some(
                                    (line) =>
                                        line.trim() ===
                                        (mode === 'activeExpiry' ? '{HOSTS}' : '{{FREE_HOST}}')
                                )}
                                onClick={() =>
                                    addLocalRemark(
                                        mode === 'activeExpiry' ? '{HOSTS}' : '{{FREE_HOST}}'
                                    )
                                }
                            >
                                {uiText('available-hosts-66c64ba')}
                            </Menu.Item>
                        </Menu.Dropdown>
                    </Menu>
                </Group>

                {mode === 'geofile' && (
                    <Text c="dimmed" size="sm">
                        {uiText('geofile-notice-description')}
                    </Text>
                )}
                <Divider />

                <Stack gap="xs" ref={parent}>
                    {localRemarks.map((remark, index) => {
                        const link = linkValue(remark)
                        const row = readHostRow(remark)
                        const missing =
                            row.hostUuid &&
                            !hostOptions.some((option) => option.value === row.hostUuid)
                        const marker =
                            remark.trim() ===
                            (mode === 'activeExpiry' ? '{HOSTS}' : '{{FREE_HOST}}')
                        const changeText = (text: string) =>
                            updateLocalRemark(index, writeHostRow(text, row.hostUuid))
                        return (
                            <Group
                                align="center"
                                gap="sm"
                                key={index}
                                className={classes.activeRow}
                            >
                                {marker ? (
                                    <Paper p="sm" withBorder style={{ flex: 1, minWidth: 0 }}>
                                        <Group gap="xs">
                                            <PiGlobe />
                                            <Text fw={600} size="sm">
                                                {mode === 'activeExpiry'
                                                    ? uiText('remarks-host-block')
                                                    : uiText('available-hosts-66c64ba')}
                                            </Text>
                                        </Group>
                                        <Text c="dimmed" size="xs">
                                            {uiText('remarks-host-block-help')}
                                        </Text>
                                    </Paper>
                                ) : link ? (
                                    <Stack gap="xs" style={{ flex: 1 }}>
                                        <TextInput
                                            label={uiText('text-71988c4')}
                                            maxLength={500}
                                            value={link.text}
                                            onChange={(e) =>
                                                updateLocalRemark(
                                                    index,
                                                    JSON.stringify({
                                                        ...link,
                                                        text: e.currentTarget.value
                                                    })
                                                )
                                            }
                                        />
                                        <FlagTextInput
                                            required
                                            label={uiText('button-text-ec208ea')}
                                            maxLength={60}
                                            value={link.buttonText}
                                            onChange={(e) =>
                                                updateLocalRemark(
                                                    index,
                                                    JSON.stringify({
                                                        ...link,
                                                        buttonText: e.currentTarget.value
                                                    })
                                                )
                                            }
                                        />
                                        <TextInput
                                            required
                                            type="url"
                                            label={uiText('https-url-c3cf95f')}
                                            placeholder="https://"
                                            maxLength={2048}
                                            value={link.url}
                                            onChange={(e) =>
                                                updateLocalRemark(
                                                    index,
                                                    JSON.stringify({
                                                        ...link,
                                                        url: e.currentTarget.value
                                                    })
                                                )
                                            }
                                        />
                                    </Stack>
                                ) : (
                                    <div className={classes.fields}>
                                        {mode === 'activeExpiry' ? (
                                            <FlagTextarea
                                                autosize
                                                minRows={2}
                                                maxRows={8}
                                                maxLength={500}
                                                aria-label={uiText('remarks-line-number', {
                                                    number: index + 1
                                                })}
                                                rightSection={<TemplateInfoPopoverShared compact />}
                                                onChange={(event) =>
                                                    changeText(event.currentTarget.value)
                                                }
                                                placeholder={t(
                                                    'remarks-manager.widget.enter-remark'
                                                )}
                                                value={row.text}
                                            />
                                        ) : (
                                            <FlagTextInput
                                                aria-label={uiText('remarks-line-number', {
                                                    number: index + 1
                                                })}
                                                rightSection={<TemplateInfoPopoverShared compact />}
                                                onChange={(e) => changeText(e.target.value)}
                                                placeholder={
                                                    mode === 'geofile'
                                                        ? uiText('geofile-notice-example')
                                                        : t('remarks-manager.widget.enter-remark')
                                                }
                                                value={row.text}
                                                maxLength={
                                                    mode === 'geofile' || row.hostUuid
                                                        ? 500
                                                        : undefined
                                                }
                                            />
                                        )}
                                        <Select
                                            searchable
                                            clearable
                                            limit={60}
                                            aria-label={uiText('remarks-host-select', {
                                                number: index + 1
                                            })}
                                            placeholder={uiText('remarks-host-placeholder')}
                                            data={
                                                missing
                                                    ? [
                                                          {
                                                              value: row.hostUuid!,
                                                              label: uiText('remarks-host-missing')
                                                          },
                                                          ...hostOptions
                                                      ]
                                                    : hostOptions
                                            }
                                            value={row.hostUuid}
                                            onChange={(id) =>
                                                updateLocalRemark(index, writeHostRow(row.text, id))
                                            }
                                            nothingFoundMessage={uiText('remarks-host-empty')}
                                            inputWrapperOrder={[
                                                'label',
                                                'input',
                                                'description',
                                                'error'
                                            ]}
                                            description={
                                                row.hostUuid && textOnly
                                                    ? uiText('remarks-host-denied')
                                                    : undefined
                                            }
                                            error={
                                                hosts.isError
                                                    ? uiText('remarks-host-error')
                                                    : undefined
                                            }
                                        />
                                    </div>
                                )}
                                <Stack gap={2}>
                                    <ActionIcon
                                        variant="subtle"
                                        aria-label={uiText('move-up-c66feb5')}
                                        disabled={index === 0}
                                        onClick={() => move(index, -1)}
                                    >
                                        <PiArrowUp />
                                    </ActionIcon>
                                    <ActionIcon
                                        variant="subtle"
                                        aria-label={uiText('move-down-40bb50d')}
                                        disabled={index === localRemarks.length - 1}
                                        onClick={() => move(index, 1)}
                                    >
                                        <PiArrowDown />
                                    </ActionIcon>
                                </Stack>
                                <ActionIcon
                                    aria-label={uiText('remarks-remove-line', {
                                        number: index + 1
                                    })}
                                    color="red"
                                    disabled={mode !== 'geofile' && localRemarks.length === 1}
                                    onClick={() => removeLocalRemark(index)}
                                    size="lg"
                                    variant="light"
                                >
                                    <PiTrash size="16px" />
                                </ActionIcon>
                            </Group>
                        )
                    })}
                </Stack>
            </Stack>
        </Card>
    )
}
