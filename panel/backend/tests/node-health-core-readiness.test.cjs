const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const load = require('./load-typescript.cjs');

const processor = path.join(
    __dirname,
    '../src/queue/_nodes/processors/node-health-check.processor.ts',
);
const mocks = {};
for (const match of fs.readFileSync(processor, 'utf8').matchAll(/from '([^']+)'/g))
    if (match[1].startsWith('@') || match[1].startsWith('.')) mocks[match[1]] = {};

const { CACHE_KEYS_TTL } = load(
    path.join(__dirname, '../libs/contract/constants/cache-keys/cache-keys.constants.ts'),
);

class UpdateNodeCommand {
    constructor(value, expectedControlRevision) {
        this.value = value;
        this.expectedControlRevision = expectedControlRevision;
    }
}
class GetNodeByUuidQuery {
    constructor(uuid) {
        this.uuid = uuid;
    }
}
const keys = Object.fromEntries(
    [
        'NODE_SYSTEM_INFO',
        'NODE_SYSTEM_STATS',
        'NODE_USERS_ONLINE',
        'NODE_XRAY_UPTIME',
        'NODE_TELEMETRY_SNAPSHOT',
        'NODE_VERSIONS',
    ].map((name) => [name, (uuid) => `${name}:${uuid}`]),
);
mocks['@libs/contracts/models/node-system.schema'] = load(
    path.join(__dirname, '../libs/contract/models/node-system.schema.ts'),
);
const { NodeHealthCheckQueueProcessor } = load(processor, {
    ...mocks,
    'node:timers/promises': { setTimeout: async (delay) => assert.equal(delay, 1000) },
    '@nestjs/common': {
        Logger: class {
            log() {}
            warn() {}
            error() {}
            debug() {}
        },
    },
    '@nestjs/bullmq': { Processor: () => (value) => value, WorkerHost: class {} },
    '@contract/constants': { ERRORS: { NODE_ERROR_500_WITH_MSG: { code: 'N002' } } },
    '@common/axios/profile-traffic.schema': {
        nodeBindingTrafficKey: (uuid) => `binding:${uuid}`,
        parseProfileTraffic: () => null,
    },
    '@common/host-policy/sync-host-policy-for-start': {
        hostPolicyRetryKey: (uuid) => `retry:${uuid}`,
    },
    '@libs/contracts/constants': {
        CACHE_KEYS: keys,
        CACHE_KEYS_TTL,
        EVENTS: { NODE: { CONNECTION_LOST: 'lost', CONNECTION_RESTORED: 'restored' } },
    },
    '@modules/nodes/commands/update-node': { UpdateNodeCommand },
    '@modules/nodes/queries/get-node-by-uuid': { GetNodeByUuidQuery },
    '@integration-modules/notifications/interfaces': { NodeEvent: class {} },
    '@queue/queue.enum': { QUEUES_NAMES: { NODES: { HEALTH_CHECK: 'health' } } },
    '../constants/nodes-job-name.constant': { NODES_JOB_NAMES: { NODE_HEALTH_CHECK: 'health' } },
});

