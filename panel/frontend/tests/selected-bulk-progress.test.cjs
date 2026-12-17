const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const load = require('../../backend/tests/load-typescript.cjs')

test('selected bulk progress updates the table only once the queue reaches a terminal state', async () => {
    const events = []
    const responses = [
        { total: 2, completed: 0, failed: 0, unavailable: false },
        { total: 2, completed: 1, failed: 1, unavailable: false }
    ]
    const { followSelectedBulk } = load(
        path.join(__dirname, '../src/shared/api/hooks/users/selected-bulk-progress.ts'),
        {
            '@mantine/notifications': {
                notifications: {
                    show: () => 'toast',
                    update: (notification) => events.push(notification.message)
                }
            },
            i18next: { t: (key) => key },
            '../../axios': { instance: { get: async () => ({ data: { response: responses.shift() } }) } },
            '../internal-squads/internal-squads.query.hooks': { internalSquadsQueryKeys: { _def: ['squads'] } },
            '../system/system.query.hooks': { systemQueryKeys: { getSystemStats: { queryKey: ['stats'] } } },
            './users.query.hooks': { usersQueryKeys: { _def: ['users'] } }
        },
        { setTimeout: (callback) => queueMicrotask(callback) }
    )
    await followSelectedBulk({ id: 'fixture' }, {
        invalidateQueries: async ({ queryKey }) => events.push(queryKey[0])
    })
    assert.deepEqual(events, [
        'bulk-user-actions.progress.running',
        'users',
        'stats',
        'squads',
        'bulk-user-actions.progress.failed'
    ])
})
