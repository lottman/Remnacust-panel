import { ActionIcon, TextInput } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbSearch } from 'react-icons/tb'

import { showModal } from '@shared/_modals/show-modal'
import { useResolveUser } from '@shared/api/hooks'

export function FindUser() {
    const { t } = useTranslation()
    const [input, setInput] = useState('')
    const { mutate, isPending, error, reset } = useResolveUser({
        mutationFns: { gcTime: 0 }
    })

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                const term = input.trim()
                if (!term || isPending) return
                const variables = /^[a-z][a-z\d+.-]*:\/\//i.test(term)
                    ? { subscriptionUrl: term }
                    : { username: term }
                mutate(
                    { variables },
                    {
                        onSuccess: ({ id }) => {
                            setInput('')
                            reset()
                            showModal('users_viewUserModal', { userId: id })
                        }
                    }
                )
            }}
            style={{ width: 'min(100%, 22rem)' }}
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
                    <ActionIcon
                        aria-label={t('user-search.submit')}
                        disabled={!input.trim()}
                        loading={isPending}
                        type="submit"
                        variant="subtle"
                    >
                        <TbSearch size={17} />
                    </ActionIcon>
                }
                spellCheck={false}
                value={input}
            />
        </form>
    )
}
