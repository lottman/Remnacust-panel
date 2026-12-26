const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const load = require('./load-typescript.cjs');
const root = path.join(__dirname, '../src');
function source(name, overrides = {}) {
    const filename = path.join(root, name);
    const mocks = {};
    for (const match of fs.readFileSync(filename, 'utf8').matchAll(/from '([^']+)'/g)) {
        if (match[1].startsWith('@common/') || match[1].startsWith('@modules/') || match[1].startsWith('@libs/') || match[1].startsWith('@queue/') || match[1].startsWith('.')) mocks[match[1]] = {};
    }
    return load(filename, { ...mocks, ...overrides });
}
const cipher = source('common/helpers/xray-config/ss-cipher.ts');
const flow = source('common/utils/flow/get-vless-flow.ts');
const validator = source('common/helpers/xray-config/xray-config.validator.ts', { './ss-cipher': cipher, '@common/utils/flow/get-vless-flow': flow });
const { XRayConfig, XrayConfigValidationError } = validator;
const { isStandaloneLocalProxyProfile } = source('modules/config-profiles/local-proxy-profile.ts');
const config = () => ({ inbounds: [{ tag: 'VLESS', protocol: 'vless', port: 443, settings: { clients: [], decryption: 'none' } }], outbounds: [{ tag: 'direct', protocol: 'freedom' }] });
const error = message => ({ code: 'A061', httpCode: 422, message });
const { ConfigProfileService } = source('modules/config-profiles/config-profile.service.ts', {
    '@nestjs-cls/transactional': { Transactional: () => () => {} },
    './config-profile-conflict': source('modules/config-profiles/config-profile-conflict.ts'),
    '@common/helpers/xray-config': validator,
    '@common/types': { fail: e => ({ isOk: false, ...e }), ok: response => ({ isOk: true, response }) },
    '@common/utils/inbounds': source('common/utils/inbounds/diff-inbounds.util.ts'),
    '@libs/contracts/constants': { CACHE_KEYS: { RAW_INBOUND: id => id } },
    '@libs/contracts/constants/errors': { ERRORS: { CONFIG_VALIDATION_ERROR: { withMessage: error }, UPDATE_CONFIG_PROFILE_ERROR: { code: 'A172', httpCode: 500 }, CREATE_CONFIG_PROFILE_ERROR: { code: 'A171', httpCode: 500 } } },
    './entities/config-profile.entity': source('modules/config-profiles/entities/config-profile.entity.ts'),
    './entities/config-profile-inbound.entity': source('modules/config-profiles/entities/config-profile-inbound.entity.ts'),
    './models/get-config-profile-by-uuid.response.model': source('modules/config-profiles/models/get-config-profile-by-uuid.response.model.ts'),
});

function setup(queueFails = false) {
    const events = [];
    const queued = [];
    const record = { uuid: 'profile', name: 'Profile', config: config(), inbounds: [], nodes: [] };
    const repository = {
        getConfigProfileByUUID: async () => record,
        lockProfileForUpdate: async () => true,
        getRevisions: async () => [record],
        saveRevision: async () => events.push('revision'),
        markProfileNodesPending: async profileUuid => events.push('pending:' + profileUuid),
        createManyConfigProfileInbounds: async rows => events.push(['inbounds', rows]),
        create: async (profile, rows) => {
            events.push(['create', rows]);
            Object.assign(record, profile, { uuid: 'profile' });
            return record;
        },
        update: async changes => { events.push('write'); Object.assign(record, changes); return record; },
    };
    const queues = { startAllNodesByProfile: async payload => { queued.push(payload); events.push('queue'); if (queueFails) throw Error('redis unavailable'); } };
    const cache = { delMany: async () => events.push('cache') };
    return { service: new ConfigProfileService(repository, queues, {}, cache), record, events, queued };
}

test('saving unchanged config queues only the selected profile so updated snippets can be applied', async () => {
    const { service, record, events, queued } = setup();
    const result = await service.updateConfigProfile(record.uuid, undefined, structuredClone(record.config));
    assert.equal(result.isOk, true);
    assert.equal(result.response.applyStatus, 'queued');
    assert.deepEqual(queued, [{ profileUuid: record.uuid, emitter: 'updateConfigProfile' }]);
    assert.ok(events.indexOf('cache') < events.indexOf('queue'));
});

