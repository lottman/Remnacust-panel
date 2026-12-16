import { Alert, Button, DataList, Select, Stack, Text } from '@mantine/core'
import { useEffect, useState } from 'react'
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
}

type Credential = { uuid: string }

function SelectedCascade({ endpoint, host }: { endpoint: string; host: Host }) {
    const { t } = useTranslation()
    const [credential, setCredential] = useState<Credential>()
    const [activated, setActivated] = useState(false)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const { uuid, enabled, available } = host
    const hasKey = enabled !== null

    useEffect(() => {
        if (!available || !hasKey) return
        const controller = new AbortController()
        void instance
            .post<{ response: Credential }>(
                endpoint,
                { action: 'show', hostUuid: uuid },
                { signal: controller.signal }
            )
            .then(({ data }) => {
                if (!controller.signal.aborted) setCredential(data.response)
            })
            .catch(() => {
                if (!controller.signal.aborted) setFailed(true)
            })
        return () => controller.abort()
    }, [available, endpoint, hasKey, uuid])

    async function enable() {
        setBusy(true)
        setFailed(false)
        try {
            const { data } = await instance.post<{ response: Credential }>(endpoint, {
                action: 'enable',
                hostUuid: uuid
            })
            setCredential(data.response)
            setActivated(true)
        } catch {
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Stack gap="xs">
            <Text c="dimmed" size="xs">
                {available ? t('cascade.hint') : t('cascade.denied')}
            </Text>
            {available && !enabled && !activated && (
                <Button loading={busy} onClick={() => void enable()} size="xs">
                    {hasKey ? t('cascade.enable') : t('cascade.create')}
                </Button>
            )}
            {available && credential && (
                <DataList orientation="vertical">
                    <CopyableDataListItem
                        label={t('cascade.title')}
                        monospace
                        value={credential.uuid}
                    />
                </DataList>
            )}
            {failed && (
                <Alert color="orange" role="status">
                    {t('cascade.error')}
                </Alert>
            )}
        </Stack>
    )
}

export function CascadeKey({ userId }: { userId: number }) {
    const { t } = useTranslation()
    const [hosts, setHosts] = useState<Host[]>()
    const [selected, setSelected] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const [loaded, setLoaded] = useState(0)
    const host = hosts?.find((h) => h.uuid === selected)
    const endpoint = `/api/subscriptions/cascade/${userId}`

    async function loadHosts() {
        setBusy(true)
        setFailed(false)
        try {
            const { data } = await instance.post<{ response: Host[] }>(endpoint, { action: 'list' })
            setHosts(data.response)
            setSelected((value) =>
                data.response.some((row) => row.uuid === value)
                    ? value
                    : data.response.length === 1
                      ? data.response[0].uuid
                      : null
            )
            setLoaded((value) => value + 1)
        } catch {
            setHosts(undefined)
            setSelected(null)
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return (
        <Stack gap="xs" mt="sm">
            <Button loading={busy} onClick={() => void loadHosts()} size="xs" variant="light">
                {hosts ? t('cascade.reload') : t('cascade.title')}
            </Button>
            {hosts &&
                (hosts.length === 0 ? (
                    <Text size="sm">{t('cascade.empty')}</Text>
                ) : (
                    <Select
                        data={hosts.map((h) => ({
                            value: h.uuid,
                            label: `${h.remark} · ${h.address}:${h.port} · ${h.uuid.slice(0, 8)}`
                        }))}
                        disabled={busy}
                        label={t('cascade.title')}
                        onChange={setSelected}
                        searchable
                        value={selected}
                    />
                ))}
            {!busy && host && (
                <SelectedCascade endpoint={endpoint} host={host} key={`${loaded}:${host.uuid}`} />
            )}
            {failed && (
                <Alert color="orange" role="status">
                    {t('cascade.error')}
                </Alert>
            )}
        </Stack>
    )
}
