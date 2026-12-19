const assert = require('node:assert/strict');
const test = require('node:test');
const { source } = require('./upstream-filter-fixture.cjs');

const { HostsRepository } = source('modules/hosts/repositories/hosts.repository.ts');
const { SniRegenerationTask } = source('scheduler/tasks/sni-regeneration/sni-regeneration.service.ts', {
    '@nestjs/schedule': { Cron: () => () => {} },
    '@scheduler/intervals': { JOBS_INTERVALS: { SNI_REGENERATION: 'fixture' } },
});

test('shortId write requires a single matching owner and unchanged inbound', async () => {
    const raw = { realitySettings: { shortIds: ['aaaa'] } };
    let updated = 0;
    const repository = new HostsRepository({ tx: { configProfileInbounds: {
        findUnique: async () => ({ rawInbound: raw }),
        updateMany: async ({ where, data }) => {
            assert.deepEqual(where.hosts, { some: { uuid: 'h' }, every: { uuid: 'h' } });
            assert.deepEqual(where.rawInbound, { equals: { realitySettings: { shortIds: ['aaaa'] } } });
            assert.deepEqual(data.rawInbound.realitySettings.shortIds, ['bbbb']);
            return { count: updated };
        },
    } } });
    assert.equal(await repository.regenerateInboundShortIds('h', 'i', ['bbbb']), false);
    updated = 1;
    assert.equal(await repository.regenerateInboundShortIds('h', 'i', ['bbbb']), true);
    assert.deepEqual(raw.realitySettings.shortIds, ['aaaa']);
});

test('profile-owned shortIds stay in sync with the original profile', async () => {
    const raw = { streamSettings: { realitySettings: { shortIds: ['aaaa'] } } };
    const repository = new HostsRepository({ tx: { configProfileInbounds: {
        findUnique: async () => ({ rawInbound: raw }),
        updateMany: async () => assert.fail('must not change the derived copy independently'),
    } } });
    assert.equal(await repository.regenerateInboundShortIds('h', 'i', ['bbbb']), false);
    assert.deepEqual(raw.streamSettings.realitySettings.shortIds, ['aaaa']);
});

test('rotation errors do not log raw configuration or stop the next host', async () => {
    const rows = ['one', 'two'].map(uuid => ({
        uuid, sniRegeneration: { enabled: true, pool: ['example.test'], intervalHours: 24 },
    }));
    const messages = [];
    const task = new SniRegenerationTask({ findAll: async () => rows }, {
        rotateHostSni: async host => {
            if (host.uuid === 'one') throw new Error('fixture-private-config');
        },
    });
    task.logger = { log: message => messages.push(message), error: message => messages.push(message) };
    await task.handleCron();
    assert.equal(messages.length, 2);
    assert.match(messages[0], /one/);
    assert.match(messages[1], /two/);
    assert.doesNotMatch(messages.join(' '), /fixture-private-config/);
});
