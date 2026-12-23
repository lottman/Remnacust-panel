const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./load-typescript.cjs');
const root = path.join(__dirname, '../src/queue/_nodes');
const constants = { ERRORS: { NODE_NOT_FOUND: { code: 'A011' } } };
class GetNodeByUuidQuery {
    constructor(uuid) {
        this.uuid = uuid;
    }
}
class UpdateNodeCommand {
    constructor(node) {
        this.node = node;
    }
}
class DeleteNodeByUuidCommand {
    constructor(uuid) {
        this.uuid = uuid;
    }
}
const common = {
    '@nestjs/bullmq': {
        Processor: () => (value) => value,
        InjectQueue: () => () => {},
        WorkerHost: class {},
    },
    '@common/axios': {},
    '@common/database': {},
    '@libs/contracts/constants': constants,
    '@queue/queue.enum': load(path.join(root, '../queue.enum.ts')),
    '@modules/nodes/queries/get-node-by-uuid': { GetNodeByUuidQuery },
    '@modules/nodes/commands/update-node': { UpdateNodeCommand },
    '@modules/nodes/commands/delete-node-by-uuid': { DeleteNodeByUuidCommand },
};
function fixture() {
    const node = {
        uuid: 'aaaaaaaa-1111-4111-8111-111111111111',
        address: 'old.test',
        port: 3000,
        proxyUrl: null,
        controlRevision: 'cccccccc-1111-4111-8111-111111111111',
        activeConfigProfileUuid: 'bbbbbbbb-1111-4111-8111-111111111111',
        activeInbounds: [{ tag: 'vless' }],
        isDisabled: true,
        isConnected: true,
        isConnecting: false,
        lastStatusMessage: 'previous',
    };
    let exists = true,
        active = false,
        transactions = 0,
        stopCalls = 0;
    const writes = [],
        redisValues = new Map(),
        redisCommands = [];
    const redis = {
        options: {},
        sendCommand(command) {
            assert.equal(active, false, 'Redis must never run while the SQL row lock is held');
            redisCommands.push(command);
            const [first, count, key, arg] = command.args;
            let result;
            if (command.name === 'set') {
                result = redisValues.has(first) ? null : 'OK';
                if (result) redisValues.set(first, count);
            } else if (command.name === 'eval' && first.includes('KEYS[2]')) {
                const [, , delivery, deleting, owner, , deletionOwner] = command.args;
                const pending = redisValues.get(deleting);
                if (deletionOwner && pending !== deletionOwner) result = -1;
                else if ((!deletionOwner && pending) || redisValues.has(delivery)) result = null;
                else {
                    redisValues.set(delivery, owner);
                    result = 'OK';
                }
            } else if (command.name === 'get') result = redisValues.get(first) ?? null;
            else if (first.includes('PEXPIRE')) result = redisValues.get(key) === arg ? 1 : 0;
            else if (first.includes('generation==')) {
                result =
                    redisValues.has(key) && JSON.parse(redisValues.get(key)).generation === arg
                        ? 1
                        : 0;
                if (result) redisValues.delete(key);
            } else if (first.includes('isNeedToBeDeleted')) {
                const previous = redisValues.get(key);
                result = previous && JSON.parse(previous).isNeedToBeDeleted ? previous : arg;
                redisValues.set(key, result);
            } else {
                result = redisValues.get(key) === arg ? 1 : 0;
                if (result) redisValues.delete(key);
            }
            command.resolve(result);
            return command.promise;
        },
    };
    const sql = (parts, ...values) => ({
        execute: async () => {
            assert.equal(active, true);
            assert(parts.join('').includes('FOR UPDATE'));
            const [uuid, disabled, profile, address, port, proxy, controlRevision] = values;
            const matches =
                exists &&
                uuid === node.uuid &&
                disabled === node.isDisabled &&
                profile === node.activeConfigProfileUuid &&
                address === node.address &&
                port === node.port &&
                proxy === node.proxyUrl &&
                controlRevision === node.controlRevision;
            return { rows: matches ? [{ uuid }] : [] };
        },
    });
    const tx = {
        withTransaction: async (_opts, work) => {
            transactions++;
            active = true;
            try {
                return await work();
            } finally {
                active = false;
            }
        },
    };
    const types = load(path.join(root, 'port-plan-lease.service.ts'), {
        ...common,
        kysely: { sql },
    });
    const deliveries = new types.PortPlanLeaseService({ kysely: {} }, tx, redis);
    const queryBus = {
        execute: async () =>
            exists
                ? { isOk: true, response: structuredClone(node) }
                : { isOk: false, code: 'A011' },
    };
    const commandBus = {
        execute: async (command) => {
            if (command instanceof DeleteNodeByUuidCommand) {
                exists = false;
                return;
            }
            writes.push(command.node);
            Object.assign(node, command.node);
            return { isOk: true, response: structuredClone(node) };
        },
    };
    const axios = {
        stopXray: async () => {
            stopCalls++;
            return { isOk: true, response: { isStopped: true } };
        },
    };
    const { StopNodeProcessor } = load(path.join(root, 'processors/stop-node.processor.ts'), {
        ...common,
        '../port-plan-lease.service': types,
    });
    const processor = new StopNodeProcessor(axios, queryBus, commandBus, deliveries);
    const job = (data) => ({ data, opts: { attempts: 5 }, attemptsMade: 0 });
    return {
        node,
        redis,
        redisValues,
        redisCommands,
        writes,
        types,
        deliveries,
        processor,
        axios,
        queryBus,
        commandBus,
        job,
        get stopCalls() {
            return stopCalls;
        },
        get transactions() {
            return transactions;
        },
        get exists() {
            return exists;
        },
    };
}

