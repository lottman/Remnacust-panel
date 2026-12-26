const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Prisma, PrismaClient } = require('@prisma/client');
const { DriverAdapterError } = require('@prisma/driver-adapter-utils');
const { z } = require('zod');
const load = require('./load-typescript.cjs');
const root = path.join(__dirname, '..');
const constants = {
    USERS_STATUS: {
        ACTIVE: 'ACTIVE',
        DISABLED: 'DISABLED',
        EXPIRED: 'EXPIRED',
        LIMITED: 'LIMITED',
        FROZEN: 'FROZEN',
    },
    RESET_PERIODS: {
        NO_RESET: 'NO_RESET',
        DAY: 'DAY',
        WEEK: 'WEEK',
        MONTH: 'MONTH',
        MONTH_ROLLING: 'MONTH_ROLLING',
    },
    getEndpointDetails: () => ({}),
    ERRORS: {
        INTERNAL_SERVER_ERROR: {},
        USER_USERNAME_ALREADY_EXISTS: { code: 'duplicate' },
        USER_SHORT_UUID_ALREADY_EXISTS: { code: 'short-duplicate' },
    },
};
const api = {
    REST_API: { USERS: { CREATE: '/api/users', IMPORT: '/api/users/import' } },
    USERS_ROUTES: {},
};
const { CreateUserCommand } = load(
    path.join(root, 'libs/contract/commands/users/create-user.command.ts'),
    {
        '../../api': api,
        '../../constants': constants,
        './user.response': { UserResponseSchema: z.object({}) },
    },
);
const { ImportUsersCommand } = load(
    path.join(root, 'libs/contract/commands/users/import-users.command.ts'),
    {
        '../../api': api,
        '../../constants': constants,
        './create-user.command': { CreateUserCommand },
    },
);
const secret = process.env.APP_SECRET;
process.env.APP_SECRET = 'remnacust-export-import-test-only-secret';
test.after(() => {
    if (secret === undefined) delete process.env.APP_SECRET;
    else process.env.APP_SECRET = secret;
});
const crypto = load(path.join(root, 'src/common/utils/xera-crypto.ts'));
const { BaseUserEntity } = load(
    path.join(root, 'src/modules/users/entities/base-users.entity.ts'),
    {
        '@common/utils/xera-crypto': crypto,
    },
);
constants.EVENTS = { USER: { MODIFIED: 'user.modified', REVOKED: 'user.revoked' } };
constants.ERRORS.USER_NOT_FOUND = { code: 'not-found' };
constants.ERRORS.REVOKE_USER_SUBSCRIPTION_ERROR = { code: 'rotation-error' };
const mocks = {
    '@common/utils/frozen-user-lifetime': load(
        path.join(root, 'src/common/utils/frozen-user-lifetime.ts'),
    ),
    '@common/utils/user-freeze-schedule': load(
        path.join(root, 'src/common/utils/user-freeze-schedule.ts'),
    ),
    '@common/config/app-config': {},
    '@common/utils/xera-crypto': crypto,
    '@common/types': {
        ok: (value) => ({ isOk: true, response: value }),
        fail: (error) => ({ isOk: false, error }),
    },
    '@common/utils': {
        wrapBigInt: (value) => (value === undefined ? undefined : BigInt(value)),
        wrapBigIntNullable: (value) => (value == null ? value : BigInt(value)),
    },
    '@libs/contracts/constants': constants,
    '@integration-modules/notifications/interfaces': {
        UserEvent: class {
            constructor(value) {
                Object.assign(this, value);
            }
        },
    },
    '@modules/nodes/events/add-user-to-node': { AddUserToNodeEvent: class {} },
    '@modules/nodes/events/add-users-to-node': {},
    '@modules/nodes/events/remove-user-from-node': { RemoveUserFromNodeEvent: class {} },
    '@modules/nodes/events/remove-users-from-node': {},
    '@modules/hwid-user-devices/device-access.service': {},
    '@modules/hwid-user-devices/queries/get-user-devices.query': {},
    '@modules/subscription-domains/subscription-domains.service': {},
    '@modules/user-subscription-request-history/queries/get-user-subscription-request-history': {},
    '@queue/_users': {},
    './dtos': {},
    './entities': { BaseUserEntity },
    './interfaces': {},
    './models': {},
    './repositories/users.repository': {},
};
const { UsersService } = load(path.join(root, 'src/modules/users/users.service.ts'), mocks);
const makeService = () => {
    const instance = Object.create(UsersService.prototype);
    instance.logger = { error() {} };
    return instance;
};
const record = {
    id: 1n,
    username: 'alice',
    shortUuid: 'alice-short',
    vlessUuid: '11111111-1111-4111-8111-111111111111',
    trojanPassword: 'test-trojan-password',
    ssPassword: 'test-ss-password',
    status: 'ACTIVE',
    frozenUntil: null,
    trafficLimitBytes: 0n,
    trafficLimitStrategy: 'NO_RESET',
    expireAt: new Date('2030-01-01T00:00:00Z'),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    hwidDeviceLimit: null,
    tag: null,
    description: null,
    email: null,
    telegramId: null,
};