function fixture({
    code = 'N002',
    connected = false,
    cachedCore,
    retryAt,
    validStats = false,
    faults = {},
} = {}) {
    const nodeUuid = '00000000-0000-4000-8000-000000000001';
    const state = { uuid: nodeUuid, isConnected: connected };
    const writes = [],
        records = [],
        deleted = [],
        events = [],
        starts = [],
        observations = [],
        cacheWrites = [];
    const liveKeys = ['NODE_SYSTEM_STATS', 'NODE_XRAY_UPTIME', 'NODE_USERS_ONLINE'].map((name) =>
        keys[name](nodeUuid),
    );
    const cache = new Map(liveKeys.map((key, index) => [key, { stale: index + 1 }]));
    const retryKey = `retry:${nodeUuid}`;
    if (retryAt !== undefined) cache.set(retryKey, retryAt);
    const calls = { stats: 0, health: 0, delMany: 0, record: 0, start: 0 };
    const trace = [],
        warnings = [],
        errors = [];
    const worker = new NodeHealthCheckQueueProcessor(
        {
            execute: async (command) => {
                assert(command instanceof UpdateNodeCommand);
                if (
                    command.expectedControlRevision !== undefined &&
                    state.controlRevision !== command.expectedControlRevision
                )
                    return { isOk: false, code: 'A266' };
                trace.push('persist');
                writes.push({ ...command.value });
                Object.assign(state, command.value);
                return { isOk: true, response: { ...state } };
            },
        },
        { emitAsync: async (event) => events.push(event) },
        {
            getSystemStats: async (options) => {
                assert.equal(options.uuid, nodeUuid);
                calls.stats++;
                return validStats
                    ? { isOk: true, response: { xrayInfo: { uptime: 120 }, system: null } }
                    : { isOk: false, code, message: 'Core telemetry unavailable' };
            },
            getNodeHealth: async (options) => {
                assert.equal(options.uuid, nodeUuid);
                calls.health++;
                return {
                    isOk: true,
                    response: {
                        isAlive: true,
                        ...(cachedCore === undefined
                            ? {}
                            : { xrayInternalStatusCached: cachedCore }),
                    },
                };
            },
        },
        {
            startNode: async (value) => {
                trace.push('start');
                calls.start++;
                if (faults.start) throw new Error('Fixture start queue unavailable');
                starts.push(value);
            },
        },
        {
            observeNodeHealth: async (_uuid, _revision, _at, attempt, healthy) =>
                healthy ? 0 : attempt,
            setMany: async (entries) => {
                cacheWrites.push(...entries);
                for (const entry of entries) cache.set(entry.key, entry.value);
            },
            setManyFenced: async (key, epoch, entries) => {
                const previous = cache.get(key);
                if (previous != null && BigInt(previous) > BigInt(epoch)) return false;
                cache.set(key, epoch);
                cacheWrites.push(...entries);
                for (const entry of entries) cache.set(entry.key, entry.value);
                return true;
            },
            delMany: async (entries) => {
                trace.push('delMany');
                calls.delMany++;
                if (faults.delMany) throw new Error('Fixture cache unavailable');
                deleted.push(...entries);
                for (const key of entries) cache.delete(key);
            },
            get: async (key) => cache.get(key) ?? null,
            getString: async () => null,
            observeNodeIncident: async (_uuid, _at, good, muted, previouslyConnected) => {
                trace.push(good ? 'healthy' : 'unhealthy');
                observations.push({ good, muted, previouslyConnected });
                if (muted) return 0;
                if (good && !previouslyConnected) return 2;
                if (!good && previouslyConnected) return 1;
                return 0;
            },
            acknowledgeNodeIncident: async () => {},
        },
        {
            record: async (value) => {
                trace.push('record');
                calls.record++;
                if (faults.record) throw new Error('Fixture health log unavailable');
                records.push(value);
            },
        },
        {
            execute: async (query) => {
                assert(query instanceof GetNodeByUuidQuery);
                return { isOk: true, response: { ...state, isDisabled: false } };
            },
        },
    );
    worker.logger.warn = (...values) => warnings.push(values.map(String).join(' '));
    worker.logger.error = (...values) => errors.push(values.map(String).join(' '));
    const job = {
        timestamp: Date.now(),
        data: {
            nodeUuid,
            isConnected: connected,
            connectionOpts: { address: '127.0.0.1', port: 2222, proxyUrl: null },
        },
    };
    return {
        worker,
        job,
        nodeUuid,
        state,
        writes,
        records,
        deleted,
        events,
        starts,
        observations,
        cacheWrites,
        cache,
        liveKeys,
        retryKey,
        calls,
        trace,
        warnings,
        errors,
    };
}

async function poll(f) {
    await f.worker.process(f.job);
    assert.equal(
        f.records.some((record) => record.status === 'error'),
        false,
    );
    assert(f.calls.stats > 0);
}

test('temporary reset contention followed by fresh stats never clears live telemetry or restarts Core', async () => {
    const f = fixture({ code: 'NODE_HTTP_503', connected: true, cachedCore: false });
    const unavailable = f.worker.axios.getSystemStats;
    let attempts = 0;
    f.worker.axios.getSystemStats = async (options) =>
        ++attempts === 1
            ? unavailable(options)
            : { isOk: true, response: { xrayInfo: { uptime: 4326 }, system: null } };
    await poll(f);
    assert.equal(f.state.isConnected, true);
    assert.equal(
        f.writes.some((row) => row.isConnected === false),
        false,
    );
    assert.deepEqual(f.deleted, []);
    assert.deepEqual(f.starts, []);
    assert.equal(f.events.includes('lost'), false);
    assert.equal(f.cache.get(keys.NODE_XRAY_UPTIME(f.nodeUuid)), 4326);
    assert(f.records.some((record) => record.status === 'ok' && record.attempt === 2));
    assert.equal(attempts, 2);
});