test('missing/misspelled protocol and malformed config are rejected with a config error', () => {
    for (const value of [null, [], 'null', { inbounds: {} }, { inbounds: [null] }, { inbounds: [{ tag: 'SERVICE', protol: 'vless' }] }, { inbounds: [{ tag: 'SERVICE', protocol: 5 }] }]) {
        assert.throws(() => new XRayConfig(value), XrayConfigValidationError);
    }
    assert.throws(() => new XRayConfig({ inbounds: [{ tag: 'SERVICE', protol: 'vless' }] }), /field "protocol" is required/);
    assert.throws(() => new XRayConfig({ inbounds: [{ tag: 'SERVICE', protocol: 'sockz' }] }), /Invalid protocol/);
});

test('local SOCKS and mixed inbounds preserve authentication and stay out of subscriber inbounds', () => {
    const users = [{ user: 'fixture-user', pass: 'fixture-password' }];
    for (const protocol of ['socks', 'mixed']) {
        for (const auth of ['noauth', 'password']) {
            const local = { tag: 'LOCAL', protocol, port: 2080,
                settings: { auth, udp: true, ...(auth === 'password' ? { users } : {}) } };
            for (const listen of [undefined, '0.0.0.0', '::', '192.0.2.1']) {
                assert.throws(() => new XRayConfig({ inbounds: [{ ...local, listen }] }), /loopback/);
            }
            for (const listen of ['127.0.0.1', '::1']) {
                const profile = config();
                profile.inbounds.push({ ...local, listen });
                const validated = new XRayConfig(profile);
                validated.cleanInboundClients(true);
                validated.leaveInbounds(new Set(['VLESS']));
                assert.deepEqual(validated.getAllInbounds().map(row => row.tag), ['VLESS']);
                assert.deepEqual(validated.getConfig().inbounds.find(i => i.tag === 'LOCAL'), { ...local, listen });
            }
        }
        assert.throws(
            () => new XRayConfig({ inbounds: [{ tag: 'LOCAL', protocol, listen: '127.0.0.1', settings: { auth: 'PASSWORD' } }] }),
            /noauth or password/,
        );
    }
});

test('SOCKS-only profiles save without creating subscriber inbounds', async () => {
    const { service, record, events } = setup();
    const localOnly = { ...config(), inbounds: [{ tag: 'LOCAL', protocol: 'socks', port: 2080,
        listen: '127.0.0.1', settings: { auth: 'password',
            accounts: [{ email: 'fixture-user', password: 'fixture-password' }] } }] };
    for (const outcome of [
        await service.createConfigProfile('Local only', localOnly),
        await service.updateConfigProfile(record.uuid, undefined, localOnly),
    ]) {
        assert.equal(outcome.isOk, true);
    }
    assert.deepEqual(events.find(event => event[0] === 'create'), ['create', []]);
    assert.equal(isStandaloneLocalProxyProfile(record), true);
    assert.deepEqual(record.config.inbounds[0].settings.accounts,
        [{ user: 'fixture-user', pass: 'fixture-password' }]);
    assert.throws(() => new XRayConfig({ inbounds: [{ ...localOnly.inbounds[0],
        settings: { auth: 'password', accounts: [{ email: 'fixture-user' }] },
    }] }), /valid account/);
});

test('mixed profiles may run only the local SOCKS listener', () => {
    const mixed = config();
    const profile = { config: mixed, inbounds: [{}] };
    assert.equal(isStandaloneLocalProxyProfile(profile), false);
    mixed.inbounds.push({ protocol: 'socks', listen: '127.0.0.1', tag: 'LOCAL', port: 1080 });
    assert.equal(isStandaloneLocalProxyProfile(profile), true);
    const runtime = new XRayConfig(mixed);
    runtime.leaveInbounds(new Set());
    assert.deepEqual(runtime.getConfig().inbounds.map(i => i.tag), ['LOCAL']);
});