test('create returns the localized username conflict for errors from the Prisma PostgreSQL adapter', async () => {
    const errors = load(path.join(root, 'libs/contract/constants/errors/errors.ts')).ERRORS;
    const conflict = load(path.join(root, 'src/modules/users/user-create-conflict.ts'), {
        '@libs/contracts/constants': { ERRORS: errors },
    });
    const { UsersService: Service } = load(path.join(root, 'src/modules/users/users.service.ts'), {
        ...mocks,
        '@libs/contracts/constants': { ...constants, ERRORS: errors },
        './user-create-conflict': conflict,
    });
    const service = Object.create(Service.prototype);
    service.logger = { error() {} };
    const dto = {
        username: record.username,
        shortUuid: record.shortUuid,
        vlessUuid: record.vlessUuid,
        trojanPassword: record.trojanPassword,
        ssPassword: record.ssPassword,
        expireAt: record.expireAt,
    };
    for (const [table, constraint, expected] of [
        ['users', { fields: ['username'] }, errors.USER_USERNAME_ALREADY_EXISTS],
        ['users', { index: 'users_username_key' }, errors.USER_USERNAME_ALREADY_EXISTS],
        ['users', { fields: ['short_uuid'] }, errors.USER_SHORT_UUID_ALREADY_EXISTS],
        ['users', { index: 'users_short_uuid_key' }, errors.USER_SHORT_UUID_ALREADY_EXISTS],
        ['other', { fields: ['username'] }, errors.CREATE_USER_ERROR],
        ['users', { fields: ['username', 'short_uuid'] }, errors.CREATE_USER_ERROR],
    ]) {
        const driver = {
            provider: 'postgres',
            adapterName: 'user-create-conflict-fixture',
            queryRaw: async () => {
                throw new DriverAdapterError({
                    kind: 'UniqueConstraintViolation',
                    constraint,
                    table,
                    originalCode: '23505',
                    originalMessage: 'PRIVATE_DETAIL',
                });
            },
            executeRaw: async () => 0,
            dispose: async () => {},
            getConnectionInfo: () => ({ supportsRelationJoins: true }),
        };
        const db = new PrismaClient({ adapter: { ...driver, connect: async () => driver } });
        service.userRepository = {
            create: () => db.users.create({ data: dto }),
        };
        try {
            assert.deepEqual(await service.createUser(dto), { isOk: false, error: expected });
        } finally {
            await db.$disconnect();
        }
    }

    service.userRepository = {
        create: async () => {
            throw new Prisma.PrismaClientKnownRequestError('PRIVATE_DETAIL', {
                code: 'P2002',
                clientVersion: 'test',
                meta: { modelName: 'Users', target: ['username'] },
            });
        },
    };
    assert.deepEqual(await service.createUser(dto), {
        isOk: false,
        error: errors.USER_USERNAME_ALREADY_EXISTS,
    });
});

