import type { QueryClient } from '@tanstack/react-query'

import { notifications } from '@mantine/notifications'
import i18next from 'i18next'
import { z } from 'zod'

import { instance } from '../../axios'
import { internalSquadsQueryKeys } from '../internal-squads/internal-squads.query.hooks'
import { systemQueryKeys } from '../system/system.query.hooks'
import { usersQueryKeys } from './users.query.hooks'

export const selectedBulkReceipt = z
    .object({ response: z.object({ id: z.uuid() }) })
    .optional()
    .transform((value) => value ?? { response: null })
export const selectedBulkTrackingQuery = z.object({ track: z.literal('1') })

const statusResponse = z.object({
    response: z.object({
        total: z.int().min(1).max(500),
        completed: z.int().min(0).max(500),
        failed: z.int().min(0).max(500),
        unavailable: z.boolean()
    })
})

export async function refreshSelectedUsers(client: QueryClient) {
    await Promise.all([
        client.invalidateQueries({ queryKey: usersQueryKeys._def }),
        client.invalidateQueries({ queryKey: systemQueryKeys.getSystemStats.queryKey }),
        client.invalidateQueries({ queryKey: internalSquadsQueryKeys._def })
    ])
}

export async function followSelectedBulk(receipt: { id: string } | null, client: QueryClient) {
    const pending = i18next.t('mutation-messages.task-processing')
    if (!receipt) {
        notifications.show({ message: pending, color: 'blue' })
        return
    }

    const id = notifications.show({ message: pending, loading: true, autoClose: false })
    const deadline = Date.now() + 5 * 60_000
    let update = {
        title: i18next.t('common.message.error'),
        message: i18next.t('bulk-user-actions.progress.unavailable'),
        color: 'orange'
    }
    try {
        while (Date.now() < deadline) {
            const result = await instance.get(`/api/users/bulk/status/${receipt.id}`)
            const status = statusResponse.parse(result.data).response
            if (status.unavailable || status.completed + status.failed > status.total) break
            if (status.completed + status.failed === status.total) {
                update = status.failed
                    ? {
                          title: i18next.t('common.message.error'),
                          message: i18next.t('bulk-user-actions.progress.failed', {
                              completed: status.completed,
                              total: status.total
                          }),
                          color: 'red'
                      }
                    : {
                          title: i18next.t('common.message.success'),
                          message: i18next.t('bulk-user-actions.progress.completed', {
                              total: status.total
                          }),
                          color: 'teal'
                      }
                break
            }
            notifications.update({
                id,
                message: i18next.t('bulk-user-actions.progress.running', {
                    processed: status.completed + status.failed,
                    total: status.total
                })
            })
            await new Promise((resolve) => setTimeout(resolve, status.total > 50 ? 2500 : 800))
        }
    } catch {
        update.message = i18next.t('bulk-user-actions.progress.unavailable')
    }
    await refreshSelectedUsers(client)
    notifications.update({ id, ...update, loading: false, autoClose: 6000 })
}