test('stale disable and automatic no-profile stop both preserve a restored enabled node', async () => {
    for (const automatic of [false, true]) {
        const f = fixture();
        if (automatic) {
            f.node.isDisabled = false;
            f.node.activeConfigProfileUuid = null;
            f.node.activeInbounds = [];
        }
        const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
        f.node.isDisabled = false;
        f.node.activeConfigProfileUuid = 'bbbbbbbb-1111-4111-8111-111111111111';
        f.node.activeInbounds = [{ tag: 'restored' }];
        assert.equal(await f.processor.process(f.job(request)), true);
        assert.equal(f.stopCalls, 0);
        assert.equal(f.writes.length, 0);
        assert.equal(f.node.isDisabled, false);
    }
});

test('failed stop has five bounded attempts and never flips the desired disable or reports stopped', async () => {
    for (const response of [
        { isOk: false, message: 'offline' },
        { isOk: true, response: { isStopped: false } },
    ]) {
        const f = fixture();
        f.axios.stopXray = async () => response;
        const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
        for (let attempt = 0; attempt < 5; attempt++) {
            await assert.rejects(f.processor.process({ ...f.job(request), attemptsMade: attempt }));
            assert.equal(f.node.isDisabled, true);
            assert.equal(f.node.isConnected, true);
            assert.match(
                f.node.lastStatusMessage,
                attempt === 4 ? /NODE_STOP_FAILED/ : /NODE_STOP_PENDING/,
            );
        }
        assert(
            f.writes.every(
                (write) =>
                    !Object.hasOwn(write, 'isDisabled') && !Object.hasOwn(write, 'isConnected'),
            ),
        );
    }
});

test('an offline node can still be deleted without any network acknowledgement', async () => {
    const f = fixture();
    f.axios.stopXray = async () => assert.fail('Offline deletion must not contact the node');
    const request = await f.deliveries.saveStopRequest(f.node.uuid, true);
    assert.equal(await f.processor.process(f.job(request)), true);
    assert.equal(f.exists, false);
});

test('the scheduler retries a disabled node after a previous stop exhausted its attempts', async () => {
    const f = fixture();
    const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
    const stop = f.axios.stopXray;
    f.axios.stopXray = async () => ({ isOk: false, message: 'offline' });
    await assert.rejects(f.processor.process({ ...f.job(request), attemptsMade: 4 }));
    assert.match(f.node.lastStatusMessage, /^\[NODE_STOP_FAILED\]/);
    assert(f.node.lastStatusChange instanceof Date);
    f.axios.stopXray = stop;
    f.deliveries.dueDisabledStops = async () => [{ uuid: f.node.uuid }];
    const { NodesQueuesService } = load(path.join(root, 'nodes-queues.service.ts'), {
        ...common,
        '../port-plan-lease.service': f.types,
        './port-plan-lease.service': f.types,
    });
    const queued = [];
    const queue = { add: async (...args) => queued.push(args) };
    const service = new NodesQueuesService(...Array(11).fill(queue), f.deliveries);
    const { NodeHealthCheckTask } = load(
        path.join(root, '../../scheduler/enqueue/node-health-check/node-health-check.task.ts'),
        {
            '@nestjs/schedule': { Cron: () => () => {} },
            '@modules/nodes/queries/get-enabled-nodes-partial/get-enabled-nodes-partial.query': {
                GetEnabledNodesPartialQuery: class {},
            },
            '@queue/_nodes': { NodesQueuesService },
            '../../intervals': { JOBS_INTERVALS: { NODE_HEALTH_CHECK: '' } },
        },
    );
    const task = new NodeHealthCheckTask(
        { execute: async () => ({ isOk: true, response: [] }) },
        service,
    );
    await task.handleCron();
    assert.equal(queued.length, 1);
    const [, data, options] = queued[0];
    assert.deepEqual(data, { nodeUuid: f.node.uuid, isNeedToBeDeleted: false });
    assert.equal(options.deduplication.keepLastIfActive, false);
    assert.equal(await f.processor.process(f.job(data)), true);
    assert.equal(f.node.isConnected, false);
    assert.equal(f.node.lastStatusMessage, null);
});

