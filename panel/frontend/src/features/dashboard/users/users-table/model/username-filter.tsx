import { MRT_Column } from '@kastov/mantine-react-table-open'
import { ActionIcon, CloseButton, Group, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { GetUsersCommand } from '@remnawave/backend-contract'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbSearch } from 'react-icons/tb'

import { showModal } from '@shared/_modals/show-modal'
import { useResolveUser } from '@shared/api/hooks'

type User = GetUsersCommand.Response['response']['users'][number]

const looksLikeSubscriptionUrl = (value: string) => /[/:?#]/.test(value)

export function UsernameFilter({ column }: { column: MRT_Column<User> }) {
    const { t } = useTranslation()
    const filterValue = String(column.getFilterValue() ?? '')
    const [input, setInput] = useState(filterValue)
    const [previousFilter, setPreviousFilter] = useState(filterValue)
    const [debouncedInput] = useDebouncedValue(input, 400)
    const { mutate, isPending, error, reset } = useResolveUser({
        mutationFns: { gcTime: 0 }
    })
    const term = input.trim()
    const isSubscriptionUrl = looksLikeSubscriptionUrl(term)

    if (filterValue !== previousFilter) {
        setPreviousFilter(filterValue)
        if (filterValue !== debouncedInput.trim()) setInput(filterValue)
    }

    useEffect(() => {
        if (input === debouncedInput && !isSubscriptionUrl && term !== filterValue) {
            column.setFilterValue(term || undefined)
        }
    }, [column, debouncedInput, filterValue, input, isSubscriptionUrl, term])

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                if (!term || isPending) return
                const variables = isSubscriptionUrl ? { subscriptionUrl: term } : { username: term }
                mutate(
                    { variables },
                    {
                        onSuccess: ({ id }) => {
                            if (isSubscriptionUrl) setInput(filterValue)
                            reset()
                            showModal('users_viewUserModal', { userId: id })
                        }
                    }
                )
            }}
        >
            <TextInput
                aria-label={t('user-search.label')}
                autoCapitalize="none"
                autoComplete="off"
                error={error?.message}
                maxLength={4096}
                onChange={(event) => {
                    setInput(event.currentTarget.value)
                    if (error) reset()
                }}
                placeholder={t('user-search.label')}
                readOnly={isPending}
                rightSection={
                    <Group gap={0} wrap="nowrap">
                        {input && !isPending && (
                            <CloseButton
                                aria-label={t('common.action.clear')}
                                onClick={() => {
                                    setInput('')
                                    reset()
                                }}
                                size="sm"
                                type="button"
                            />
                        )}
                        <ActionIcon
                            aria-label={t('user-search.submit')}
                            disabled={!term}
                            loading={isPending}
                            size="sm"
                            type="submit"
                            variant="subtle"
                        >
                            <TbSearch size={16} />
                        </ActionIcon>
                    </Group>
                }
                rightSectionWidth={input && !isPending ? 50 : 27}
                size="xs"
                spellCheck={false}
                value={input}
            />
        </form>
    )
}