test('revocation returns the committed keys and schedules delivery without waiting for any node', async () => {
    const service = makeService();
    const calls = [];
    service.generateShortUuid = () => 'new-link-key';
    service.deviceAccess = {
        kickReconciliation: () => calls.push('queued'),
        synchronizeCredentialRotation: () => assert.fail('must not delete on the request path'),
    };
    service.eventBus = { publish: () => assert.fail('must not race a separate add event') };
    service.eventEmitter = { emit: (name) => calls.push(name) };
    service.userRepository = {
        revokeUserSubscription: async (change) => {
            calls.push(change);
            return { ...record, ...change, shortUuid: change.shortUuid ?? record.shortUuid };
        },
    };
    const passwords = await service.revokeUserSubscription(1, { revokeOnlyPasswords: true });
    assert.equal(passwords.isOk, true);
    assert.equal(passwords.response.shortUuid, record.shortUuid);
    assert.equal(calls[0].shortUuid, undefined);
    assert.notEqual(passwords.response.vlessUuid, record.vlessUuid);
    assert.notEqual(passwords.response.trojanPassword, record.trojanPassword);
    assert.notEqual(passwords.response.ssPassword, record.ssPassword);
    assert.deepEqual(calls.slice(1), ['queued', 'user.revoked']);
    const full = await service.revokeUserSubscription(1);
    assert.equal(full.isOk, true);
    assert.equal(full.response.shortUuid, 'new-link-key');
});

test('repeated explicit freeze succeeds after commit and wakes durable access reconciliation', async () => {
    const service = makeService();
    const frozen = {
        ...record,
        status: 'FROZEN',
        frozenUntil: new Date('2031-01-01T00:00:00Z'),
        frozenAt: new Date(),
        activeInternalSquads: [],
    };
    service.userRepository = {
        findUniqueByCriteria: async () => frozen,
        update: async () => frozen,
    };
    service.eventBus = { publish() {} };
    service.eventEmitter = { emit() {} };
    let attempts = 0;
    service.deviceAccess = {
        kickReconciliation: () => {
            attempts++;
        },
    };
    assert.equal((await service.updateUser({ id: 1, status: 'FROZEN' })).isOk, true);
    assert.equal((await service.updateUser({ id: 1, status: 'FROZEN' })).isOk, true);
    assert.equal(attempts, 2);
});

test('updating client credentials writes a valid UUID and upstream-compatible passwords', async () => {
    const service = makeService();
    let written;
    const errors = [];
    service.logger = { error: (value) => errors.push(value) };
    service.userRepository = {
        findUniqueByCriteria: async () => ({ ...record, activeInternalSquads: [] }),
        update: async (value) => {
            written = value;
            return {
                ...record,
                ...Object.fromEntries(
                    Object.entries(value).filter(([, field]) => field !== undefined),
                ),
            };
        },
    };
    service.eventEmitter = { emit() {} };
    const changed = {
        id: 1,
        vlessUuid: '22222222-2222-4222-8222-222222222222',
        trojanPassword: 'changed-trojan',
        ssPassword: 'changed-shadowsocks',
    };
    const result = await service.updateUser(changed);
    assert.equal(result.isOk, true, errors.map(String).join('\n'));
    for (const field of ['vlessUuid', 'trojanPassword', 'ssPassword']) {
        assert.equal(written[field], changed[field]);
        assert.equal(crypto.isXeraEnvelope(written[field]), false);
    }
});

test('our encrypted user export is accepted by the import contract and preserves usable credentials', async () => {
    const service = makeService();
    const encrypted = { ...record };
    for (const key of ['vlessUuid', 'trojanPassword', 'ssPassword'])
        encrypted[key] = crypto.encryptSecret(record[key]);
    service.userRepository = {
        exportUsersWithSquadNames: async () => ({
            users: [encrypted],
            squadNamesByUserId: new Map([['1', ['Premium']]]),
            squadUuidsByUserId: new Map(),
        }),
    };
    const exported = await service.exportUsers();
    assert.equal(exported.isOk, true);
    const payload = ImportUsersCommand.RequestBodySchema.parse(
        JSON.parse(JSON.stringify({ users: exported.response })),
    );
    for (const key of ['vlessUuid', 'trojanPassword', 'ssPassword'])
        assert.equal(payload.users[0][key], record[key]);
    assert.deepEqual(payload.users[0].activeInternalSquads, ['Premium']);
    assert.equal(payload.users[0].hwidDeviceLimit, null);
    assert.equal(payload.users[0].expireAt, '2030-01-01T00:00:00.000Z');
});

