const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

class GetUserByUniqueFieldQuery {}
class GetUserWithResolvedInboundsQuery {}
const success = { isOk: true, response: { success: true, deviceRevocationSupported: true } };
const credentials = { username: '1~device', vlessUuid: 'device-key' };
const output = ts.transpileModule(
    fs.readFileSync(
        path.join(__dirname, '../src/modules/hwid-user-devices/device-access.service.ts'),
        'utf8',
    ),
    {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            experimentalDecorators: true,
        },
    },
).outputText;
const moduleRef = { exports: {} };
new Function('require', 'module', 'exports', output)(
    (id) => {
        if (id === '@nestjs/common')
            return {
                Injectable: () => (value) => value,
                Logger: class {
                    error() {}
                    warn() {}
                },
            };
        if (id.endsWith('/device-identity')) return { deviceCredentials: () => credentials };
        if (id.endsWith('/hwid-user-device.entity'))
            return {
                HwidUserDeviceEntity: class {
                    constructor(value) {
                        Object.assign(this, value);
                    }
                },
            };
        if (id.endsWith('/constants')) return { USERS_STATUS: { ACTIVE: 'ACTIVE' } };
        if (id.endsWith('/get-user-by-unique-field')) return { GetUserByUniqueFieldQuery };
        if (id.endsWith('/get-user-with-resolved-inbounds'))
            return { GetUserWithResolvedInboundsQuery };
        if (id.endsWith('/get-vless-flow')) return { getVlessFlowFromDbInbound: () => '' };
        if (id === '@common/utils/settle-concurrent')
            return require('./load-typescript.cjs')(
                path.join(__dirname, '../src/common/utils/settle-concurrent.ts'),
            );
        return {};
    },
    moduleRef,
    moduleRef.exports,
);
const { DeviceAccessService } = moduleRef.exports;

function fixture({
    offline = false,
    noInbounds = false,
    exceptionInbound = false,
    protocol = 'vless',
    count = 1,
    primaryProfile = 'profile',
    selectedInbound = 'inbound',
} = {}) {
    const state = {
        user: {
            id: 1n,
            status: 'ACTIVE',
            expireAt: new Date(Date.now() + 60_000),
            vlessUuid: 'parent',
        },
        device: { exists: true, blocked: false },
    };
    const calls = [];
    const node = {
        uuid: 'online',
        address: 'online',
        activeConfigProfileUuid: primaryProfile,
        activeInbounds: [{ uuid: selectedInbound }],
    };
    const axios = {
        deleteUser: async (data) => {
            calls.push(['delete', data.username]);
            return success;
        },
        addUser: async (data) => {
            calls.push(['add', data.data[0].username]);
            axios.lastGrant = data;
            return success;
        },
    };
    const devices = {
        checkHwidExists: async () => ({ ...state.device }),
        findByCriteria: async () => [{ hwid: 'device', blocked: state.device.blocked }],
        createWithAdvisoryLock: async () => ({
            status: 'EXISTS',
            hwidDevice: { blocked: state.device.blocked },
        }),
    };
    const service = new DeviceAccessService(
        { getOrThrow: () => 'secret' },
        devices,
        {
            findAllNodes: async () =>
                offline
                    ? [
                          node,
                          {
                              uuid: 'offline',
                              activeConfigProfileUuid: 'profile',
                              activeInbounds: [{ uuid: 'inbound' }],
                          },
                      ]
                    : Array.from({ length: count }, (_, i) => ({ ...node, uuid: 'node-' + i })),
            findConnectedNodes: async () =>
                Array.from({ length: count }, (_, i) => ({
                    ...node,
                    uuid: offline ? 'online' : 'node-' + i,
                })),
        },
        axios,
        { synchronizeUser: async () => true },
        {
            execute: async (query) => ({
                isOk: true,
                response:
                    query instanceof GetUserByUniqueFieldQuery
                        ? { ...state.user }
                        : {
                              ...state.user,
                              inbounds:
                                  noInbounds ||
                                  (!exceptionInbound &&
                                      (state.user.status !== 'ACTIVE' ||
                                          state.user.expireAt <= new Date()))
                                      ? []
                                      : [
                                            {
                                                uuid: 'inbound',
                                                profileUuid: 'profile',
                                                type: protocol,
                                                tag: 'tag',
                                            },
                                        ],
                          },
            }),
        },
    );
    service.kickReconciliation = () => {
        state.kicked = true;
    };
    return { state, calls, axios, service, devices };
}

