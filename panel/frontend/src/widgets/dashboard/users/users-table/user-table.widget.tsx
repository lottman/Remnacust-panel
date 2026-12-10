import { UserActionGroupFeature } from '@features/dashboard/users/users-action-group'
import { useUserTableColumns } from '@features/dashboard/users/users-table/model/use-table-columns'
import { UsersTableSelectionFeature } from '@features/ui/dashboard/users/users-table-selection/users-table-selection.feature'
import {
    MantineReactTable,
    MRT_ColumnFilterFnsState,
    MRT_ShowHideColumnsButton,
    MRT_ToggleDensePaddingButton,
    MRT_ToggleFullScreenButton,
    MRT_TopToolbar,
    useMantineReactTable
} from '@kastov/mantine-react-table-open'
import { ActionIcon, ActionIconGroup, Badge, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PiUsersDuotone } from 'react-icons/pi'
import { TbBolt, TbEdit } from 'react-icons/tb'

import { showModal } from '@shared/_modals/show-modal'
import {
    useGetExternalSquads,
    useGetInternalSquads,
    useGetNodes,
    useGetUsers,
    useGetUserTags
} from '@shared/api/hooks'
import { usePreventTableBackScroll } from '@shared/hooks'
import { useUiText } from '@shared/i18n/interface-text'
import { useMrtLocalization } from '@shared/i18n/mrt-localization'
import { DEFAULT_PAGINATION_STATE, useMrtTableBinding } from '@shared/lib/mrt-table-store'
import { DataTableShared } from '@shared/ui/table'
import { sToMs } from '@shared/utils/time-utils'

import {
    useUsersTableSelectionStoreActions,
    useUsersTableSelectionStoreTableSelection
} from '@entities/dashboard/users/users-table-selection'
import { useUsersTableStore } from '@entities/dashboard/users/users-table-store'
import { userColumnBounds } from '@entities/dashboard/users/users-table-store/column-sizing'

import { UsersTableScrollbar } from './users-table-scrollbar'