test('a live Core that briefly refuses stats gets a second poll in the same job', async () => {
    const f = fixture({ code: 'NODE_HTTP_503', connected: true, cachedCore: true });
    const unavailable = f.worker.axios.getSystemStats;
    let attempts = 0;
    f.worker.axios.getSystemStats = async (options) =>
        ++attempts === 1
            ? unavailable(options)
            : { isOk: true, response: { xrayInfo: { uptime: 4326 }, system: null } };
    await poll(f);
    assert.equal(attempts, 2);
    assert.equal(f.cache.get(keys.NODE_XRAY_UPTIME(f.nodeUuid)), 4326);
    assert(f.records.some((record) => record.status === 'ok' && record.attempt === 2));
    assert.deepEqual(f.deleted, []);
    assert.deepEqual(f.starts, []);
});

test('health refresh rediscovers missing versions without queuing a node restart', async () => {
    const f = fixture({ connected: true, validStats: true });
    const revision = '00000000-0000-4000-8000-000000000002';
    f.state.controlRevision = revision;
    f.job.data.controlRevision = revision;
    f.job.data.ipScanAt = Date.now();
    f.worker.rawCacheService.set = async (key, value) => f.cache.set(key, value);
    f.worker.axios.getSystemStats = async () => ({
        isOk: true,
        response: { xrayInfo: { uptime: 120 }, system: { stats: null } },
    });
    f.worker.axios.getNodeHealth = async () => {
        f.calls.health++;
        return { isOk: true, response: { nodeVersion: '1.1.46', xrayVersion: '1.1.25' } };
    };
    await f.worker.process(f.job);
    assert.deepEqual(f.cache.get(keys.NODE_VERSIONS(f.nodeUuid)), { node: '1.1.46', xray: '1.1.25' });
    await f.worker.process({ ...f.job, timestamp: f.job.timestamp + 10000 });
    assert.equal(f.calls.health, 1);
    assert.deepEqual(f.starts, []);
});

test('one missed ten-second poll keeps the last snapshot without extending its expiry', async () => {
    const f = fixture({ code: 'NODE_HTTP_503', connected: true, cachedCore: true });
    const revision = '00000000-0000-4000-8000-000000000002';
    f.state.controlRevision = revision;
    f.job.data.controlRevision = revision;
    f.job.data.ipScanAt = Date.now();

    let age = 0;
    const expires = new Map();
    const cache = f.worker.rawCacheService;
    const setManyFenced = cache.setManyFenced.bind(cache);
    cache.setManyFenced = async (key, epoch, entries) => {
        if (!(await setManyFenced(key, epoch, entries))) return false;
        for (const entry of entries) expires.set(entry.key, age + entry.ttlSeconds * 1000);
        return true;
    };
    cache.createPipeline = () => {
        const requested = [];
        return {
            get(key) {
                requested.push(key);
            },
            async exec() {
                return requested.map((key) => [
                    null,
                    f.cache.has(key) && (expires.get(key) ?? Infinity) > age
                        ? JSON.stringify(f.cache.get(key))
                        : null,
                ]);
            },
        };
    };
    const { NodesSystemCacheService } = load(
        path.join(__dirname, '../src/modules/nodes/nodes-system-cache.service.ts'),
        {
            '@contract/models': require('../libs/contract/build/backend/models'),
            '@contract/constants': { CACHE_KEYS: keys },
            '@common/raw-cache': {},
        },
    );
    const service = new NodesSystemCacheService(cache);
    f.cache.set(keys.NODE_SYSTEM_INFO(f.nodeUuid), { cpus: 2 });
    f.cache.delete(keys.NODE_USERS_ONLINE(f.nodeUuid));
    const unavailable = f.worker.axios.getSystemStats;
    f.worker.axios.getSystemStats = () =>
        age === 0 || age === 31_000
            ? Promise.resolve({
                  isOk: true,
                  response: {
                      xrayInfo: { uptime: 350 + age / 1000 },
                      system: { stats: { memoryUsed: 20, memoryFree: 80, loadAvg: [1, 1, 1] } },
                  },
              })
            : unavailable({ uuid: f.nodeUuid });
    const queuedAt = f.job.timestamp;
    const check = () => f.worker.process({ ...f.job, timestamp: queuedAt + age });
    await check();
    const initial = await service.getOne(f.nodeUuid);
    assert.equal(initial.xrayUptime, 350);
    assert.equal(initial.system.stats.memoryUsed, 20);

    age = 10_000;
    await check();
    age = 20_000;
    assert.deepEqual(await service.getOne(f.nodeUuid), initial);
    age = 30_000;
    const expired = await service.getOne(f.nodeUuid);
    assert.equal(expired.xrayUptime, 0);
    assert.equal(expired.system, null);
    assert.equal(f.state.isConnected, true);
    assert.deepEqual(f.deleted, []);
    assert.deepEqual(f.starts, []);

    age = 31_000;
    await check();
    assert.equal((await service.getOne(f.nodeUuid)).xrayUptime, 381);
});