test('squad exports use the user ID index and exclude unrelated and unassigned accounts', async () => {
    const service = makeService();
    service.userRepository = {
        exportUsersWithSquadNames: async () => ({
            users: [record, { ...record, id: 2n, username: 'bob' }, { ...record, id: 3n, username: 'eve' }],
            squadNamesByUserId: new Map(),
            squadUuidsByUserId: new Map([['1', ['first', 'second']], ['2', ['second']]]),
        }),
    };
    const names = async squad => (await service.exportUsers(squad)).response.map(user => user.username);
    assert.deepEqual(await names('first'), [record.username]);
    assert.deepEqual(await names('second'), [record.username, 'bob']);
    assert.deepEqual(await names('empty'), []);
    assert.deepEqual(await names(), [record.username, 'bob', 'eve']);
});

test('minimal imports remain accepted; invalid protocol credentials and negative quota are rejected', () => {
    const minimal = { username: 'alice', expireAt: '2030-01-01T00:00:00Z' };
    assert.equal(
        ImportUsersCommand.RequestBodySchema.safeParse({ users: [minimal] }).success,
        true,
    );
    assert.equal(
        ImportUsersCommand.RequestBodySchema.safeParse({
            users: [{ ...minimal, vlessUuid: 'xera1:encrypted-key' }],
        }).success,
        false,
    );
    assert.equal(
        ImportUsersCommand.RequestBodySchema.safeParse({
            users: [{ ...minimal, trafficLimitBytes: -1 }],
        }).success,
        false,
    );
});

test('squad names resolve to destination UUIDs and the additional squad is always included', async () => {
    const service = makeService();
    const assigned = '22222222-2222-4222-8222-222222222222';
    const extra = '33333333-3333-4333-8333-333333333333';
    let created;
    service.userRepository = { getSquadUuidsByNames: async () => new Map([['Premium', assigned]]) };
    service.createUser = async (body) => {
        created = body;
        return { isOk: true };
    };
    const body = ImportUsersCommand.RequestBodySchema.parse({
        users: [
            {
                username: 'alice',
                expireAt: '2030-01-01T00:00:00Z',
                activeInternalSquads: ['Premium', 'Missing'],
                hwidDeviceLimit: null,
            },
        ],
        defaultInternalSquadUuid: extra,
    });
    const result = await service.importUsers(body);
    assert.equal(result.response.created, 1);
    assert.deepEqual(created.activeInternalSquads, [assigned, extra]);
    assert.equal(created.expireAt instanceof Date, true);
    assert.equal(created.hwidDeviceLimit, undefined);
});

test('a missing expiry is reported for that record without discarding valid users', async () => {
    const service = makeService();
    service.userRepository = { getSquadUuidsByNames: async () => new Map() };
    service.createUser = async () => ({ isOk: true });
    const body = ImportUsersCommand.RequestBodySchema.parse({
        users: [
            { username: 'alice', expireAt: null },
            { username: 'bob', expireAt: '2030-01-01T00:00:00Z' },
        ],
    });
    const result = await service.importUsers(body);
    assert.equal(result.response.created, 1);
    assert.equal(result.response.failed, 1);
    assert.equal(result.response.errors[0].username, 'alice');
});

test('expired subscriptions can be frozen without granting time or accepting a date change', async () => {
    for (const status of ['ACTIVE', 'EXPIRED', 'DISABLED']) {
        const service = makeService();
        let written;
        service.userRepository = {
            findUniqueByCriteria: async () => ({ ...record, status, expireAt: new Date(0) }),
            update: async (value) => {
                written = value;
                return { ...record, ...value, status: 'FROZEN', frozenAt: new Date() };
            },
        };
        service.eventBus = { publish() {} };
        service.eventEmitter = { emit() {} };
        service.deviceAccess = { kickReconciliation() {} };
        const result = await service.updateUser({
            id: 1,
            status: 'FROZEN',
            frozenUntil: new Date('2031-01-01T00:00:00Z'),
            expireAt: new Date('2099-01-01'),
        });
        assert.equal(result.isOk, true);
        assert.equal(written.expireAt, undefined);
    }
});