export function UserTableWidget() {
    const uiText = useUiText()

    const { t } = useTranslation()
    const localization = useMrtLocalization()

    const { data: internalSquads } = useGetInternalSquads()
    const { data: externalSquads } = useGetExternalSquads()
    const { data: nodes } = useGetNodes()
    const { data: tags } = useGetUserTags()

    const tableColumns = useUserTableColumns(internalSquads, externalSquads, nodes)
    const usersTableSelectionStoreActions = useUsersTableSelectionStoreActions()
    const tableSelection = useUsersTableSelectionStoreTableSelection()
    const hasSelectedUsers = Object.values(tableSelection).some(Boolean)
    const { state: persistedTableState, handlers: persistedTableHandlers } =
        useMrtTableBinding(useUsersTableStore)

    const defaultFilterFns: Record<string, string> = {
        expireAt: 'between',
        hwidDeviceLimit: 'equals',
        tag: 'equals',
        trafficLimitBytes: 'between',
        usedTrafficBytes: 'between'
    }

    const [columnFilterFns, setColumnFilterFns] = useState<MRT_ColumnFilterFnsState>(() =>
        Object.fromEntries(
            tableColumns.map(({ accessorKey }) => [
                accessorKey,
                defaultFilterFns[accessorKey!] ?? 'contains'
            ])
        )
    )

    usePreventTableBackScroll()

    const params = {
        start: persistedTableState.pagination.pageIndex * persistedTableState.pagination.pageSize,
        size: persistedTableState.pagination.pageSize,
        filters: persistedTableState.columnFilters.filter(({ value }) =>
            Array.isArray(value)
                ? value.some((bound) => bound !== null && bound !== undefined && bound !== '')
                : value !== null && value !== undefined && value !== ''
        ),
        filterModes: columnFilterFns,
        sorting: persistedTableState.sorting
    }

    const {
        data: usersResponse,
        isError,
        isFetching,
        isLoading,
        refetch
    } = useGetUsers({
        query: params,
        rQueryParams: {
            refetchInterval: sToMs(25)
        }
    })

    const table = useMantineReactTable({
        localization,
        renderTopToolbar: ({ table }) => (
            <>
                <MRT_TopToolbar table={table} />
                <UsersTableScrollbar viewportRef={table.refs.tableContainerRef} />
            </>
        ),
        columns: tableColumns.map((column) => ({
            ...column,
            ...userColumnBounds(String(column.id ?? column.accessorKey))
        })),
        defaultColumn: { minSize: 180, maxSize: 440, size: 220 },
        displayColumnDefOptions: {
            'mrt-row-select': { ...userColumnBounds('mrt-row-select'), enableResizing: false }
        },
        columnResizeMode: 'onEnd',
        data: usersResponse?.users ?? [],
        enableFacetedValues: true,
        getFacetedUniqueValues: (_table, columnId) => () => {
            if (columnId === 'tag') {
                return new Map<string, number>(tags?.tags.map((tag) => [tag, 0]) ?? [])
            }
            if (columnId === 'status') {
                return new Map<string, number>(
                    ['ACTIVE', 'DISABLED', 'LIMITED', 'EXPIRED', 'FROZEN'].map((status) => [
                        status,
                        0
                    ]) ?? []
                )
            }
            return new Map<string, number>()
        },
        columnFilterDisplayMode: 'subheader',
        mantineFilterSelectProps: ({ column }) => {
            const value = column.getFilterValue()
            return {
                clearable: value !== undefined && value !== null && value !== '',
                style: { borderBottom: 'none' }
            }
        },
        mantineFilterMultiSelectProps: ({ column }) => {
            const value = column.getFilterValue()
            const count = Array.isArray(value) ? value.length : 0
            return {
                clearable: count > 0,
                renderPill: () => null,
                style: { borderBottom: 'none' },
                ...(count > 0 && {
                    leftSection: <Badge variant="soft">{count}</Badge>,
                    placeholder: '',
                    clearSectionMode: 'clear'
                })
            }
        },
        // mantineTableBodyCellProps: { style: { padding: '2px 6px' } },
        enableFullScreenToggle: true,
        enableSortingRemoval: true,
        enableGlobalFilter: false,
        enableClickToCopy: false,
        enableColumnFilterModes: true,
        enableColumnOrdering: true,
        columnFilterModeOptions: ['contains'],
        initialState: {
            density: 'xxs',
            pagination: DEFAULT_PAGINATION_STATE,
            sorting: [{ id: 'id', desc: true }]
        },
        mantineFilterTextInputProps: () => ({
            placeholder: uiText('filter-by-9d50c25'),
            style: { borderBottom: 'none' }
        }),
        mantineTopToolbarProps: {
            style: {
                '--mrt-base-background-color': 'var(--panel-subtle)'
            }
        },
        mantineTableHeadProps: {
            style: {
                '--mrt-base-background-color': 'var(--panel-subtle)'
            }
        },
        mantineBottomToolbarProps: {
            style: {
                '--mrt-base-background-color': 'var(--panel-subtle)'
            }
        },
        mantinePaperProps: {
            radius: 'md',
            className: 'xera-users-table',
            style: {
                '--paper-radius': 'var(--mantine-radius-md)'
            },
            withBorder: false
        },
        enableDensityToggle: true,
        manualFiltering: true,
        manualPagination: true,
        manualSorting: true,
        enableColumnResizing: true,
        /* prettier-ignore */
        mantineToolbarAlertBannerProps: isError ? {
            color: 'red',
            children: t('user-table.widget.error-loading-data')
        } : undefined,

        ...persistedTableHandlers,
        onColumnFilterFnsChange: setColumnFilterFns,
        rowCount: usersResponse?.total ?? 0,
        enableRowSelection: true,
        mantineSelectCheckboxProps: {
            size: 'md',
            color: 'cyan',
            variant: 'outline'
        },
        mantineSelectAllCheckboxProps: {
            size: 'md',
            color: 'cyan',
            variant: 'outline'
        },
        enableColumnPinning: true,
        positionToolbarAlertBanner: 'top',
        renderToolbarAlertBannerContent: () => {
            return (
                <UsersTableSelectionFeature
                    resetRowSelection={table.resetRowSelection}
                    toggleAllPageRowsSelected={table.toggleAllPageRowsSelected}
                />
            )
        },
        selectAllMode: 'page',
        renderToolbarInternalActions: ({ table: tableInstance }) => (
            <>
                {!hasSelectedUsers && (
                    <ActionIconGroup>
                        <Tooltip label={t('common.action.bulk-actions')} withArrow>
                            <ActionIcon
                                aria-label={t('common.action.bulk-actions')}
                                color="green"
                                onClick={() => showModal('users_bulkAllUsersActionsModal')}
                                size="lg"
                                variant="soft"
                            >
                                <TbBolt size={20} />
                            </ActionIcon>
                        </Tooltip>
                        <Tooltip label={t('common.action.bulk-edit')} withArrow>
                            <ActionIcon
                                aria-label={t('common.action.bulk-edit')}
                                color="red"
                                onClick={() => showModal('users_bulkAllUsersUpdateModal')}
                                size="lg"
                                variant="soft"
                            >
                                <TbEdit size={20} />
                            </ActionIcon>
                        </Tooltip>
                    </ActionIconGroup>
                )}
                <ActionIconGroup>
                    <MRT_ToggleDensePaddingButton table={tableInstance} />
                    <MRT_ToggleFullScreenButton table={tableInstance} />
                    <MRT_ShowHideColumnsButton table={tableInstance} />
                </ActionIconGroup>
            </>
        ),
        state: {
            ...persistedTableState,
            columnFilterFns,
            isLoading,
            showAlertBanner: isError,
            showColumnFilters: true,
            showProgressBars: isFetching,
            rowSelection: tableSelection
        },
        mantineTableBodyRowProps: ({ row }) => ({
            onClick: async () => {
                if (row.id === 'mrt-row-empty' || row.original.id === undefined) {
                    notifications.show({
                        title: uiText('nice-try-afcca19'),
                        message: uiText('nothing-to-show-aabc4af'),
                        color: 'indigo'
                    })
                    return
                }

                showModal('users_viewUserModal', { userId: row.original.id })

                // await userModalActions.setUserUuid(row.original.uuid)
                // userModalActions.changeModalState(true)
            },
            style: {
                cursor: 'pointer'
            }
        }),
        onRowSelectionChange: usersTableSelectionStoreActions.setTableSelection,
        getRowId: (originalRow) => originalRow.id?.toString() ?? 'unknown'
    })

    return (
        <DataTableShared.Container>
            <DataTableShared.Title
                actions={
                    <UserActionGroupFeature
                        isLoading={isLoading || isFetching}
                        refetch={refetch}
                        table={table}
                    />
                }
                icon={<PiUsersDuotone size={24} />}
                title={t('design-ui.user-list')}
            />

            <DataTableShared.Content>
                <MantineReactTable table={table} />
            </DataTableShared.Content>
        </DataTableShared.Container>
    )
}