test('confirmed management contention across both checks preserves telemetry and does not enqueue a start', async () => {
    for (const connected of [true, false]) {
        const f = fixture({ code: 'NODE_HTTP_503', connected, cachedCore: false });
        const health = f.worker.axios.getNodeHealth;
        f.worker.axios.getNodeHealth = async (options) => {
            const result = await health(options);
            return { ...result, response: { ...result.response, coreManagementBusy: true } };
        };
        await poll(f);
        assert.equal(f.state.isConnected, connected);
        assert.equal(
            f.writes.some((row) => typeof row.isConnected === 'boolean'),
            false,
        );
        assert.deepEqual(f.deleted, []);
        assert.deepEqual(f.starts, []);
        assert(f.records.some((record) => record.status === 'retry'));
    }
});

test('busy route admission during the contention retry leaves the node untouched', async () => {
    const f = fixture({ code: 'NODE_HTTP_503', connected: true, cachedCore: false });
    const unavailable = f.worker.axios.getSystemStats;
    let attempts = 0;
    f.worker.axios.getSystemStats = async (options) =>
        ++attempts === 1 ? unavailable(options) : { isOk: false, code: 'NODE_ROUTE_BUSY' };
    await f.worker.process(f.job);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.deleted, []);
    assert.deepEqual(f.starts, []);
    assert.equal(attempts, 2);
});

test('a committed control revision change rejects successful stats from the older contention poll', async () => {
    const f = fixture({ code: 'NODE_HTTP_503', connected: true, cachedCore: false });
    const previous = '00000000-0000-4000-8000-000000000002';
    const current = '00000000-0000-4000-8000-000000000003';
    f.state.controlRevision = previous;
    f.job.data.controlRevision = previous;
    const before = [...f.cache.entries()];
    const unavailable = f.worker.axios.getSystemStats;
    let attempts = 0;
    f.worker.axios.getSystemStats = async (options) => {
        if (++attempts === 1) return unavailable(options);
        f.state.controlRevision = current;
        return { isOk: true, response: { xrayInfo: { uptime: 4326 }, system: null } };
    };
    await f.worker.process(f.job);
    assert.equal(f.state.controlRevision, current);
    assert.deepEqual(f.writes, []);
    assert.deepEqual(f.deleted, []);
    assert.deepEqual(f.starts, []);
    assert.deepEqual([...f.cache.entries()], before);
    assert.equal(attempts, 2);
});

test('fresh telemetry does not overwrite a policy warning committed during the poll', async () => {
    const f = fixture({ connected: true, validStats: true });
    f.state.controlRevision = '00000000-0000-4000-8000-000000000002';
    f.job.data.controlRevision = f.state.controlRevision;
    f.state.lastStatusMessage = '[NODE_CORE_NOT_READY]';
    const stats = f.worker.axios.getSystemStats;
    f.worker.axios.getSystemStats = async (options) => {
        f.state.lastStatusMessage = '[HOST_POLICY_PENDING]';
        return stats(options);
    };
    await poll(f);
    assert.equal(f.state.lastStatusMessage, '[HOST_POLICY_PENDING]');
    assert.equal(f.state.isConnected, true);
    assert(f.writes.every((row) => !Object.hasOwn(row, 'lastStatusMessage')));
});

