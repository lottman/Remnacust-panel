import { Alert, Button, DataList, Group, Select, Stack, Text } from '@mantine/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { instance } from '@shared/api/axios'
import { CopyableDataListItem } from '@shared/ui/copyable-field/copyable-data-list-item'

type Host = {
    uuid: string
    remark: string
    address: string
    port: number
    enabled: boolean | null
    available: boolean
    pending: boolean
}

export function CascadeKey({ userId }: { userId: number }) {
    const { t } = useTranslation()
    const [hosts, setHosts] = useState<Host[]>()
    const [selected, setSelected] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [credential, setCredential] = useState<string>()
    const [notice, setNotice] = useState<'paused' | 'error'>()
    const host = hosts?.find((h) => h.uuid === selected)
    const endpoint = `/api/subscriptions/cascade/${userId}`

    function reset() {
        setCredential(undefined)
        setNotice(undefined)
    }

    async function request(action: 'list' | 'enable' | 'show' | 'disable') {
        if (busy) return
        if (action === 'disable' && !window.confirm(t('cascade.confirm'))) return
        reset()
        setBusy(true)
        try {
            if (action === 'list') {
                const { data } = await instance.post<{ response: Host[] }>(endpoint, { action })
                setHosts(data.response)
                setSelected((value) =>
                    data.response.some((row) => row.uuid === value) ? value : null
                )
                return
            }
            if (!host) return
            const { data } = await instance.post<{ response: { ready: boolean; uuid?: string } }>(
                endpoint,
                { action, hostUuid: host.uuid }
            )
            setHosts((rows) =>
                rows?.map((row) =>
                    row.uuid === host.uuid
                        ? { ...row, enabled: action !== 'disable', pending: !data.response.ready }
                        : row
                )
            )
            if (action !== 'disable') setCredential(data.response.uuid)
            else if (data.response.ready) setNotice('paused')
        } catch {
            setHosts(undefined)
            setSelected(null)
            setNotice('error')
        } finally {
            setBusy(false)
        }
    }

    return (
        <Stack gap="xs" mt="sm">
            <Button loading={busy} onClick={() => void request('list')} size="xs" variant="light">
                {hosts ? t('cascade.reload') : t('cascade.title')}
            </Button>
            {hosts &&
                (hosts.length === 0 ? (
                    <Text size="sm">{t('cascade.empty')}</Text>
                ) : (
                    <>
                        <Select
                            data={hosts.map((h) => ({
                                value: h.uuid,
                                label: `${h.remark} · ${h.address}:${h.port} · ${h.uuid.slice(0, 8)}`
                            }))}
                            disabled={busy}
                            label={t('cascade.title')}
                            onChange={(value) => {
                                reset()
                                setSelected(value)
                            }}
                            searchable
                            value={selected}
                        />
                        {host && (
                            <>
                                <Text size="xs" c="dimmed">
                                    {host.available ? t('cascade.hint') : t('cascade.denied')}
                                </Text>
                                <Group gap="xs">
                                    {host.available && (
                                        <Button
                                            disabled={busy}
                                            onClick={() =>
                                                void request(host.enabled ? 'show' : 'enable')
                                            }
                                            size="xs"
                                        >
                                            {host.enabled ? t('cascade.show') : t('cascade.enable')}
                                        </Button>
                                    )}
                                    {host.enabled && (
                                        <Button
                                            color="red"
                                            disabled={busy}
                                            onClick={() => void request('disable')}
                                            size="xs"
                                            variant="subtle"
                                        >
                                            {t('cascade.pause')}
                                        </Button>
                                    )}
                                </Group>
                                {credential && (
                                    <DataList orientation="vertical">
                                        <CopyableDataListItem
                                            label={t('cascade.title')}
                                            monospace
                                            value={credential}
                                        />
                                    </DataList>
                                )}
                            </>
                        )}
                    </>
                ))}
            {host?.pending && (
                <Alert color="orange" role="status">
                    {host.enabled ? t('cascade.pending') : t('cascade.pausePending')}
                </Alert>
            )}
            {notice && (
                <Alert color={notice === 'paused' ? 'green' : 'orange'} role="status">
                    {notice === 'paused' ? t('cascade.paused') : t('cascade.error')}
                </Alert>
            )}
        </Stack>
    )
}
