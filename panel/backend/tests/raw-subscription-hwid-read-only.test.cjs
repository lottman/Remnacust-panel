const assert = require('node:assert/strict');
const { test } = require('node:test');
const { source } = require('./upstream-filter-fixture.cjs');

const constants = require('../libs/contract/build/backend/constants');
const { ERRORS, EVENTS } = constants;
const ok = (response) => ({ isOk: true, response });
const fail = (error) => ({ isOk: false, ...error });

class UserQuery {}
class SettingsQuery {}
class HostsQuery {}
class DeviceQuery {
    constructor(hwid, userId) {
        Object.assign(this, { hwid, userId });
    }
}
class DeviceCountQuery {
    constructor(userId) {
        this.userId = userId;
    }
}
class CreateDeviceCommand {
    constructor(device, limit) {
        Object.assign(this, { device, limit });
    }
}
class Model {
    constructor(data) {
        Object.assign(this, data);
    }
}

const credentials = { vlessUuid: 'fixture-personal-key' };
const { DeviceAccessService } = source('modules/hwid-user-devices/device-access.service.ts', {
    '@common/utils/device-identity': {
        deviceCredentials: () => credentials,
        deviceLinkToken: () => 'fixture-link',
    },
    './entities/hwid-user-device.entity': { HwidUserDeviceEntity: Model },
});
const { SubscriptionService } = source('modules/subscription/subscription.service.ts', {
    '@libs/contracts/constants': constants,
    '@common/types': { ok, fail },
    '../../common/utils/geofile-request-context': {
        domainGeofilesEnabled: () => true,
        currentGeofileOrigin: () => 'https://fixture.example.test',
    },
    '@common/utils/bytes/pretty-bytes.util': { prettyBytesUtil: String },
    '@common/utils/frozen-user-lifetime': { effectiveUserExpiry: (user) => user.expireAt },
    '@common/utils/templates/is-text-remark': { isTextRemark: () => true },
    '@common/utils/templates/replace-templates-values': {
        TemplateEngine: { formatWithUser: (text) => text },
    },
    '@integration-modules/notifications/interfaces': { UserHwidDeviceEvent: Model },
    '@modules/hosts/utils/host-traffic-limit': {
        isHostTrafficLimited: () => false,
        isHostTrafficPaused: () => false,
    },
    '@modules/hwid-user-devices/commands/create-with-advisory-lock': {
        CreateWithAdvisoryLockCommand: CreateDeviceCommand,
    },
    '@modules/hwid-user-devices/entities/hwid-user-device.entity': { HwidUserDeviceEntity: Model },
    '@modules/hwid-user-devices/queries/check-hwid-exists/check-hwid-exists.query': {
        CheckHwidExistsQuery: DeviceQuery,
    },
    '@modules/hwid-user-devices/queries/count-users-devices/count-users-devices.query': {
        CountUsersDevicesQuery: DeviceCountQuery,
    },
    '@modules/subscription-settings/queries/get-cached-subscrtipion-settings': {
        GetCachedSubscriptionSettingsQuery: SettingsQuery,
    },
    '@modules/users/models': { GetFullUserResponseModel: Model },
    '@modules/users/queries/get-user-by-unique-field': { GetUserByUniqueFieldQuery: UserQuery },
    '../hosts/queries/get-hosts-for-user': { GetHostsForUserQuery: HostsQuery },
    './models': { RawSubscriptionWithHostsResponse: Model, SubscriptionWithConfigResponse: Model },
    './utils/compose-status-hwid-remarks': {
        composeStatusAndHwidRemarks: (_, __, remarks) => remarks,
    },
});