test('a concurrent profile save retains one follow-up delivery after the active job', async () => {
    const { NodesQueuesService } = load(path.join(root, 'nodes-queues.service.ts'), {
        ...common,
        './port-plan-lease.service': {},
    });
    const queued = [];
    const queue = { add: async (...args) => queued.push(args) };
    const service = new NodesQueuesService(...Array(11).fill(queue), {});
    await service.startAllNodesByProfile({
        profileUuid: 'profile',
        emitter: 'updateConfigProfile',
    });
    assert.deepEqual(queued[0][2], { deduplication: { id: 'profile', keepLastIfActive: true } });
});

test('forced single, grouped and bulk restarts cannot be deduplicated against ordinary sync', async () => {
    const { NodesQueuesService } = load(path.join(root, 'nodes-queues.service.ts'), {
        ...common,
        './port-plan-lease.service': {},
    });
    const queued = [];
    const queue = { add: async (...args) => queued.push(args) };
    const service = new NodesQueuesService(...Array(11).fill(queue), {});
    for (const force of [false, true]) {
        await service.startNode({ nodeUuid: 'node', force });
        await service.startAllNodesByProfile({ emitter: 'test', profileUuid: 'profile', force });
        await service.startAllNodes({ emitter: 'test', force });
    }
    for (let index = 0; index < 3; index++) {
        const [name, payload, options] = queued[index];
        const [forcedName, forcedPayload, forcedOptions] = queued[index + 3];
        assert.equal(forcedName, name);
        assert.equal(payload.force, false);
        assert.equal(forcedPayload.force, true);
        assert.equal(forcedOptions.deduplication.id, options.deduplication.id + '-force');
        assert.equal(forcedOptions.lifo, true);
    }
    assert.ok(queued[3][2].attempts > 1);
});

test('a bulk force restart queues each node once without walking shared profiles', async () => {
    const { NodesQueuesService } = load(path.join(root, 'nodes-queues.service.ts'), {
        ...common,
        './port-plan-lease.service': {},
    });
    const constants = load(path.join(root, 'constants/nodes-job-name.constant.ts'));
    const { StartAllNodesQueueProcessor } = load(path.join(root, 'processors/start-all-nodes.processor.ts'), {
        ...common,
        '../constants': constants,
        '@queue/_nodes': {},
        '@modules/nodes/queries/find-nodes-by-criteria': {
            FindNodesByCriteriaQuery: class {},
        },
    });
    const batches = [];
    const queue = { addBulk: async (jobs) => batches.push(jobs) };
    const queues = new NodesQueuesService(...Array(11).fill(queue), {});
    const processor = new StartAllNodesQueueProcessor(queues, {
        execute: async () => ({ isOk: true, response: [
            { uuid: 'first', activeConfigProfileUuid: 'shared' },
            { uuid: 'first', activeConfigProfileUuid: 'also-shared' },
            { uuid: 'second', activeConfigProfileUuid: 'shared' },
            { uuid: 'unassigned', activeConfigProfileUuid: null },
        ] }),
    });
    await processor.process({ name: constants.NODES_JOB_NAMES.START_ALL_NODES, data: { force: true } });
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].map(({ data }) => data), [
        { nodeUuid: 'first', force: true },
        { nodeUuid: 'second', force: true },
    ]);
    assert.ok(batches[0].every(({ opts }) => opts.lifo && opts.attempts > 1));
});

test('enable and endpoint edits during a stop RPC cannot receive a stale disconnected result', async () => {
    for (const edit of [
        (node) => {
            node.isDisabled = false;
        },
        (node) => {
            node.address = 'new.test';
        },
        (node) => {
            node.port++;
        },
        (node) => {
            node.proxyUrl = 'http://new-proxy.test';
        },
    ]) {
        const f = fixture();
        f.axios.stopXray = async () => {
            edit(f.node);
            return { isOk: true, response: { isStopped: true } };
        };
        const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
        assert.equal(await f.processor.process(f.job(request)), true);
        assert.equal(f.writes.length, 0);
        assert.equal(f.node.isConnected, true);
    }
});

