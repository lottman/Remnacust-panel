import { notifications } from '@mantine/notifications'
import { ExportUsersCommand } from '@remnawave/backend-contract'
import i18next from 'i18next'

import { instance } from './axios'

export async function exportUsers(squad?: { uuid: string; name: string }) {
    try {
        const { data } = await instance.get(ExportUsersCommand.url, {
            params: squad && { squadUuid: squad.uuid }
        })
        const { response } = ExportUsersCommand.ResponseSchema.parse(data)
        const blob = new Blob([JSON.stringify(response, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        const prefix = squad
            ? `squad-${squad.name.replace(/[\\/:*?"<>|]/g, '_')}-users`
            : 'users-export'
        link.href = url
        link.download = `${prefix}-${new Date().toISOString().slice(0, 10)}.json`
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
        notifications.show({
            color: 'red',
            title: i18next.t('common.message.error'),
            message: i18next.t('users-export.failed')
        })
    }
}
