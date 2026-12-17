const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');

const load = require('./load-typescript.cjs');
const root = path.join(__dirname, '../src/queue');
const { UsersQueuesService } = load(path.join(root, '_users/users-queues.service.ts'), {
    '@nestjs/bullmq': { InjectQueue: () => () => {} },
    '@common/config/app-config': {},
    '@common/utils': {},
    '@modules/users/dtos': {},
    '@queue/queue.enum': { QUEUES_NAMES: { USERS: {} } },
});

test('selected operations report actual queue progress for the initiating administrator only', async () => {
    const records = new Map();
    const jobs = new Map();
    const receipts = {
        set: async (key, value, mode, ttl) => {
            assert.equal(mode, 'EX');
            assert.equal(ttl, 1800);
            records.set(key, value);
        },
        get: async (key) => records.get(key),
    };
    const queue = {
        addBulk: async (batch) => {
            for (const job of batch) jobs.set(job.opts?.jobId ?? 'legacy', 'waiting');
        },
        getJobState: async (id) => jobs.get(id) ?? 'unknown',
    };
    const service = new UsersQueuesService(undefined, receipts, queue);
    const id = await service.resetUserTrafficBulk([1, 2, 1], 'owner');
    assert.equal(jobs.size, 2);
    assert.equal(await service.selectedBulkStatus(id, 'other'), null);
    assert.deepEqual(await service.selectedBulkStatus(id, 'owner'), {
        total: 2, completed: 0, failed: 0, unavailable: false,
    });
    jobs.set(`admin-bulk-${id}-0`, 'completed');
    jobs.set(`admin-bulk-${id}-1`, 'failed');
    assert.deepEqual(await service.selectedBulkStatus(id, 'owner'), {
        total: 2, completed: 1, failed: 1, unavailable: false,
    });
    jobs.delete(`admin-bulk-${id}-0`);
    assert.equal((await service.selectedBulkStatus(id, 'owner')).unavailable, true);
    assert.equal(await service.revokeUsersSubscriptionBulk([2]), null);
    assert.equal(records.size, 1);
});
