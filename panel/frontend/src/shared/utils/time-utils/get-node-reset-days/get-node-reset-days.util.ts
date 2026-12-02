/* eslint-disable no-nested-ternary */
/* eslint-disable @stylistic/indent */
import dayjs from 'dayjs'

export function getNodeResetDaysUtil(targetDay: null | number | undefined): null | number {
    if (!targetDay || targetDay < 0 || targetDay > 31) return null

    const today = dayjs().startOf('day')
    const resetThisMonth = today.date(Math.min(targetDay, today.daysInMonth()))
    if (!resetThisMonth.isBefore(today)) return resetThisMonth.diff(today, 'day')

    const nextMonth = today.add(1, 'month')
    const resetNextMonth = nextMonth.date(Math.min(targetDay, nextMonth.daysInMonth()))
    return resetNextMonth.diff(today, 'day')
}

export function getNodeResetPeriodUtil(targetDay: number): string {
    const today = dayjs()

    const targetThisMonth = today.date(targetDay)
    const correctedThisMonth = targetThisMonth.isValid() ? targetThisMonth : today.endOf('month')

    const isPastTargetDay = today.date() > targetDay

    const startDate = isPastTargetDay ? correctedThisMonth : correctedThisMonth.subtract(1, 'month')

    const endDate = isPastTargetDay ? correctedThisMonth.add(1, 'month') : correctedThisMonth

    return `${startDate.format('D MMMM')} – ${endDate.format('D MMMM')}`
}
