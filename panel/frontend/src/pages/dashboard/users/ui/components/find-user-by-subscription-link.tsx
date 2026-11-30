import { Button, Group, Modal, Stack, TextInput } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TbLink } from 'react-icons/tb'

import { showModal } from '@shared/_modals/show-modal'
import { useResolveUser } from '@shared/api/hooks'

function SearchForm({ onFound }: { onFound: (id: number) => void }) {
    const { t } = useTranslation()
    const [link, setLink] = useState('')
    const { mutate, isPending, error, reset } = useResolveUser({
        mutationFns: { gcTime: 0 }
    })

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault()
                const subscriptionUrl = link.trim()
                if (!subscriptionUrl || isPending) return
                mutate(
                    { variables: { subscriptionUrl } },
                    {
                        onSuccess: ({ id }) => onFound(id)
                    }
                )
            }}
        >
            <Stack gap="md">
                <TextInput
                    autoComplete="off"
                    data-autofocus
                    error={error?.message}
                    inputMode="url"
                    label={t('user-link-search.label')}
                    maxLength={4096}
                    onChange={(event) => {
                        setLink(event.currentTarget.value)
                        if (error) reset()
                    }}
                    placeholder="https://…"
                    readOnly={isPending}
                    spellCheck={false}
                    value={link}
                />
                <Group justify="flex-end">
                    <Button disabled={!link.trim()} loading={isPending} type="submit">
                        {t('user-link-search.submit')}
                    </Button>
                </Group>
            </Stack>
        </form>
    )
}

export function FindUserBySubscriptionLink() {
    const { t } = useTranslation()
    const [opened, { open, close }] = useDisclosure(false)
    const title = t('user-link-search.title')
    return (
        <>
            <Button leftSection={<TbLink size={18} />} onClick={open} variant="soft">
                {title}
            </Button>
            <Modal centered opened={opened} onClose={close} title={title}>
                {opened && (
                    <SearchForm
                        onFound={(userId) => {
                            close()
                            showModal('users_viewUserModal', { userId })
                        }}
                    />
                )}
            </Modal>
        </>
    )
}