test('freeze ignores stale client expiry and preserves the database pause clock', async () => {
    const service = makeService();
    const current = { ...record, activeInternalSquads: [] };
    const paused = {
        ...current,
        status: 'FROZEN',
        frozenUntil: new Date('2031-01-01T00:00:00Z'),
        frozenAt: new Date('2026-11-12T12:00:00Z'),
    };
    let saved;
    service.userRepository = {
        findUniqueByCriteria: async () => current,
        update: async (data) => {
            saved = data;
            return paused;
        },
    };
    let kicks = 0;
    service.deviceAccess = {
        kickReconciliation: () => {
            kicks++;
        },
    };
    service.eventBus = { publish() {} };
    service.eventEmitter = { emit() {} };
    const result = await service.updateUser({
        id: 1,
        status: 'FROZEN',
        frozenUntil: new Date('2031-01-01T00:00:00Z'),
        expireAt: new Date('2099-01-01T00:00:00Z'),
    });
    assert.equal(result.isOk, true);
    assert.equal(saved.expireAt, undefined);
    assert.equal(result.response.frozenAt, paused.frozenAt);
    assert.equal(result.response.expireAt, current.expireAt);
    assert.equal(kicks, 1);
});

test('failed database update remains an error and never wakes node reconciliation', async () => {
    const service = makeService();
    service.userRepository = {
        findUniqueByCriteria: async () => ({ ...record, activeInternalSquads: [] }),
        update: async () => {
            throw Error('transaction rollback');
        },
    };
    service.deviceAccess = {
        kickReconciliation() {
            throw Error('must not synchronize a rollback');
        },
    };
    assert.equal(
        (
            await service.updateUser({
                id: 1,
                status: 'FROZEN',
                frozenUntil: new Date('2031-01-01T00:00:00Z'),
            })
        ).isOk,
        false,
    );
});

for (const [method, before, after] of [
    ['disableUser', 'ACTIVE', 'DISABLED'],
    ['enableUser', 'FROZEN', 'ACTIVE'],
    ['enableUser', 'EXPIRED', 'EXPIRED'],
]) {
    test(
        method + ' returns committed ' + after + ' without waiting for an offline node',
        async () => {
            const service = makeService();
            let written = 0,
                kicks = 0;
            const state = { ...record, status: after };
            service.userRepository = {
                getPartialUserByUniqueFields: async () => ({ ...record, status: before }),
                updateUserStatus: async () => {
                    written++;
                    return true;
                },
                findUniqueByCriteria: async () => state,
            };
            service.deviceAccess = {
                kickReconciliation: () => {
                    kicks++;
                },
                synchronizeUserStatus: () => {
                    throw Error('request must not depend on node availability');
                },
            };
            service.eventBus = { publish() {} };
            service.eventEmitter = { emit() {} };
            const result = await service[method](1);
            assert.equal(result.isOk, true);
            assert.equal(result.response.status, after);
            assert.equal(written, 1);
            assert.equal(kicks, 1);
        },
    );
}

test('import retains a scheduled freeze deadline and saved lifetime', async () => {
    const service = makeService();
    service.userRepository = { getSquadUuidsByNames: async () => new Map() };
    let created;
    service.createUser = async (body) => {
        created = body;
        return { isOk: true };
    };
    const deadline = '2031-01-01T00:00:00Z';
    const request = ImportUsersCommand.RequestBodySchema.parse({
        users: [
            {
                username: 'frozen_import',
                status: 'FROZEN',
                frozenUntil: deadline,
                frozenRemainingMs: 172800000,
                expireAt: '2035-01-01T00:00:00Z',
            },
        ],
    });
    const result = await service.importUsers(request);
    assert.equal(result.response.created, 1);
    assert.equal(created.frozenUntil.toISOString(), new Date(deadline).toISOString());
    assert.ok(Math.abs(+created.expireAt - Date.now() - 172800000) < 1000);
});