test('an offline node does not prevent revocation on reachable nodes', async () => {
    const { service, calls } = fixture({ offline: true });
    assert.equal(await service.syncDevice(1n, 'device', true), false);
    assert.deepEqual(calls, [['delete', '1~device']]);
});
test('shared credential retirement also reaches online nodes during a partial outage', async () => {
    const { service, calls } = fixture({ offline: true });
    assert.equal(await service.retireSharedCredential(1n, 'parent'), false);
    assert.deepEqual(calls, [['delete', '1']]);
});
for (const reason of ['blocked', 'expired', 'disabled', 'deleted']) {
    test(`grant request cannot reinstall keys when ${reason}`, async () => {
        const { service, state, calls } = fixture();
        if (reason === 'blocked') state.device.blocked = true;
        if (reason === 'expired') state.user.expireAt = new Date(0);
        if (reason === 'disabled') state.user.status = 'DISABLED';
        if (reason === 'deleted') state.device.exists = false;
        assert.equal(await service.syncDevice(1n, 'device', false), true);
        assert.deepEqual(calls, [['delete', '1~device']]);
    });
}
test('a block arriving during network I/O revokes the stale grant', async () => {
    const { service, state, calls, axios } = fixture();
    const add = axios.addUser;
    axios.addUser = async (data) => {
        const result = await add(data);
        state.device.blocked = true;
        return result;
    };
    assert.equal(await service.syncDevice(1n, 'device', false), false);
    assert.deepEqual(calls, [
        ['add', '1~device'],
        ['delete', '1~device'],
    ]);
});

test('inactive users retain only exception inbounds selected by the squad-aware query', async () => {
    const { service, state, calls } = fixture({ exceptionInbound: true });
    state.user.status = 'DISABLED';
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(calls, [['add', '1~device']]);
});

test('expiry arriving during network I/O removes ordinary inbound credentials', async () => {
    const { service, state, calls, axios } = fixture();
    const add = axios.addUser;
    axios.addUser = async (data) => {
        const result = await add(data);
        state.user.expireAt = new Date(0);
        return result;
    };
    assert.equal(await service.syncDevice(1n, 'device', false), false);
    assert.deepEqual(calls, [
        ['add', '1~device'],
        ['delete', '1~device'],
    ]);
});
test('removing the final squad removes the key from its old node', async () => {
    const { service, calls } = fixture({ noInbounds: true });
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(calls, [['delete', '1~device']]);
});
test('an offline node does not stop a permitted grant on reachable nodes', async () => {
    const { service, calls } = fixture({ offline: true });
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(calls, [['add', '1~device']]);
});