test('a standalone local profile is delivered with its static accounts and no subscriber query', async () => {
    class GetConfigProfileByUuidQuery {}
    class GetSnippetsQuery {}
    const { GetPreparedConfigWithUsersHandler } = source(
        'modules/users/queries/get-prepared-config-with-users/get-prepared-config-with-users.handler.ts',
        {
            '@common/helpers/xray-config/xray-config.validator': validator,
            '@common/types': { ok: response => ({ isOk: true, response }) },
            '@modules/config-profiles/queries/get-config-profile-by-uuid': { GetConfigProfileByUuidQuery },
            '@modules/config-profiles/queries/get-snippets': { GetSnippetsQuery },
            './get-prepared-config-with-users.query': { GetPreparedConfigWithUsersQuery: class {} },
        },
    );
    const accounts = [{ user: 'fixture-user', pass: 'fixture-password' }];
    const inbound = { tag: 'LOCAL', protocol: 'socks', listen: '127.0.0.1',
        port: 2080, settings: { auth: 'password', accounts } };
    const handler = new GetPreparedConfigWithUsersHandler({}, {
        execute: async query => {
            if (query instanceof GetSnippetsQuery) return { isOk: true, response: [] };
            assert(query instanceof GetConfigProfileByUuidQuery);
            return { isOk: true, response: { config: { ...config(), inbounds: [inbound] } } };
        },
    }, {}, {});
    const result = await handler.execute({ configProfileUuid: 'profile', activeInbounds: [] });
    assert.equal(result.isOk, true);
    assert.deepEqual(result.response.config.inbounds, [inbound]);
    assert.deepEqual(result.response.hashesPayload.inbounds, []);
});

test('private Docker or LAN SOCKS listeners require an effective password account', async () => {
    const accounts = [{ user: 'fixture-user', pass: 'fixture-password' }];
    const { service, record } = setup();
    for (const protocol of ['socks', 'mixed']) {
        const inbound = { tag: 'LAN', protocol, listen: '172.18.0.1', port: 2080 };
        for (const settings of [{ auth: 'password', accounts, udp: true }, { auth: 'password', users: accounts }]) {
            const profile = config();
            profile.inbounds.push({ ...inbound, settings });
            const result = await service.updateConfigProfile(record.uuid, undefined, profile);
            assert.equal(result.isOk, true);
            assert.deepEqual(record.config.inbounds.find(item => item.tag === 'LAN').settings, settings);
        }
        for (const settings of [undefined, { auth: 'noauth', accounts }, { auth: 'password' },
            { auth: 'password', users: accounts, accounts: [] },
            { auth: 'password', accounts: [{ user: 'fixed', pass: '' }] }]) {
            assert.throws(() => new XRayConfig({ inbounds: [{ ...inbound, settings }] }), /valid account/);
        }
        assert.throws(() => new XRayConfig({ inbounds: [{ ...inbound, settings: { Auth: 'password', accounts } }] }), /noauth or password/);
        assert.throws(() => new XRayConfig({ inbounds: [{ ...inbound, Listen: inbound.listen }] }), /lowercase keys/);
        for (const listen of ['172.15.0.1', '172.32.0.1', '192.168.260.1', '172.18.0.1.example.com']) {
            assert.throws(() => new XRayConfig({ inbounds: [{ ...inbound, listen, settings: { auth: 'password', accounts } }] }), /private IPv4/);
        }
    }
});

test('gRPC REALITY excludes Vision in subscriptions, hot user updates and rendered profiles', () => {
    for (const transport of [{ network: 'grpc' }, { method: 'GRPC', network: 'tcp' }]) {
        const profile = config();
        const inbound = profile.inbounds[0];
        inbound.streamSettings = { security: 'reality', ...transport };
        inbound.settings.flow = 'xtls-rprx-vision';
        assert.equal(flow.getVlessFlow(inbound), '');
        assert.equal(flow.getVlessFlowFromDbInbound({ type: 'vless', rawInbound: inbound, network: 'grpc', security: 'reality' }), '');
        const validated = new XRayConfig(profile);
        validated.cleanInboundClients(true);
        assert.equal(validated.getInbound('VLESS').settings.flow, '');
    }
    assert.equal(flow.getVlessFlowFromDbInbound({ type: 'vless', network: 'tcp', security: 'reality' }), 'xtls-rprx-vision');
    assert.equal(flow.getVlessFlowFromDbInbound({ type: 'trojan', network: 'tcp', security: 'reality' }), '');
});

