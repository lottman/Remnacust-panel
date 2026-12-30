import {
    CopyButton,
    Group,
    ScrollArea,
    Stack,
    Text,
    Textarea,
    TextareaProps,
    TextInput,
    TextInputProps,
    UnstyledButton
} from '@mantine/core'
import { modals } from '@mantine/modals'
import cx from 'clsx'
import { forwardRef, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbCheck, TbFlag, TbSearch } from 'react-icons/tb'

import { FieldActionButton } from '@shared/ui/field-action-button/field-action-button'
import { TemplateInfoPopoverShared } from '@shared/ui/popovers/template-info-popover/template-info-popover.shared'

import { COUNTRY_FLAG_CODES } from './country-flag-codes'
import { countrySearchIndex, normalizeCountrySearch } from './country-search'
import classes from './flag-picker.module.css'

export function CountryFlagPicker() {
    const { t, i18n } = useTranslation()
    const [search, setSearch] = useState('')
    const searchIndex = useMemo(
        () => countrySearchIndex((language) => i18n.getFixedT(language)('flag-picker.sark')),
        [i18n, t]
    )
    const countries = useMemo(() => {
        let names: Intl.DisplayNames
        try {
            names = new Intl.DisplayNames([i18n.language, 'en'], { type: 'region' })
        } catch {
            names = new Intl.DisplayNames(['en'], { type: 'region' })
        }
        return COUNTRY_FLAG_CODES.map((code) => ({
            value: code,
            flag: String.fromCodePoint(
                ...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)
            ),
            name: code === 'CQ' ? t('flag-picker.sark') : (names.of(code) ?? code)
        })).sort((a, b) => a.name.localeCompare(b.name, i18n.language))
    }, [i18n.language, t])
    const query = normalizeCountrySearch(search)
    const filtered = countries.filter(
        (entry) =>
            normalizeCountrySearch(entry.name).includes(query) ||
            searchIndex.get(entry.value)?.includes(query)
    )
    if (query.length === 2) {
        const exact = filtered.findIndex((entry) => entry.value.toLowerCase() === query)
        if (exact > 0) filtered.unshift(...filtered.splice(exact, 1))
    }
    return (
        <Stack gap="sm">
            <TextInput
                autoFocus
                label={t('flag-picker.search')}
                leftSection={<TbSearch size={18} />}
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
            />
            <Text size="xs" c="dimmed">
                {t('flag-picker.hint')}
            </Text>
            <ScrollArea.Autosize mah="min(440px, 55dvh)" offsetScrollbars>
                <div className={classes.list}>
                    {filtered.map((entry) => {
                        return (
                            <CopyButton key={entry.value} value={entry.flag}>
                                {({ copied, copy }) => (
                                    <UnstyledButton
                                        className={classes.country}
                                        onClick={copy}
                                        aria-label={`${t('common.action.copy')}: ${entry.name} (${entry.value})`}
                                    >
                                        <span className={classes.flag} aria-hidden="true">
                                            {entry.flag}
                                        </span>
                                        <span className={classes.name}>{entry.name}</span>
                                        <Text c="dimmed" size="xs">
                                            {entry.value}
                                        </Text>
                                        {copied && (
                                            <TbCheck
                                                size={18}
                                                color="var(--mantine-color-teal-6)"
                                                aria-label={t('common.message.copied')}
                                            />
                                        )}
                                    </UnstyledButton>
                                )}
                            </CopyButton>
                        )
                    })}
                </div>
                {filtered.length === 0 && (
                    <Text c="dimmed" ta="center" py="lg">
                        {t('flag-picker.empty')}
                    </Text>
                )}
            </ScrollArea.Autosize>
        </Stack>
    )
}

export function FlagPickerButton({ disabled }: { disabled?: boolean }) {
    const { t } = useTranslation()
    return (
        <FieldActionButton
            label={t('flag-picker.open')}
            disabled={disabled}
            onClick={() =>
                modals.open({
                    title: t('flag-picker.title'),
                    centered: true,
                    size: 500,
                    children: <CountryFlagPicker />
                })
            }
        >
            <TbFlag size={16} aria-hidden />
        </FieldActionButton>
    )
}

function sections(props: TextInputProps | TextareaProps) {
    const disabled = props.disabled || props.readOnly
    const extraWidth =
        typeof props.rightSectionWidth === 'number' ? Math.max(40, props.rightSectionWidth) : 40
    return {
        rightSection: (
            <Group gap={0} wrap="nowrap">
                {props.rightSection ?? (
                    <TemplateInfoPopoverShared compact copyOnly disabled={disabled} />
                )}
                <FlagPickerButton disabled={disabled} />
            </Group>
        ),
        rightSectionWidth: 40 + extraWidth,
        rightSectionPointerEvents: 'auto' as const
    }
}

export const FlagTextInput = forwardRef<HTMLInputElement, TextInputProps>((props, ref) => (
    <TextInput {...props} {...sections(props)} ref={ref} />
))
FlagTextInput.displayName = 'FlagTextInput'
export const FlagTextarea = forwardRef<HTMLTextAreaElement, TextareaProps>((props, ref) => (
    <Textarea
        {...props}
        {...sections(props)}
        className={cx(classes.textarea, props.className)}
        ref={ref}
    />
))
FlagTextarea.displayName = 'FlagTextarea'