test('registration delivers to reachable nodes while leaving the durable job pending', async () => {
    const { service, state, devices, calls } = fixture({ offline: true });
    const task = { userId: state.user.id, hwid: 'device', revision: 'v1', attempts: 1 };
    devices.createWithAdvisoryLock = async () => ({ status: 'CREATED', hwidDevice: { blocked: false } });
    devices.claimDeviceReconciliation = async (limit, target) => {
        assert.equal(limit, 1);
        assert.deepEqual(target, { userId: state.user.id, hwid: 'device' });
        return [task];
    };
    let delivery;
    devices.finishDeviceReconciliation = async (...args) => { delivery = args; };
    assert.equal(await service.register(state.user, { hwid: 'device' }, { enabled: false }), 'OK');
    assert.deepEqual(calls, [['add', '1~device']]);
    assert.deepEqual(delivery, [task, false, 1]);
});
test('a healthy personal key does not revoke the shared migration key', async () => {
    const { service, calls } = fixture();
    const result = await service.register(
        { id: 1n, status: 'ACTIVE', expireAt: new Date(Date.now() + 60_000), vlessUuid: 'parent' },
        { hwid: 'device' },
        { enabled: false },
    );
    assert.equal(result, 'OK');
    assert.deepEqual(calls, []);
});
test('an offline node does not delay personal subscription delivery', async () => {
    const { service, calls } = fixture({ offline: true });
    const result = await service.register(
        { id: 1n, status: 'ACTIVE', expireAt: new Date(Date.now() + 60_000), vlessUuid: 'parent' },
        { hwid: 'device' },
        { enabled: false },
    );
    assert.equal(result, 'OK');
    assert.deepEqual(calls, []);
});

test('an unavailable node does not downgrade personal credentials to the shared key', async () => {
    const { service, calls, axios } = fixture();
    axios.addUser = async () => ({ isOk: false });
    assert.equal(
        await service.register(
            {
                id: 1n,
                status: 'ACTIVE',
                expireAt: new Date(Date.now() + 60_000),
                vlessUuid: 'parent',
            },
            { hwid: 'device' },
            { enabled: false },
        ),
        'OK',
    );
    assert.deepEqual(calls, []);
});

test('a blocked device remains denied during a partial outage', async () => {
    const { service, state, calls } = fixture({ offline: true });
    state.device.blocked = true;
    assert.equal(
        await service.register(
            {
                id: 1n,
                status: 'ACTIVE',
                expireAt: new Date(Date.now() + 60_000),
                vlessUuid: 'parent',
            },
            { hwid: 'device' },
            { enabled: false },
        ),
        'BLOCKED',
    );
    assert.deepEqual(calls, []);
    assert.ok(calls.every((call) => call[0] !== 'add'));
});

test('an inactive account can receive its renewal configuration while an unrelated node is down', async () => {
    const { service, state } = fixture({ offline: true });
    state.user.status = 'DISABLED';
    assert.equal(await service.register(state.user, { hwid: 'device' }, { enabled: false }), 'OK');
});

test('an inactive account receives renewal configuration without legacy node acknowledgements', async () => {
    const { service, state, axios } = fixture({ offline: true });
    state.user.status = 'DISABLED';
    axios.deleteUser = async () => ({ isOk: true, response: { success: true } });
    assert.equal(await service.register(state.user, { hwid: 'device' }, { enabled: false }), 'OK');
});

test('MASQUE device grant uses the same personal account as its subscription', async () => {
    const { service, axios } = fixture({ protocol: 'masque' });
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(axios.lastGrant.data, [
        {
            type: 'masque',
            tag: 'tag',
            username: credentials.username,
            password: credentials.vlessUuid,
        },
    ]);
});

test('personal credentials also reach a selected inbound from a secondary port profile', async () => {
    const { service, calls } = fixture({ primaryProfile: 'different-primary' });
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(calls, [['add', '1~device']]);
});

test('a primary profile or matching display tag cannot authorize an unselected inbound UUID', async () => {
    const { service, calls } = fixture({ selectedInbound: 'another-inbound' });
    assert.equal(await service.syncDevice(1n, 'device', false), true);
    assert.deepEqual(calls, [['delete', '1~device']]);
});

test('slow host policy synchronization does not postpone personal credential revocation', async () => {
    const { service, calls } = fixture();
    let release;
    service.hostAccess.synchronizeUser = () => new Promise((resolve) => (release = resolve));
    const running = service.syncDevice(1n, 'device', true);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [['delete', '1~device']]);
    release(true);
    assert.equal(await running, true);
});

test('host-policy failure does not prevent device revocation or falsely confirm it', async () => {
    const { service, calls } = fixture();
    service.hostAccess.synchronizeUser = async () => {
        throw Error('policy unavailable');
    };
    assert.equal(await service.syncDevice(1n, 'device', true), false);
    assert.deepEqual(calls, [['delete', '1~device']]);
});

