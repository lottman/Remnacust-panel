const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./load-typescript.cjs');
const { DeviceAccessService } = load(
    path.join(__dirname, '../src/modules/hwid-user-devices/device-access.service.ts'),
    {
        '@common/axios': {},
        '@common/config/app-config': {},
        '@common/helpers/xray-config/ss-cipher': {},
        '@common/host-policy/host-access.service': {},
        '@common/utils/device-identity': {},
        '@common/utils/extract-hwid-headers': {},
        '@common/utils/flow/get-vless-flow': {},
        '@common/utils/settle-concurrent': load(
            path.join(__dirname, '../src/common/utils/settle-concurrent.ts'),
        ),
        '@libs/contracts/constants': { USERS_STATUS: { ACTIVE: 'ACTIVE' } },
        '@modules/nodes/repositories/nodes.repository': {},
        '@modules/nodes/events/add-user-to-node/add-user-to-node.handler': {},
        '@modules/nodes/events/add-user-to-node/add-user-to-node.event': {},
        '@modules/nodes/events/remove-user-from-node/remove-user-from-node.handler': {},
        '@modules/nodes/events/remove-user-from-node/remove-user-from-node.event': {},
        '@modules/users/entities/user.entity': {},
        '@modules/users/queries/get-user-by-unique-field': {
            GetUserByUniqueFieldQuery: class {
                constructor(criteria) {
                    this.criteria = criteria;
                }
            },
        },
        '@modules/users/queries/get-user-with-resolved-inbounds': {},
        './entities/hwid-user-device.entity': {},
        './repositories/hwid-user-devices.repository': {},
    },
);
function fixture(tasks = [{ userId: 1n, hwid: 'deleted', revision: 'one', attempts: 1 }]) {
    const done = [],
        calls = [];
    const repo = {
        claimUserAccessReconciliation: async () => [],
        claimDeviceReconciliation: async () => tasks,
        checkHwidExists: async () => ({ exists: false, blocked: false }),
        finishDeviceReconciliation: async (...args) => done.push(args),
    };
    const service = new DeviceAccessService(
        { getOrThrow: () => 'test-only' },
        repo,
        {},
        {},
        {},
        {},
    );
    Object.defineProperty(service, 'enabled', { get: () => true, configurable: true });
    service.syncDevice = async (...args) => {
        calls.push(args);
        return false;
    };
    return { service, repo, done, calls };
}
test('failed/offline node leaves reconciliation pending and never restores a deleted row', async () => {
    const { service, done, calls } = fixture();
    await service.reconcilePendingDevices();
    assert.deepEqual(calls, [[1n, 'deleted', true, { requireAllNodesForGrant: true }]]);
    assert.equal(done[0][1], false);
    service.syncDevice = async () => true;
    await service.reconcilePendingDevices();
    assert.equal(done[1][1], true);
});
test('a re-registered or administratively changed device is reconciled from current data', async () => {
    const { service, repo, calls } = fixture();
    repo.checkHwidExists = async () => ({ exists: true, blocked: false });
    await service.reconcilePendingDevices();
    assert.deepEqual(calls, [[1n, 'deleted', false, { requireAllNodesForGrant: true }]]);
});
test('reconciliation is bounded, coalesces concurrent runs and isolates failures', async () => {
    const tasks = Array.from({ length: 11 }, (_, i) => ({
        userId: 1n,
        hwid: String(i),
        revision: String(i),
        attempts: 2,
    }));
    const { service, done } = fixture(tasks);
    let active = 0,
        peak = 0;
    service.syncDevice = async (id, hwid) => {
        peak = Math.max(peak, ++active);
        await new Promise((r) => setImmediate(r));
        active--;
        if (hwid === '2') throw Error('node offline');
        return true;
    };
    const first = service.reconcilePendingDevices();
    assert.equal(service.reconcilePendingDevices(), first);
    await first;
    assert.equal(done.length, 11);
    assert.equal(peak, 4);
    assert.equal(done.find(([task]) => task.hwid === '2')[1], false);
    assert.equal(done.filter(([, success]) => success).length, 10);
});

test('blocked reconciliation revokes personal and shared keys concurrently and retries failures', async () => {
    const { service, repo, done, calls } = fixture();
    repo.checkHwidExists = async () => ({ exists: true, blocked: true });
    let release;
    service.retireBlockedSharedCredential = () =>
        new Promise((resolve) => {
            release = resolve;
        });
    service.syncDevice = async (...args) => {
        calls.push(args);
        return true;
    };
    const running = service.reconcilePendingDevices();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [[1n, 'deleted', true, { requireAllNodesForGrant: true }]]);
    assert.equal(done.length, 0);
    release(false);
    await running;
    assert.equal(done[0][1], false);
    service.retireBlockedSharedCredential = async () => true;
    await service.reconcilePendingDevices();
    assert.equal(done[1][1], true);
});

test('user reconciliation runs without personal HWIDs, reads current status and retries offline nodes', async () => {
    const { service, repo } = fixture([]);
    Object.defineProperty(service, 'enabled', { get: () => false, configurable: true });
    const task = { userId: 7n, revision: 'current', attempts: 1 };
    const done = [],
        seen = [];
    repo.claimUserAccessReconciliation = async () => [task];
    repo.finishUserAccessReconciliation = async (...args) => done.push(args);
    let status = 'FROZEN',
        available = false;
    service.queryBus = {
        execute: async (query) => {
            assert.equal(query.criteria.id, 7n);
            return { isOk: true, response: { id: 7n, status } };
        },
    };
    service.synchronizeUserStatus = async (user) => {
        seen.push(user.status);
        return available;
    };
    await service.reconcilePendingDevices();
    assert.deepEqual(done, [[task, false]]);
    status = 'ACTIVE';
    available = true;
    await service.reconcilePendingDevices();
    assert.deepEqual(seen, ['FROZEN', 'ACTIVE']);
    assert.deepEqual(done[1], [task, true]);
});

