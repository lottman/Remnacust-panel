import { MRT_Column } from '@kastov/mantine-react-table-open'
import { DatePickerInput, DatesRangeValue } from '@mantine/dates'
import { GetUsersCommand } from '@remnawave/backend-contract'
import dayjs from 'dayjs'
import { useTranslation } from 'react-i18next'

type TUser = GetUsersCommand.Response['response']['users'][number]

function toLocalDate(bound: unknown) {
    return typeof bound === 'string' && dayjs(bound).isValid()
        ? dayjs(bound).format('YYYY-MM-DD')
        : null
}

export function ExpiryRangeFilter({ column }: { column: MRT_Column<TUser> }) {
    const { t, i18n } = useTranslation()
    const range = column.getFilterValue()

    return (
        <DatePickerInput
            allowSingleDateInRange
            aria-label={t('user-search.expiry-range')}
            clearButtonProps={{ 'aria-label': t('user-search.clear-expiry-range') }}
            clearable
            locale={i18n.language}
            onChange={([from, to]: DatesRangeValue<string>) =>
                column.setFilterValue(
                    from || to
                        ? [
                              from ? dayjs(from).startOf('day').toISOString() : null,
                              to ? dayjs(to).endOf('day').toISOString() : null
                          ]
                        : undefined
                )
            }
            placeholder={t('user-search.expiry-range')}
            size="xs"
            style={{ gridColumn: '1 / -1' }}
            type="range"
            value={
                Array.isArray(range) ? [toLocalDate(range[0]), toLocalDate(range[1])] : [null, null]
            }
        />
    )
}