test('ordinary registration does not contact nodes or wait for host policy synchronization', async () => {
    const { service, state, calls } = fixture();
    service.hostAccess.synchronizeUser = () => new Promise(() => {});
    let timer;
    try {
        const result = await Promise.race([
            service.register(state.user, { hwid: 'device' }, { enabled: false }),
            new Promise((_, reject) => {
                timer = setTimeout(
                    () => reject(new Error('registration waited for host policy')),
                    200,
                );
            }),
        ]);
        assert.equal(result, 'OK');
        assert.deepEqual(calls, []);
    } finally {
        clearTimeout(timer);
    }
});

for (const blocked of [false, true])
    test(
        'large fleet synchronization is bounded and isolates failed nodes: ' + blocked,
        async () => {
            const { service, axios } = fixture({ count: 25 });
            let active = 0,
                peak = 0,
                calls = 0;
            const action = async () => {
                peak = Math.max(peak, ++active);
                const i = ++calls;
                await new Promise((r) => setImmediate(r));
                active--;
                if (i === 3) throw Error('offline');
                return success;
            };
            axios.addUser = action;
            axios.deleteUser = action;
            assert.equal(await service.syncDevice(1n, 'device', blocked), false);
            assert.equal(calls, 25);
            assert.equal(peak, 8);
        },
    );

for (const status of ['ACTIVE', 'FROZEN', 'EXPIRED', 'DISABLED'])
    test('subscription registration never waits for a stalled node: ' + status, async () => {
        const { service, state, calls } = fixture({ count: 25 });
        state.user.status = status;
        service.axios.addUser = service.axios.deleteUser = () => {
            throw Error('subscription must not contact nodes');
        };
        service.hostAccess.synchronizeUser = () => {
            throw Error('subscription must not contact host policy');
        };
        assert.equal(
            await service.register(state.user, { hwid: 'device' }, { enabled: false }),
            'OK',
        );
        assert.deepEqual(calls, []);
        assert.equal(state.queued ?? 0, 0);
        assert.equal(state.kicked, undefined);
    });

test('parallel refreshes coalesce durable reconciliation but recheck authorization for every request', async () => {
    const { service, state, devices } = fixture();
    const results = await Promise.all(
        Array.from({ length: 100 }, () =>
            service.register(state.user, { hwid: 'device' }, { enabled: false }),
        ),
    );
    assert.ok(results.every((value) => value === 'OK'));
    assert.equal(state.queued ?? 0, 0);
    state.device.blocked = true;
    assert.equal(
        await service.register(state.user, { hwid: 'device' }, { enabled: false }),
        'BLOCKED',
    );
    state.device.blocked = false;
    devices.createWithAdvisoryLock = async () => ({ status: 'LIMIT_REACHED', hwidDevice: null });
    assert.equal(
        await service.register(
            state.user,
            { hwid: 'new' },
            { enabled: true, fallbackDeviceLimit: 1 },
        ),
        'LIMIT_REACHED',
    );
});

test('a concurrent worker claim does not dispatch a second delivery on registration', async () => {
    const { service, state, devices, calls } = fixture();
    devices.createWithAdvisoryLock = async () => ({ status: 'CREATED', hwidDevice: { blocked: false } });
    devices.claimDeviceReconciliation = async () => [];
    assert.equal(await service.register(state.user, { hwid: 'device' }, { enabled: false }), 'OK');
    assert.equal(state.kicked, true);
    assert.deepEqual(calls, []);
});

test('a ban during registration is observed again before subscription delivery',async()=>{
 const {service,state,devices}=fixture();
 devices.createWithAdvisoryLock=async()=>{state.device.blocked=true;return{status:'EXISTS',hwidDevice:{blocked:false}};};
 assert.equal(await service.register(state.user,{hwid:'device'},{enabled:false}),'BLOCKED');
});