test('user reconciliation isolates exceptions and limits simultaneous user jobs', async () => {
    const { service, repo } = fixture([]);
    const tasks = Array.from({ length: 8 }, (_, i) => ({
        userId: BigInt(i + 1),
        revision: String(i),
        attempts: 1,
    }));
    const done = [];
    repo.claimUserAccessReconciliation = async () => tasks;
    repo.finishUserAccessReconciliation = async (...args) => done.push(args);
    service.queryBus = {
        execute: async (query) => ({ isOk: true, response: { id: query.criteria.id } }),
    };
    let active = 0,
        peak = 0;
    service.synchronizeUserStatus = async (user) => {
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setImmediate(resolve));
        active--;
        if (user.id === 3n) throw Error('offline');
        return true;
    };
    await service.reconcilePendingDevices();
    assert.equal(peak, 2);
    assert.equal(done.length, 8);
    assert.equal(done.filter(([, success]) => success).length, 7);
    assert.equal(done.find(([task]) => task.userId === 3n)[1], false);
});

test('a failing user queue cannot release the single-flight guard while device jobs still run', async () => {
    const { service, repo } = fixture();
    repo.claimUserAccessReconciliation = async () => {
        throw Error('queue unavailable');
    };
    let release;
    service.syncDevice = () =>
        new Promise((resolve) => {
            release = resolve;
        });
    const running = service.reconcilePendingDevices();
    const checked = assert.rejects(running, /queue unavailable/);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(service.reconcilePendingDevices(), running);
    release(true);
    await checked;
});

test('custom policy retries do not resend base grants already delivered to the node queue', async () => {
    const { service, repo } = fixture([]);
    let basePending = true,
        baseCalls = 0,
        customReady = false;
    const done = [];
    repo.claimUserAccessReconciliation = async () => [
        { userId: 8n, revision: 'status', attempts: 1, basePending },
    ];
    repo.finishBaseUserReconciliation = async () => {
        basePending = false;
    };
    repo.finishUserAccessReconciliation = async (...args) => done.push(args);
    service.queryBus = {
        execute: async () => ({ isOk: true, response: { id: 8n, status: 'ACTIVE' } }),
    };
    service.synchronizeBaseUser = async () => {
        baseCalls++;
        return true;
    };
    service.synchronizeUserStatus = async () => customReady;
    await service.reconcilePendingDevices();
    await service.reconcilePendingDevices();
    assert.equal(baseCalls, 1);
    assert.deepEqual(
        done.map(([, ready]) => ready),
        [false, false],
    );
    customReady = true;
    await service.reconcilePendingDevices();
    assert.equal(baseCalls, 1);
    assert.equal(done[2][1], true);
});

test('failure to enqueue base access leaves the durable task pending', async () => {
    const { service, repo } = fixture([]);
    let acknowledged = 0;
    const done = [];
    repo.claimUserAccessReconciliation = async () => [
        { userId: 8n, revision: 'status', attempts: 1, basePending: true },
    ];
    repo.finishBaseUserReconciliation = async () => {
        acknowledged++;
    };
    repo.finishUserAccessReconciliation = async (...args) => done.push(args);
    service.queryBus = { execute: async () => ({ isOk: true, response: { id: 8n } }) };
    service.synchronizeBaseUser = async () => false;
    service.synchronizeUserStatus = async () => true;
    await service.reconcilePendingDevices();
    assert.equal(acknowledged, 0);
    assert.equal(done[0][1], false);
});

test('account reconciliation covers host keys once and sends device credentials sequentially', async () => {
    const { service, repo } = fixture([]);
    const devices = Array.from({ length: 48 }, (_, i) => ({ hwid: String(i), blocked: false }));
    repo.findByCriteria = async () => devices;
    const hosts = [],
        sent = [];
    service.hostAccess = { synchronizeUser: async (...args) => hosts.push(args) > 0 };
    let active = 0;
    service.syncDeviceCredential = async (id, hwid, blocked) => {
        assert.equal(id, 1n);
        assert.equal(blocked, false);
        assert.equal(++active, 1);
        await Promise.resolve();
        sent.push(hwid);
        active--;
        return true;
    };
    const user = { id: 1n, status: 'ACTIVE', expireAt: new Date(Date.now() + 60000) };
    assert.equal(await service.synchronizeUserStatus(user), true);
    assert.deepEqual(hosts, [[1n]]);
    assert.deepEqual(
        sent,
        devices.map((device) => device.hwid),
    );
});

test('blocked devices still revoke explicitly and incomplete synchronization stays pending', async () => {
    const { service, repo, calls } = fixture([]);
    repo.findByCriteria = async () => [
        { hwid: 'ok', blocked: false },
        { hwid: 'blocked', blocked: true },
    ];
    service.retireSharedCredential = async () => true;
    service.hostAccess = { synchronizeUser: async () => true };
    service.syncDeviceCredential = async () => true;
    const user = { id: 1n, status: 'ACTIVE', expireAt: new Date(Date.now() + 60000) };
    assert.equal(await service.synchronizeUserStatus(user), false);
    assert.deepEqual(calls, [[1n, 'blocked', true]]);
    service.hostAccess.synchronizeUser = async () => false;
    service.syncDevice = async () => true;
    assert.equal(await service.synchronizeUserStatus(user), false);
});
