import { Alert, Button, Loader, Stack, Table, Text } from '@mantine/core'
import { DatePickerInput, DatesRangeValue } from '@mantine/dates'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { RetainedModal } from '@shared/ui/overlays/retained-overlays'
import { prettifyBytesUtil } from '@shared/utils/bytes'

import { LimitUser, Scope, useLimitUsageHistory } from './limits.api'

export function LimitsUsageHistory({
    scope,
    user,
    onClose
}: {
    scope: Scope
    user: LimitUser
    onClose: () => void
}) {
    const { t, i18n } = useTranslation()
    const [today] = useState(() => Date.now())
    const [range, setRange] = useState<DatesRangeValue<string>>(() => [
        new Date(today - 6 * 86400000).toISOString().slice(0, 10),
        new Date(today).toISOString().slice(0, 10)
    ])
    const [start, end] = range
    const valid =
        start && end && start <= end && Date.parse(end) - Date.parse(start) < 366 * 86400000
    const history = useLimitUsageHistory(scope, user.id, valid ? start : null, valid ? end : null)
    const formatDate = new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'medium',
        timeZone: 'UTC'
    })
    return (
        <RetainedModal opened onClose={onClose} title={t('limitsHistory.title')}>
            <Stack gap="sm">
                <Text fw={600}>
                    {user.username} · {scope.name}
                </Text>
                <DatePickerInput
                    type="range"
                    allowSingleDateInRange
                    value={range}
                    onChange={setRange}
                    locale={i18n.language}
                    maxDate={new Date(today).toISOString().slice(0, 10)}
                    label={t('limitsHistory.range')}
                    error={start && end && !valid ? t('limitsHistory.invalidRange') : undefined}
                />
                <Text size="sm" c="dimmed">
                    {t(
                        scope.kind === 'TAG'
                            ? 'limitsHistory.tagDescription'
                            : 'limitsHistory.description'
                    )}
                </Text>
                {valid && history.isFetching && <Loader size="sm" />}
                {valid && history.isError && (
                    <Alert color="red">
                        <Stack gap="xs" align="start">
                            {t('user-table.widget.error-loading-data')}
                            <Button
                                size="xs"
                                variant="light"
                                onClick={() => void history.refetch()}
                            >
                                {t('common.action.refresh')}
                            </Button>
                        </Stack>
                    </Alert>
                )}
                {valid && history.data && !history.isError && (
                    <>
                        <Text fw={700}>
                            {t('limitsHistory.total')} ·{' '}
                            {prettifyBytesUtil(history.data.totalBytes, true)}
                        </Text>
                        {history.data.days.length > 0 ? (
                            <Table.ScrollContainer minWidth={240} maxHeight={300}>
                                <Table
                                    data={{
                                        head: [
                                            t('limitsHistory.day'),
                                            t('common.field.total-traffic')
                                        ],
                                        body: history.data.days.map(({ date, usedBytes }) => [
                                            formatDate.format(new Date(date)),
                                            prettifyBytesUtil(usedBytes, true)
                                        ])
                                    }}
                                />
                            </Table.ScrollContainer>
                        ) : (
                            <Text size="sm" c="dimmed">
                                {t('common.message.no-data-available')}
                            </Text>
                        )}
                    </>
                )}
            </Stack>
        </RetainedModal>
    )
}