function fixture({
    personal = false,
    limits = true,
    limit = 2,
    existing = [],
    registration = true,
} = {}) {
    const hwidHeaders = {
        hwid: 'fixture-device',
        platform: 'fixture-os',
        userAgent: 'fixture-client',
    };
    const user = {
        id: 1n,
        shortUuid: 'fixture',
        status: 'ACTIVE',
        expireAt: new Date(Date.now() + 86400000),
        vlessUuid: 'fixture-shared-key',
        hwidDeviceLimit: limit,
        userTraffic: { usedTrafficBytes: 0n, lifetimeUsedTrafficBytes: 0n },
        trafficLimitBytes: 0n,
    };
    const settings = {
        hwidSettings: { enabled: limits, fallbackDeviceLimit: 2 },
        customRemarks: {},
    };
    const devices = new Map(existing.map((device) => [device.hwid, device]));
    const writes = [];
    const renders = [];
    const describesDevice = async (hwid, userId) => {
        assert.equal(userId, user.id);
        const device = devices.get(hwid);
        return { exists: !!device, blocked: device?.blocked ?? false };
    };
    const createDevice = async (device, max) => {
        assert.equal(device.userId, user.id);
        writes.push('create');
        const prior = devices.get(device.hwid);
        if (prior) return { status: 'EXISTS', hwidDevice: prior };
        if (!registration) return { status: 'REGISTRATION_BLOCKED', hwidDevice: null };
        if (devices.size >= max) return { status: 'LIMIT_REACHED', hwidDevice: null };
        devices.set(device.hwid, device);
        return { status: 'CREATED', hwidDevice: device };
    };
    const access = new DeviceAccessService(
        { getOrThrow: () => 'fixture-secret' },
        {
            registrationAllowed: async () => registration,
            checkHwidExists: describesDevice,
            createWithAdvisoryLock: createDevice,
            claimDeviceReconciliation: async () => [],
        },
    );
    Object.defineProperty(access, 'enabled', { value: personal });
    access.kickReconciliation = () => writes.push('reconcile');
    const service = Object.assign(Object.create(SubscriptionService.prototype), {
        logger: {
            error(error) {
                throw error;
            },
        },
        deviceAccess: access,
        queryBus: {
            async execute(query) {
                if (query instanceof UserQuery) return ok(user);
                if (query instanceof SettingsQuery) return settings;
                if (query instanceof HostsQuery) return ok([{ uuid: 'fixture-host' }]);
                if (query instanceof DeviceQuery)
                    return ok(await describesDevice(query.hwid, query.userId));
                assert(query instanceof DeviceCountQuery);
                assert.equal(query.userId, user.id);
                return ok(devices.size);
            },
        },
        commandBus: {
            async execute(command) {
                assert(command instanceof CreateDeviceCommand);
                return ok(await createDevice(command.device, command.limit));
            },
        },
        eventEmitter: {
            emit(event) {
                assert.equal(event, EVENTS.USER_HWID_DEVICES.ADDED);
                writes.push('event');
            },
        },
        usersQueuesService: { checkAndUpsertHwidDevice: async () => writes.push('upsert') },
        applyMaybeExternalSquadOverrides: async () => ({ subscriptionSettings: settings }),
        getUserProfileHeadersInfo: () => ({}),
        updateAndReportSubscriptionRequest: async () => {},
        renderTemplatesService: {
            async generateRawSubscription({ user: renderUser, hosts }) {
                renders.push(renderUser.hostIdentityContext);
                return hosts;
            },
        },
        renderSubscription: async ({ user: renderUser }) => ({
            subscription: renderUser.vlessUuid,
            contentType: 'text/plain',
        }),
    });
    return {
        user,
        devices,
        writes,
        renders,
        raw: () =>
            service.getRawSubscriptionByShortUuid(
                user.shortUuid,
                false,
                hwidHeaders,
                'fixture-client',
            ),
        public: () =>
            service.getSubscriptionByShortUuid(
                { matchedResponseType: 'XRAY_BASE64', hwidHeaders, subscriptionSettings: settings },
                user.shortUuid,
            ),
    };
}

test('raw renders a known personal device without persisting HWID state', async () => {
    const f = fixture({ personal: true, existing: [{ hwid: 'fixture-device' }] });
    const result = await f.raw();
    assert.deepEqual(f.writes, []);
    assert.equal(result.isOk, true);
    assert.equal(result.response.user.vlessUuid, credentials.vlessUuid);
    assert.equal(result.response.headers['x-hwid-active'], 'true');
    assert.equal(result.response.resolvedProxyConfigs.length, 1);
    assert.deepEqual(f.renders, [
        { hwid: 'fixture-device', parentVlessUuid: f.user.vlessUuid, preview: true },
    ]);
    assert.equal(f.user.hostIdentityContext, undefined);
});

test('raw never enrolls an unknown device and withholds unenrolled personal credentials', async () => {
    for (const limits of [true, false]) {
        const f = fixture({ personal: true, limits });
        const result = await f.raw();
        assert.deepEqual(f.writes, []);
        assert.equal(result.isOk, true);
        assert.equal(result.response.convertedUserInfo.hwidCheckup.subscriptionAllowed, false);
        assert.equal(result.response.user.vlessUuid, '');
        assert.deepEqual(result.response.resolvedProxyConfigs, []);
        assert.equal(f.devices.size, 0);
    }
});

test('raw evaluates legacy HWID limits without creating or updating devices', async () => {
    for (const options of [{ limit: null }, { limit: 0 }, { limits: false }]) {
        const f = fixture(options);
        const result = await f.raw();
        assert.equal(result.isOk, true);
        assert.equal(result.response.resolvedProxyConfigs.length, 1);
        assert.deepEqual(f.writes, []);
        assert.equal(f.devices.size, 0);
    }
    const full = fixture({ limit: 1, existing: [{ hwid: 'other-device' }] });
    const result = await full.raw();
    assert.deepEqual(full.writes, []);
    assert.equal(result.isOk, true);
    assert.equal(result.response.headers['x-hwid-max-devices-reached'], 'true');
    assert.equal(result.response.user.vlessUuid, '');
    assert.deepEqual(result.response.resolvedProxyConfigs, []);
});

test('raw preserves device block and registration policy without metadata writes', async () => {
    const blocked = fixture({
        personal: true,
        existing: [{ hwid: 'fixture-device', blocked: true }],
    });
    const result = await blocked.raw();
    assert.deepEqual(blocked.writes, []);
    assert.equal(result.isOk, true);
    assert.equal(result.response.headers['x-hwid-blocked'], 'true');
    assert.equal(result.response.user.vlessUuid, '');
    const closed = fixture({ registration: false });
    assert.deepEqual(await closed.raw(), fail(ERRORS.FORBIDDEN));
    assert.deepEqual(closed.writes, []);
});

test('public subscriptions still enroll devices and update their metadata', async () => {
    for (const personal of [false, true]) {
        const f = fixture({ personal });
        const result = await f.public();
        assert.equal(result.body, personal ? credentials.vlessUuid : f.user.vlessUuid);
        assert.equal(f.devices.get('fixture-device')?.platform, 'fixture-os');
        assert.deepEqual(
            f.writes,
            personal ? ['create', 'reconcile', 'upsert'] : ['create', 'event'],
        );
        f.writes.length = 0;
        assert.equal((await f.public()).body, result.body);
        assert.deepEqual(f.writes, personal ? ['create', 'upsert'] : ['upsert']);
    }
});