function assertNoHealthyTelemetry(f) {
    assert.equal(
        f.records.some((record) => record.status === 'ok' || record.metrics != null),
        false,
    );
    assert.deepEqual(f.cacheWrites, []);
}

for (const [status, code] of [
    [500, 'N002'],
    [503, 'NODE_HTTP_503'],
]) {
    test(`stats ${status}: explicit Core=false cannot remain connected or confirm healthy`, async () => {
        for (const connected of [true, false]) {
            const f = fixture({ code, connected, cachedCore: false });
            await poll(f);
            assert.equal(f.state.isConnected, false, 'stopped Core retained connected=true');
            assert.equal(
                f.writes.some((value) => value.isConnected === true),
                false,
            );
            assert.equal(
                f.observations.some((value) => value.good),
                false,
            );
            assert.equal(f.events.includes('restored'), false);
            assertNoHealthyTelemetry(f);
        }
    });

    test(`stats ${status}: explicit Core=false evicts all stale live metrics`, async () => {
        for (const connected of [true, false]) {
            const f = fixture({ code, connected, cachedCore: false });
            await poll(f);
            for (const key of f.liveKeys) {
                assert.equal(f.cache.has(key), false, `stopped Core retained ${key}`);
                assert(f.deleted.includes(key), `stopped Core did not invalidate ${key}`);
            }
            assertNoHealthyTelemetry(f);
        }
    });

    test(`stats ${status}: explicit Core=false retains configuration start and policy backoff`, async () => {
        for (const connected of [true, false]) {
            for (const retryAt of [undefined, Date.now() + 86_400_000, Date.now() - 60_000]) {
                const f = fixture({ code, connected, cachedCore: false, retryAt });
                await poll(f);
                assert.deepEqual(f.starts, retryAt > Date.now() ? [] : [{ nodeUuid: f.nodeUuid }]);
                assert.equal(f.cache.get(f.retryKey), retryAt);
                assert.equal(f.deleted.includes(f.retryKey), false);
            }
        }
    });

    test(`stats ${status}: unknown cached Core cannot recover a disconnected node`, async () => {
        for (const cachedCore of [undefined, null]) {
            const f = fixture({ code, cachedCore });
            await poll(f);
            assert.equal(f.state.isConnected, false, 'unknown Core promoted disconnected node');
            assert.equal(
                f.writes.some((value) => value.isConnected === true),
                false,
            );
            assert.equal(
                f.observations.some((value) => value.good),
                false,
            );
            assert.equal(f.events.includes('restored'), false);
            assert.deepEqual(f.starts, []);
            assertNoHealthyTelemetry(f);
        }
    });

    test(`stats ${status}: cached Core=true preserves an already connected degraded legacy node`, async () => {
        const f = fixture({ code, connected: true, cachedCore: true });
        const previousCache = [...f.cache.entries()];
        await poll(f);
        assert.equal(f.state.isConnected, true);
        assert.equal(
            f.writes.some((value) => value.isConnected === false),
            false,
        );
        assert.deepEqual(f.starts, []);
        assert.deepEqual(f.deleted, []);
        assert.deepEqual([...f.cache.entries()], previousCache);
        assert.deepEqual(f.events, []);
        assert.deepEqual(
            f.records.map((record) => record.status),
            ['retry'],
        );
        assertNoHealthyTelemetry(f);
    });

    test(`stats ${status}: stale cached Core=true cannot recover a disconnected node`, async () => {
        const f = fixture({ code, cachedCore: true });
        await poll(f);
        assert.equal(f.state.isConnected, false, 'cached Core=true promoted disconnected node');
        assert.equal(
            f.writes.some((value) => value.isConnected === true),
            false,
        );
        assert.equal(f.events.includes('restored'), false);
        assert.deepEqual(f.starts, []);
        assertNoHealthyTelemetry(f);
    });

    test(`stats ${status}: cached Core=true alone cannot acknowledge new healthy or recovery`, async () => {
        for (const connected of [true, false]) {
            const f = fixture({ code, connected, cachedCore: true });
            await poll(f);
            assert.equal(
                f.observations.some((value) => value.good),
                false,
                'cached latch confirmed healthy',
            );
            assert.equal(f.events.includes('restored'), false);
            assertNoHealthyTelemetry(f);
        }
    });
}

