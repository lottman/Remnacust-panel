import { notifications } from '@mantine/notifications'
import {
    BulkAllExtendExpirationDateCommand,
    BulkAllResetTrafficUsersCommand,
    BulkAllUpdateUsersCommand,
    BulkDeleteUsersByStatusCommand,
    BulkDeleteUsersCommand,
    BulkExtendExpirationDateCommand,
    BulkResetTrafficUsersCommand,
    BulkRevokeUsersSubscriptionCommand,
    BulkUpdateUsersCommand,
    BulkUpdateUsersSquadsCommand,
    CreateUserCommand,
    DeleteUserCommand,
    DisableUserCommand,
    EnableUserCommand,
    ResetUserTrafficCommand,
    ResolveUserCommand,
    RevokeUserSubscriptionCommand,
    UpdateUserCommand,
    ImportUsersCommand
} from '@remnawave/backend-contract'
import i18next from 'i18next'

import { translateMutationMessage } from '@shared/utils/translate-mutation-message'

import { createMutationHook } from '../../tsq-helpers'
import {
    followSelectedBulk,
    refreshSelectedUsers,
    selectedBulkReceipt,
    selectedBulkTrackingQuery
} from './selected-bulk-progress'
import { userFreezeRequestSchema } from './user-freeze-request'

