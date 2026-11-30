import { Stack } from '@mantine/core'
import { UsersMetrics } from '@widgets/dashboard/users/users-metrics'
import { UserTableWidget } from '@widgets/dashboard/users/users-table'
import { useTranslation } from 'react-i18next'
import { TbUsers } from 'react-icons/tb'

import { Page, PageHeaderShared } from '@shared/ui'

import { FindUserBySubscriptionLink } from './find-user-by-subscription-link'

export default function UsersPageComponent() {
    const { t } = useTranslation()
    return (
        <Page title={t('constants.users')}>
            <PageHeaderShared
                actions={<FindUserBySubscriptionLink />}
                icon={<TbUsers size={24} />}
                title={t('constants.users')}
            />
            <Stack gap="lg">
                <UsersMetrics />
                <UserTableWidget />
            </Stack>
        </Page>
    )
}