test('actual inventory and bulk producer retain pending configuration after a failed enqueue and a connected poll', async () => {
    const { NodesRepository } = load(
        path.join(__dirname, '../src/modules/nodes/repositories/nodes.repository.ts'),
        {
            '../constants/nodes/ip-statuses': load(
                path.join(
                    __dirname,
                    '../libs/contract/constants/nodes/ip-statuses/node-ip-statuses.constant.ts',
                ),
            ),
            '@nestjs-cls/transactional': {
                Transactional: () => (_target, _property, descriptor) => descriptor,
            },
            '@common/helpers/kysely/get-kysely-uuid': {},
            '@common/helpers/kysely/values': {},
            '../entities/nodes.entity': { NodesEntity: class {} },
            '../nodes.converter': {},
        },
    );
    const { QUEUES_NAMES } = load(path.join(__dirname, '../src/queue/queue.enum.ts'));
    const { NodesQueuesService } = load(
        path.join(__dirname, '../src/queue/_nodes/nodes-queues.service.ts'),
        {
            '@common/axios': {},
            '@queue/queue.enum': { QUEUES_NAMES },
            '@nestjs/bullmq': { InjectQueue: () => () => {} },
            '@nestjs/common': { Injectable: () => (value) => value, Logger: class {} },
        },
    );
    const faults = { start: true };
    const f = fixture({ validStats: true, faults });
    Object.assign(f.state, {
        controlRevision: '11111111-1111-4111-8111-111111111111',
        lastStatusMessage: '[NODE_UPDATE_PENDING]',
        address: 'node.test',
        port: 2222,
        proxyUrl: null,
    });
    const repository = Object.create(NodesRepository.prototype);
    let selected;
    const query = {
        select(fields) {
            selected = fields;
            return this;
        },
        where() {
            return this;
        },
        async execute() {
            return [Object.fromEntries(selected.map((field) => [field, f.state[field]]))];
        },
    };
    repository.qb = {
        kysely: {
            selectFrom() {
                return query;
            },
        },
    };
    const producer = Object.create(NodesQueuesService.prototype);
    producer.nodeHealthCheckQueue = {
        async addBulk(jobs) {
            return jobs;
        },
    };
    let refresh;
    producer.nodeHealthCheckQueue.add = async (name, data, opts) => {
        refresh = { name, data, opts };
    };
    await producer.refreshNodeMetrics({ ...f.state, uuid: f.nodeUuid });
    assert.equal(refresh.data.metricsOnly, true);
    assert.equal(refresh.data.controlRevision, f.state.controlRevision);
    assert.equal(refresh.data.connectionOpts.address, f.state.address);
    assert.equal(refresh.opts.deduplication.ttl, 5000);
    assert.equal(refresh.opts.deduplication.id, refresh.opts.jobId);
    async function scheduledPoll() {
        const [job] = await producer.checkNodeHealthBulk(
            await repository.findEnabledNodesPartial(),
        );
        assert.equal(job.data.lastStatusMessage, '[NODE_UPDATE_PENDING]');
        assert.equal(job.data.controlRevision, f.state.controlRevision);
        assert.equal(job.data.connectionOpts.uuid, f.nodeUuid);
        await f.worker.process({ ...job, timestamp: Date.now() });
    }
    await scheduledPoll();
    assert.equal(f.state.isConnected, true);
    assert.equal(f.calls.start, 1);
    assert.equal(f.starts.length, 0);
    faults.start = false;
    await scheduledPoll();
    assert.equal(f.calls.start, 2);
    assert.deepEqual(f.starts, [{ nodeUuid: f.nodeUuid }]);
    f.cache.set(f.retryKey, Date.now() + 60000);
    await scheduledPoll();
    assert.equal(f.calls.start, 2, 'pending configuration bypassed policy backoff');
    const telemetry = f.cache.get(keys.NODE_TELEMETRY_SNAPSHOT(f.nodeUuid));
    assert.equal(telemetry.controlRevision, f.state.controlRevision);
    assert.equal(telemetry.xrayUptime, 120);
});