export const useCreateUser = createMutationHook({
    endpoint: CreateUserCommand.TSQ_url,
    bodySchema: userFreezeRequestSchema(CreateUserCommand.RequestBodySchema),
    responseSchema: CreateUserCommand.ResponseSchema,
    requestMethod: CreateUserCommand.endpointDetails.REQUEST_METHOD,

    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('User created successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useUpdateUser = createMutationHook({
    endpoint: UpdateUserCommand.TSQ_url,
    bodySchema: userFreezeRequestSchema(UpdateUserCommand.RequestBodySchema),
    responseSchema: UpdateUserCommand.ResponseSchema,
    requestMethod: UpdateUserCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('User updated successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useDeleteUser = createMutationHook({
    endpoint: DeleteUserCommand.TSQ_url,
    routeParamsSchema: DeleteUserCommand.RequestParamSchema,
    requestMethod: DeleteUserCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('User deleted successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useRevokeUserSubscription = createMutationHook({
    endpoint: RevokeUserSubscriptionCommand.TSQ_url,
    bodySchema: RevokeUserSubscriptionCommand.RequestBodySchema,
    responseSchema: RevokeUserSubscriptionCommand.ResponseSchema,
    routeParamsSchema: RevokeUserSubscriptionCommand.RequestParamSchema,
    requestMethod: RevokeUserSubscriptionCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: i18next.t('revoke-subscription-user.feature.rotation-queued'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useEnableUser = createMutationHook({
    endpoint: EnableUserCommand.TSQ_url,
    responseSchema: EnableUserCommand.ResponseSchema,
    routeParamsSchema: EnableUserCommand.RequestParamSchema,
    requestMethod: EnableUserCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: (data) => {
            notifications.show({
                title: i18next.t(
                    data.status === 'ACTIVE' ? 'common.message.success' : 'common.message.error'
                ),
                message:
                    data.status === 'ACTIVE'
                        ? translateMutationMessage('User enabled successfully')
                        : i18next.t('frozen-user.resumeBlocked'),
                color: data.status === 'ACTIVE' ? 'teal' : 'orange'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useDisableUser = createMutationHook({
    endpoint: DisableUserCommand.TSQ_url,
    responseSchema: DisableUserCommand.ResponseSchema,
    routeParamsSchema: DisableUserCommand.RequestParamSchema,
    requestMethod: DisableUserCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('User disabled successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useResetUserTraffic = createMutationHook({
    endpoint: ResetUserTrafficCommand.TSQ_url,
    responseSchema: ResetUserTrafficCommand.ResponseSchema,
    routeParamsSchema: ResetUserTrafficCommand.RequestParamSchema,
    requestMethod: ResetUserTrafficCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('User traffic reset successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkDeleteUsersByStatus = createMutationHook({
    endpoint: BulkDeleteUsersByStatusCommand.TSQ_url,
    bodySchema: BulkDeleteUsersByStatusCommand.RequestBodySchema,
    requestMethod: BulkDeleteUsersByStatusCommand.endpointDetails.REQUEST_METHOD
})

export const useBulkUpdateUsers = createMutationHook({
    endpoint: BulkUpdateUsersCommand.TSQ_url,
    bodySchema: userFreezeRequestSchema(BulkUpdateUsersCommand.RequestBodySchema),
    requestMethod: BulkUpdateUsersCommand.endpointDetails.REQUEST_METHOD,
    queryParams: { track: '1' },
    requestQuerySchema: selectedBulkTrackingQuery,
    responseSchema: selectedBulkReceipt,
    rMutationParams: {
        onSuccess: (receipt, _variables, _context, client) => followSelectedBulk(receipt, client),
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkResetTraffic = createMutationHook({
    endpoint: BulkResetTrafficUsersCommand.TSQ_url,
    bodySchema: BulkResetTrafficUsersCommand.RequestBodySchema,
    requestMethod: BulkResetTrafficUsersCommand.endpointDetails.REQUEST_METHOD,
    queryParams: { track: '1' },
    requestQuerySchema: selectedBulkTrackingQuery,
    responseSchema: selectedBulkReceipt,
    rMutationParams: {
        onSuccess: (receipt, _variables, _context, client) => followSelectedBulk(receipt, client),
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkRevokeUsersSubscription = createMutationHook({
    endpoint: BulkRevokeUsersSubscriptionCommand.TSQ_url,
    bodySchema: BulkRevokeUsersSubscriptionCommand.RequestBodySchema,
    requestMethod: BulkRevokeUsersSubscriptionCommand.endpointDetails.REQUEST_METHOD,
    queryParams: { track: '1' },
    requestQuerySchema: selectedBulkTrackingQuery,
    responseSchema: selectedBulkReceipt,
    rMutationParams: {
        onSuccess: (receipt, _variables, _context, client) => followSelectedBulk(receipt, client),
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkDeleteUsers = createMutationHook({
    endpoint: BulkDeleteUsersCommand.TSQ_url,
    bodySchema: BulkDeleteUsersCommand.RequestBodySchema,
    requestMethod: BulkDeleteUsersCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: async (_data, _variables, _context, client) => {
            await refreshSelectedUsers(client)
            notifications.show({
                title: i18next.t('common.message.success'),
                message: i18next.t('bulk-user-actions.progress.deleted'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkSetActiveInternalSquads = createMutationHook({
    endpoint: BulkUpdateUsersSquadsCommand.TSQ_url,
    bodySchema: BulkUpdateUsersSquadsCommand.RequestBodySchema,
    requestMethod: BulkUpdateUsersSquadsCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: async (_data, _variables, _context, client) => {
            await refreshSelectedUsers(client)
            notifications.show({
                title: i18next.t('common.message.success'),
                message: i18next.t('bulk-user-actions.progress.squads-updated'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkAllUpdateUsers = createMutationHook({
    endpoint: BulkAllUpdateUsersCommand.TSQ_url,
    bodySchema: userFreezeRequestSchema(BulkAllUpdateUsersCommand.RequestBodySchema),
    requestMethod: BulkAllUpdateUsersCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('Task added to queue successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkAllResetTrafficUsers = createMutationHook({
    endpoint: BulkAllResetTrafficUsersCommand.TSQ_url,
    requestMethod: BulkAllResetTrafficUsersCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('Task added to queue successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkExtendUsersExpirationDate = createMutationHook({
    endpoint: BulkExtendExpirationDateCommand.TSQ_url,
    bodySchema: BulkExtendExpirationDateCommand.RequestBodySchema,
    requestMethod: BulkExtendExpirationDateCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: async (_data, _variables, _context, client) => {
            await refreshSelectedUsers(client)
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage('Users expiration date extended successfully'),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useBulkAllExtendUsersExpirationDate = createMutationHook({
    endpoint: BulkAllExtendExpirationDateCommand.TSQ_url,
    bodySchema: BulkAllExtendExpirationDateCommand.RequestBodySchema,
    requestMethod: BulkAllExtendExpirationDateCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onSuccess: () => {
            notifications.show({
                title: i18next.t('common.message.success'),
                message: translateMutationMessage(
                    'All users expiration date extended successfully'
                ),
                color: 'teal'
            })
        },
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useResolveUser = createMutationHook({
    endpoint: ResolveUserCommand.TSQ_url,
    bodySchema: ResolveUserCommand.RequestBodySchema,
    responseSchema: ResolveUserCommand.ResponseSchema,
    requestMethod: ResolveUserCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onError: (error, { variables }) => {
            if (variables?.subscriptionUrl !== undefined) return
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})

export const useImportUsers = createMutationHook({
    endpoint: ImportUsersCommand.TSQ_url,
    bodySchema: ImportUsersCommand.RequestBodySchema,
    responseSchema: ImportUsersCommand.ResponseSchema,
    requestMethod: ImportUsersCommand.endpointDetails.REQUEST_METHOD,
    rMutationParams: {
        onError: (error) => {
            notifications.show({
                title: i18next.t('common.message.error'),
                message:
                    error instanceof Error
                        ? error.message
                        : i18next.t('common.message.unknown-error'),
                color: 'red'
            })
        }
    }
})
