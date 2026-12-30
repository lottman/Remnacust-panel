import { Button, Group, Modal, Text } from '@mantine/core'
import { useImperativeHandle, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useBlocker } from 'react-router'

type Leave = () => void
export type RemarksGuardRef = RefObject<((leave: Leave) => void) | null>

export function useRemarksLeaveGuard() {
    const guard = useRef<RemarksGuardRef['current']>(null)
    const requestLeave = (leave: Leave) => {
        if (guard.current) guard.current(leave)
        else leave()
    }
    return { guard, requestLeave }
}

export function RemarksLeaveGuard({ guard, reset }: { guard?: RemarksGuardRef; reset: Leave }) {
    const { t } = useTranslation()
    const blocker = useBlocker(true)
    const [pending, setPending] = useState<Leave | null>(null)
    useImperativeHandle(guard, () => (leave: Leave) => setPending(() => leave), [])
    const cancel = () => {
        if (blocker.state === 'blocked') blocker.reset()
        setPending(null)
    }
    const confirm = () => {
        if (blocker.state === 'blocked') {
            blocker.proceed()
        } else if (pending) {
            reset()
            pending()
        }
        setPending(null)
    }
    return (
        <Modal
            centered
            opened={blocker.state === 'blocked' || !!pending}
            onClose={cancel}
            title={t('config-editor.widget.unsaved-changes')}
        >
            <Text size="sm">
                {t(
                    'config-editor.widget.your-changes-will-be-lost-if-you-leave-this-page-without-saving'
                )}
            </Text>
            <Group mt="lg" justify="flex-end">
                <Button type="button" variant="default" data-autofocus onClick={cancel}>
                    {t('config-editor.widget.stay')}
                </Button>
                <Button type="button" color="red" variant="soft" onClick={confirm}>
                    {t('config-editor.widget.leave')}
                </Button>
            </Group>
        </Modal>
    )
}