test('an old health job cannot change the edited state, evict fresh metrics or report a stale incident', async () => {
    for (const options of [
        { code: 'NETWORK_FAILURE', connected: true },
        { cachedCore: false, connected: true },
        { code: 'NODE_ROUTE_DISABLED', connected: true },
        { validStats: true, connected: false },
        { validStats: true, connected: true },
    ]) {
        const f = fixture(options);
        f.state.controlRevision = '22222222-2222-4222-8222-222222222222';
        f.job.data.controlRevision = '11111111-1111-4111-8111-111111111111';
        await f.worker.process(f.job);
        assert.deepEqual(f.writes, []);
        assert.deepEqual(f.deleted, []);
        assert.deepEqual(f.observations, []);
        assert.deepEqual(f.events, []);
        assert.deepEqual(f.starts, []);
        const snapshot = f.cache.get(keys.NODE_TELEMETRY_SNAPSHOT(f.nodeUuid));
        if (snapshot) assert.notEqual(snapshot.controlRevision, f.state.controlRevision);
    }
});

test('valid Core stats recover a disconnected node with existing start and backoff rules', async () => {
    for (const retryAt of [undefined, Date.now() + 86_400_000, Date.now() - 60_000]) {
        const f = fixture({ validStats: true, retryAt });
        await poll(f);
        assert.equal(f.state.isConnected, true);
        assert(f.writes.some((value) => value.isConnected === true));
        assert(f.records.some((record) => record.status === 'ok'));
        assert(f.observations.some((value) => value.good));
        assert.deepEqual(f.events, retryAt > Date.now() ? [] : ['restored']);
        assert.equal(f.cache.get(keys.NODE_XRAY_UPTIME(f.nodeUuid)), 120);
        assert.equal(f.calls.health, 0);
        assert.deepEqual(f.starts, retryAt > Date.now() ? [] : [{ nodeUuid: f.nodeUuid }]);
        assert.equal(f.cache.get(f.retryKey), retryAt);
    }
});

for (const [status, code] of [
    [500, 'N002'],
    [503, 'NODE_HTTP_503'],
]) {
    test(`stats ${status}: cache failure cannot retain green and eviction retries next poll`, async () => {
        const faults = { delMany: true };
        const f = fixture({
            code,
            connected: true,
            cachedCore: false,
            retryAt: Date.now() + 86_400_000,
            faults,
        });
        const binding = `binding:${f.nodeUuid}`;
        f.cache.set(binding, { stale: true });
        f.state.isConnecting = true;
        await f.worker.process(f.job);
        assert.equal(f.state.isConnected, false);
        assert.equal(f.state.isConnecting, true);
        assert(f.writes.every((value) => !Object.hasOwn(value, 'isConnecting')));
        assert(f.trace.indexOf('persist') < f.trace.indexOf('delMany'));
        assert(f.warnings.some((value) => value.includes('Could not clear stale telemetry')));
        assert.equal(f.calls.delMany, 1);
        assert(f.liveKeys.every((key) => f.cache.has(key)));
        assert(f.observations.every((value) => value.good === false));
        assert.deepEqual(f.starts, []);
        faults.delMany = false;
        await f.worker.process(f.job);
        assert.equal(f.calls.delMany, 2);
        assert(f.liveKeys.every((key) => !f.cache.has(key)));
        assert.equal(f.cache.has(binding), false);
        assert.equal(f.state.isConnected, false);
    });

    test(`stats ${status}: health log failure cannot block disconnected persistence or restart`, async () => {
        const f = fixture({ code, connected: true, cachedCore: false, faults: { record: true } });
        await f.worker.process(f.job);
        assert.equal(f.state.isConnected, false);
        assert(f.liveKeys.every((key) => !f.cache.has(key)));
        assert(f.calls.record > 0);
        assert(f.warnings.length > 0, 'health history write failure must emit a warning');
        assert(f.trace.indexOf('persist') < f.trace.indexOf('record'));
        assert.deepEqual(f.starts, [{ nodeUuid: f.nodeUuid }]);
        assert.deepEqual(f.events, ['lost']);
        assert(f.observations.every((value) => value.good === false));
    });

    test(`stats ${status}: failed start enqueue retains an earlier unhealthy incident`, async () => {
        const f = fixture({ code, connected: true, cachedCore: false, faults: { start: true } });
        await f.worker.process(f.job);
        assert.equal(f.state.isConnected, false);
        assert(f.liveKeys.every((key) => !f.cache.has(key)));
        assert.equal(f.calls.start, 1);
        assert.deepEqual(f.events, ['lost']);
        assert.deepEqual(f.observations, [
            { good: false, muted: false, previouslyConnected: true },
        ]);
        assert(f.trace.indexOf('unhealthy') < f.trace.indexOf('start'));
        assert(f.records.some((record) => record.status === 'error'));
        assert(f.errors.some((value) => value.includes('Fixture start queue unavailable')));
    });
}

