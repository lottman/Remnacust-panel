const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')
const ts = require('typescript')

function load(file, dependencies) {
    const exports = {}
    const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS }
    }).outputText
    vm.runInNewContext(code, {
        exports,
        require: (name) => {
            if (name === 'react/jsx-runtime') return { jsx: element, jsxs: element }
            return dependencies[name] ?? {}
        }
    })
    return exports
}

function element(type, props) {
    return { type, props }
}

function findControls(node) {
    if (!node) return []
    if (Array.isArray(node)) return node.flatMap(findControls)
    if (!node.props) return []
    return (node.props.onClick ? [node] : []).concat(findControls(node.props.children))
}

test('only Sub-link accepts URLs and full URLs never enter persisted column filters', () => {
    let input = '  account.42  '
    let pending = false
    const calls = []
    const opened = []
    const filters = []
    let stateIndex = 0
    const column = { id: 'username', getFilterValue: () => 'prior', setFilterValue: (value) => filters.push(value) }
    const { UserIdentifierFilter } = load('features/dashboard/users/users-table/model/user-identifier-filter.tsx', {
        '@shared/_modals/show-modal': { showModal: (name, args) => opened.push([name, args.userId]) },
        '@mantine/hooks': { useDebouncedValue: (value) => [value] },
        '@shared/api/hooks': {
            useResolveUser: ({ mutationFns }) => {
                assert.equal(mutationFns.gcTime, 0)
                return {
                    isPending: pending,
                    reset: () => {},
                    mutate: ({ variables }, { onSuccess }) => {
                        calls.push(JSON.stringify(variables))
                        onSuccess({ id: 42 })
                    }
                }
            }
        },
        react: {
            useEffect: (effect) => effect(),
            useState: (initial) => stateIndex++ === 0
                ? [input, (value) => { input = value }]
                : [initial, () => {}]
        },
        'react-i18next': { useTranslation: () => ({ t: (key) => key }) }
    })
    const submit = () => {
        stateIndex = 0
        UserIdentifierFilter({ column }).props.onSubmit({ preventDefault: () => {} })
    }
    submit()
    assert.deepEqual(filters, ['account.42'])
    input = 'https://cdn.example.test/opaque-id'
    submit()
    assert.equal(calls.length, 1)
    assert.equal(opened.length, 1)
    assert.deepEqual(filters, ['account.42'])
    column.id = 'shortUuid'
    submit()
    assert.equal(input, 'prior')
    assert.deepEqual(filters, ['account.42'])
    input = 'opaque-id'
    submit()
    assert.deepEqual(filters, ['account.42', 'opaque-id'])
    input = '  '
    submit()
    pending = true
    input = 'ignored-while-pending'
    submit()
    assert.deepEqual(calls.map((call) => JSON.parse(call)), [
        { username: 'account.42' },
        { subscriptionUrl: 'https://cdn.example.test/opaque-id' },
        { shortUuid: 'opaque-id' }
    ])
    assert.deepEqual(opened, Array(3).fill(['users_viewUserModal', 42]))
})

test('only the all-user toolbar is shown with no selected rows', () => {
    let toolbar
    let selected = {}
    const show = []
    const { UserTableWidget } = load('widgets/dashboard/users/users-table/user-table.widget.tsx', {
        '@features/dashboard/users/users-table/model/use-table-columns': { useUserTableColumns: () => [] },
        '@kastov/mantine-react-table-open': {
            useMantineReactTable: (options) => { toolbar = options.renderToolbarInternalActions }
        },
        '@shared/_modals/show-modal': { showModal: (name) => show.push(name) },
        '@shared/api/hooks': Object.fromEntries(
            ['useGetExternalSquads', 'useGetInternalSquads', 'useGetNodes', 'useGetUsers', 'useGetUserTags']
                .map((name) => [name, () => ({})])
        ),
        '@shared/hooks': { usePreventTableBackScroll: () => {} },
        '@shared/i18n/interface-text': { useUiText: () => (key) => key },
        '@shared/i18n/mrt-localization': { useMrtLocalization: () => ({}) },
        '@shared/lib/mrt-table-store': {
            useMrtTableBinding: () => ({
                state: { sorting: [], columnFilters: [], pagination: { pageIndex: 0, pageSize: 10 } },
                handlers: {}
            })
        },
        '@shared/ui/table': { DataTableShared: {} },
        '@shared/utils/time-utils': { sToMs: (seconds) => seconds * 1000 },
        '@entities/dashboard/users/users-table-selection': {
            useUsersTableSelectionStoreActions: () => ({}),
            useUsersTableSelectionStoreTableSelection: () => selected
        },
        '@entities/dashboard/users/users-table-store/column-sizing': { userColumnBounds: () => ({}) },
        react: { useState: (read) => [read(), () => {}] },
        'react-i18next': { useTranslation: () => ({ t: (key) => key }) }
    })
    UserTableWidget()
    findControls(toolbar({})).forEach((item) => item.props.onClick())
    assert.deepEqual(show, ['users_bulkAllUsersActionsModal', 'users_bulkAllUsersUpdateModal'])
    selected = { 7: true }
    UserTableWidget()
    assert.equal(findControls(toolbar({})).length, 0)
})

test('selected actions capture the rendered IDs, and opening them does not clear selection', () => {
    let selection = [7, 8]
    let clearCount = 0
    const opened = []
    const { UsersTableSelectionFeature } = load(
        'features/ui/dashboard/users/users-table-selection/users-table-selection.feature.tsx',
        {
            '@shared/_modals/show-modal': { showModal: (name, args) => opened.push({ name, args }) },
            '@entities/dashboard/users/users-table-selection': {
                useUsersTableSelectionStoreActions: () => ({
                    getIds: () => selection.slice(),
                    resetState: () => clearCount++
                })
            },
            'react-i18next': { useTranslation: () => ({ t: (key) => key }) }
        }
    )
    const controls = findControls(UsersTableSelectionFeature({ resetRowSelection: () => clearCount++ }))
    selection = [9]
    controls.slice(-2).forEach(({ props }) => props.onClick())
    assert.deepEqual(opened.map(({ name }) => name), [
        'users_bulkManyUsersActionsModal',
        'users_bulkManyUsersUpdateModal'
    ])
    for (const { args } of opened) {
        assert.deepEqual(args.userIds, [7, 8])
        assert.equal(args.onClose, undefined)
    }
    assert.equal(clearCount, 0)
})