test('invalid edit does not write a profile, revision, inbound or queue operation', async () => {
    const { service, events, record } = setup();
    const before = JSON.stringify(record);
    const result = await service.updateConfigProfile('profile', undefined, { inbounds: [{ tag: 'SERVICE', protol: 'vless' }] });
    assert.equal(result.isOk, false);
    assert.equal(result.httpCode, 422);
    assert.match(result.message, /protocol/);
    assert.deepEqual(events, []);
    assert.equal(JSON.stringify(record), before);
});

test('legacy invalid profiles remain readable for correction', async () => {
    const { service, record } = setup();
    record.config = { inbounds: [{ tag: 'legacy', protol: 'vless' }] };
    const result = await service.getConfigProfileByUUID('profile');
    assert.equal(result.isOk, true);
    assert.deepEqual(result.response.config, record.config);
});

test('saved config retains supported service inbounds and clears cache before queuing', async () => {
    const { service, events, record } = setup();
    const next = config();
    next.inbounds.push({ tag: 'SERVICE', protocol: 'http', port: 1080, listen: '127.0.0.1', settings: { accounts: [{ user: 'local', pass: 'test-only' }] } });
    const result = await service.updateConfigProfile('profile', undefined, next);
    assert.equal(result.isOk, true);
    assert.equal(result.response.applyStatus, 'queued');
    assert.deepEqual(record.config.inbounds.find(i => i.tag === 'SERVICE'), next.inbounds.find(i => i.tag === 'SERVICE'));
    const runtime = new XRayConfig(record.config);
    runtime.leaveInbounds(new Set(['VLESS']));
    assert.ok(runtime.getConfig().inbounds.some(i => i.tag === 'SERVICE'));
    assert.ok(events.indexOf('cache') < events.indexOf('queue'));
});

test('queue failure is reported as saved with failed synchronization, not an unsaved config', async () => {
    const { service, events } = setup(true);
    const result = await service.updateConfigProfile('profile', undefined, config());
    assert.equal(result.isOk, true);
    assert.equal(result.response.applyStatus, 'failed');
    assert.ok(events.includes('write'));
    assert.ok(events.includes('revision'));
    assert.ok(events.indexOf('pending:profile') >= 0);
    assert.ok(events.indexOf('pending:profile') < events.indexOf('write'));
    assert.ok(events.indexOf('pending:profile') < events.indexOf('queue'));
});

test('a concurrent save compares inbounds against the committed state acquired under the profile lock', async () => {
    const { service, record } = setup();
    const repository = service.configProfileRepository;
    const rawInbound = config().inbounds[0];
    const inbound = { ...rawInbound, type: 'vless', rawInbound, network: null, security: null };
    record.inbounds = [{ ...inbound, uuid: 'old-inbound' }];
    repository.getConfigProfileByUUID = async () => structuredClone(record);
    repository.lockProfileForUpdate = async () => {
        record.inbounds = [{ ...inbound, uuid: 'recreated-inbound' }];
        return true;
    };
    const updated = [];
    repository.updateConfigProfileInbound = async row => updated.push(row.uuid);
    const next = config();
    next.inbounds[0].port = 8443;
    const result = await service.updateConfigProfile(record.uuid, undefined, next);
    assert.equal(result.isOk, true);
    assert.deepEqual(updated, ['recreated-inbound']);
});

test('DB mode conflict remains HTTP409 through nested profile catches and queues no apply', async () => {
    const { service, record, queued } = setup();
    service.configProfileRepository.update = async () => { throw {code:'P2010',meta:{code:'P0C01'}}; };
    const changed = config(); changed.inbounds[0].port = 8443;
    await assert.rejects(service.updateConfigProfile(record.uuid, undefined, changed),error=>error.getStatus()===409&&error.errorCode==='CUSTOM_XRAY_REQUIRED');
    assert.equal(queued.length,0);
});
