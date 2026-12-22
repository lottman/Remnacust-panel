const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const load = require('../../backend/tests/load-typescript.cjs')

function fixture(data) {
    const calls = []
    let download
    let blob
    const { exportUsers } = load(path.join(__dirname, '../src/shared/api/export-users.ts'), {
        './axios': { instance: { get: async (...args) => { calls.push(args); return { data } } } },
        '@mantine/notifications': { notifications: { show: (notification) => calls.push(notification) } },
        '@remnawave/backend-contract': require('@remnawave/backend-contract'),
        i18next: { t: (key) => key }
    }, {
        document: { createElement: () => ({ click() { download = this.download }, remove() {} }), body: { append() {} } },
        URL: { createObjectURL(value) { blob = value; return 'blob:fixture' }, revokeObjectURL() {} },
        setTimeout: (callback) => callback()
    })
    return { exportUsers, calls, get download() { return download }, get blob() { return blob } }
}

test('squad export downloads the validated JSON from the authenticated API route', async () => {
    const response = { users: [], exportedAt: '2026-01-01T00:00:00.000Z' }
    const f = fixture({ response })
    const squad = { uuid: 'b98b5ade-a1b2-44fb-8d2c-7d834eac4029', name: 'Team A' }
    await f.exportUsers(squad)
    assert.deepEqual(f.calls, [['/api/users/export', { params: { squadUuid: squad.uuid } }]])
    assert.match(f.download, /^squad-Team A-users-\d{4}-\d{2}-\d{2}\.json$/)
    assert.deepEqual(JSON.parse(await f.blob.text()), response)
})

test('an unexpected API response produces an error without downloading it', async () => {
    const f = fixture('<html>unexpected page</html>')
    await f.exportUsers()
    assert.equal(f.download, undefined)
    assert.equal(f.calls[1].message, 'users-export.failed')
})