test('a fresh poll restores missing host details without a restart or an IP inventory change', async () => {
    const f = fixture({ connected: true, cachedCore: true });
    const hostInfo = {
        arch: 'x64',
        cpus: 4,
        cpuModel: 'test',
        memoryTotal: 1024,
        hostname: 'node',
        platform: 'linux',
        release: '6.8',
        type: 'Linux',
        version: 'test',
        networkInterfaces: ['eth0'],
        ipAddresses: ['192.0.2.1'],
    };
    const stats = {
        memoryFree: 256,
        memoryUsed: 768,
        loadAvg: [1, 2, 3],
        uptime: 100,
        interface: null,
    };
    f.worker.axios.getSystemStats = async () => {
        f.calls.stats++;
        return { isOk: true, response: { xrayInfo: { uptime: 30 }, system: { hostInfo, stats } } };
    };
    await poll(f);
    const snapshot = f.cache.get(keys.NODE_TELEMETRY_SNAPSHOT(f.nodeUuid));
    assert.equal(snapshot.info.cpus, 4);
    assert.equal(snapshot.info.ipAddresses, undefined);
    assert.equal(snapshot.stats.memoryUsed, 768);
    assert.equal(f.records.at(-1).metrics.cpuCount, 4);
    assert.deepEqual(f.starts, []);
    hostInfo.cpus = -1;
    await poll(f);
    assert.equal(f.cache.get(keys.NODE_TELEMETRY_SNAPSHOT(f.nodeUuid)).info, undefined);
    assert.deepEqual(f.starts, []);
});

test('a post-start poll refreshes metrics without triggering another start', async () => {
    const f = fixture({ connected: true, validStats: true });
    f.job.data.metricsOnly = true;
    f.state.lastStatusMessage = '[NODE_UPDATE_PENDING]';
    await poll(f);
    assert(f.cache.get(keys.NODE_TELEMETRY_SNAPSHOT(f.nodeUuid)).xrayUptime > 0);
    assert.deepEqual(f.starts, []);
    const failed = fixture({ connected: true, code: 'NODE_HTTP_503' });
    failed.job.data.metricsOnly = true;
    await poll(failed);
    assert.deepEqual(failed.starts, []);
    assert.deepEqual(failed.writes, []);
    assert.deepEqual(failed.deleted, []);
    const stale = fixture({ connected: true, validStats: true });
    stale.job.data.metricsOnly = true;
    stale.job.data.controlRevision = 'obsolete';
    await stale.worker.process(stale.job);
    assert.equal(stale.calls.stats, 0);
});

test('a connected node retries failed plugin configuration without a manual restart', async () => {
    const f = fixture({ connected: true, validStats: true });
    f.state.lastStatusMessage = 'Failed to sync node plugins: Node did not accept the plugin configuration';
    await f.worker.process(f.job);
    assert.equal(f.calls.start, 1);
    assert.equal(f.state.isConnected, true);
});

test('plugin recovery respects an active retry delay', async () => {
    const f = fixture({ connected: true, validStats: true, retryAt: Date.now() + 60_000 });
    f.state.lastStatusMessage = 'Failed to sync node plugins: Node did not accept the plugin configuration';
    await f.worker.process(f.job);
    assert.equal(f.calls.start, 0);
});

test('a responsive node without telemetry retries pending plugins when the core is idle', async () => {
    const f = fixture({ connected: true, cachedCore: true });
    f.state.lastStatusMessage = 'Failed to sync node plugins: Node did not accept the plugin configuration';
    await f.worker.process(f.job);
    assert.equal(f.calls.start, 1);
});
