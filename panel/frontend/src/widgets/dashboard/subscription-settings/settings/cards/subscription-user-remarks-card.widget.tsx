import { UpdateSubscriptionSettingsCommand } from '@remnawave/backend-contract'

import { queryClient } from '@shared/api'
import { QueryKeys, useUpdateSubscriptionSettings } from '@shared/api/hooks'
import { CustomRemarksEditor } from '@shared/ui/forms/custom-remarks/custom-remarks-editor'
import type { RemarksGuardRef } from '@shared/ui/forms/custom-remarks/remarks-leave-guard'

interface IProps {
    guard: RemarksGuardRef
    subscriptionSettings: UpdateSubscriptionSettingsCommand.Response['response']
}

export const SubscriptionUserRemarksCardWidget = ({ subscriptionSettings, guard }: IProps) => {
    const update = useUpdateSubscriptionSettings()
    return (
        <CustomRemarksEditor
            guard={guard}
            key={subscriptionSettings.uuid}
            value={subscriptionSettings.customRemarks}
            showRemarks={subscriptionSettings.isShowCustomRemarks}
            isPending={update.isPending}
            onSave={async (customRemarks) => {
                if (!customRemarks) throw new Error('Missing subscription remarks')
                const data = await update.mutateAsync({
                    variables: { uuid: subscriptionSettings.uuid, customRemarks }
                })
                queryClient.setQueryData(
                    QueryKeys.subscriptionSettings.getSubscriptionSettings.queryKey,
                    data
                )
                void queryClient.invalidateQueries({
                    queryKey: QueryKeys.subscriptionSettings.getSubscriptionSettings.queryKey
                })
                return data.customRemarks
            }}
        />
    )
}