test('a newer stop generation survives an old acknowledgement', async () => {
    const f = fixture();
    let newer;
    const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
    f.axios.stopXray = async () => {
        newer = await f.deliveries.saveStopRequest(f.node.uuid, false);
        return { isOk: true, response: { isStopped: true } };
    };
    await f.processor.process(f.job(request));
    assert.equal(f.writes.length, 0);
    assert.equal((await f.deliveries.currentStopRequest(request)).generation, newer.generation);
});

test('canonical control ABA during a stop RPC cannot commit a stale disconnected acknowledgement', async () => {
    const f = fixture();
    const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
    f.node.controlAddresses = [{ address: 'a.test', enabled: true }];
    f.axios.stopXray = async () => {
        f.node.controlAddresses = [{ address: 'b.test', enabled: true }];
        f.node.controlRevision = 'dddddddd-1111-4111-8111-111111111111';
        f.node.controlAddresses = [{ address: 'a.test', enabled: true }];
        f.node.controlRevision = 'eeeeeeee-1111-4111-8111-111111111111';
        return { isOk: true, response: { isStopped: true } };
    };
    await f.processor.process(f.job(request));
    assert.equal(f.writes.length, 0);
    assert.equal(f.node.isConnected, true);
    assert.equal(f.node.lastStatusMessage, 'previous');
});

test('delivery ownership serializes independent worker instances while allowing other nodes', async () => {
    const f = fixture();
    const other = new f.types.PortPlanLeaseService({}, {}, f.redis);
    let release;
    const gate = new Promise((resolve) => {
        release = resolve;
    });
    const first = f.deliveries.withLifecycle(f.node.uuid, async (check) => {
        await check();
        await gate;
    });
    await new Promise(setImmediate);
    await assert.rejects(
        other.withLifecycle(f.node.uuid, async () => assert.fail()),
        f.types.NodeDeliveryBusyError,
    );
    await other.withLifecycle('another-node', async (check) => check());
    release();
    await first;
    await other.withLifecycle(f.node.uuid, async (check) => check());
    assert.equal(f.redisValues.size, 0);
});

test('an expired owner cannot assert or release a successor ownership token', async () => {
    const f = fixture();
    await f.deliveries.withLifecycle(f.node.uuid, async (check) => {
        f.redisValues.set(`remnacust:node-delivery:${f.node.uuid}`, 'successor');
        await assert.rejects(check(), f.types.NodeDeliveryLostError);
    });
    assert.equal(f.redisValues.get(`remnacust:node-delivery:${f.node.uuid}`), 'successor');
});

test('stop generation reads time out before acquiring any SQL row lock', async (t) => {
    const f = fixture();
    const request = await f.deliveries.saveStopRequest(f.node.uuid, false);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    f.redis.sendCommand = (command) => command.promise;
    const pending = f.deliveries.commitLifecycleStatus(f.node, async () => assert.fail(), request);
    const rejected = assert.rejects(pending, /timed out/);
    t.mock.timers.tick(5000);
    await rejected;
    assert.equal(f.transactions, 0);
});

test('producers configure one global profile worker and bounded durable node retries', async () => {
    const f = fixture(),
        adds = [],
        globalLimits = [];
    const queues = Array.from({ length: 11 }, (_, i) => ({
        name: String(i),
        waitUntilReady: async () => {},
        setGlobalConcurrency: async (n) => globalLimits.push([i, n]),
        add: async (name, data, opts) => {
            adds.push({ name, data, opts });
        },
    }));
    const { NodesQueuesService } = load(path.join(root, 'nodes-queues.service.ts'), common);
    const producer = new NodesQueuesService(...queues, f.deliveries);
    await producer.onApplicationBootstrap();
    assert.deepEqual(globalLimits, [
        [4, 1],
        [5, 1],
    ]);
    await producer.startNode({ nodeUuid: f.node.uuid });
    await producer.stopNode({ nodeUuid: f.node.uuid, isNeedToBeDeleted: false });
    await producer.stopNode({ nodeUuid: f.node.uuid, isNeedToBeDeleted: true });
    for (const { opts } of adds) {
        assert.equal(opts.attempts, 5);
        assert.deepEqual(opts.backoff, { type: 'fixed', delay: 30000 });
        assert.equal(opts.deduplication.keepLastIfActive, true);
        assert.equal(opts.jobId, undefined);
    }
    assert.equal(adds[1].opts.deduplication.id, adds[2].opts.deduplication.id);
    assert.equal(adds[2].data.isNeedToBeDeleted, true);
});
