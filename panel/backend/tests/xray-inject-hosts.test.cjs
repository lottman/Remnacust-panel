const assert = require('node:assert/strict');
const { test } = require('node:test');
const { source } = require('./upstream-filter-fixture.cjs');
const { XrayJsonGeneratorService } = source(
    'modules/subscription-template/generators/xray-json.generator.service.ts',
    {
        './inject-host-selection': source(
            'modules/subscription-template/generators/inject-host-selection.ts',
        ),
        '../host-mapper': { applyHostMapper: (outbound) => outbound },
        '@common/utils': { isNonEmptyObject: (value) => value && Object.keys(value).length > 0 },
    },
);

function host(uuid, isHidden = true) {
    return {
        protocol: 'vless',
        address: `${uuid}.example.com`,
        port: 443,
        protocolOptions: { id: '00000000-0000-4000-8000-000000000001', flow: '' },
        transport: 'xhttp',
        transportOptions: { host: `${uuid}.example.com`, path: '/tunnel', mode: 'packet-up' },
        security: 'tls',
        securityOptions: { serverName: `${uuid}.example.com`, fingerprint: 'firefox' },
        streamOverrides: {},
        mux: {},
        finalRemark: uuid,
        metadata: { uuid, isHidden, tags: [], excludeFromSubscriptionTypes: [] },
        clientOverrides: { mapper: { xrayJson: null } },
    };
}

test('retry a sampled host that cannot bind without dropping another host at the same IP', async () => {
    const recipient = host('automatic', false);
    const first = host('first');
    const second = host('second');
    first.address = second.address = '192.0.2.1';
    const sources = [first, second];
    const template = {
        outbounds: [{ tag: 'direct', protocol: 'freedom' }],
        remnawave: { injectHosts: [{ mode: 'random', tagPrefix: 'pool',
            selector: { type: 'uuids', values: ['first', 'second'], expected: 1 } }] },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const calls = [];
    const [config] = JSON.parse(await generator.generateConfig({
        hosts: [recipient, ...sources],
        isExtendedClient: false,
        bindAutoselect: async (_, ids) => {
            calls.push(ids[0]);
            return calls.length === 1 ? [] : sources.filter(item => ids.includes(item.metadata.uuid));
        },
    }));
    assert.equal(calls.length, 2);
    assert.notEqual(calls[0], calls[1]);
    assert.equal(config.outbounds[0].settings.vnext[0].address, '192.0.2.1');
});

test('reports the empty pool for an omitted profile and keeps another profile', async () => {
    const recipient = host('automatic', false);
    const standalone = host('standalone', false);
    const eu = host('eu');
    const ru = host('ru');
    eu.metadata.tags = ['GEMINI'];
    ru.metadata.tags = ['RU_GEMINI'];
    const normal = { outbounds: [{ tag: 'direct', protocol: 'freedom' }] };
    recipient.clientOverrides.xrayJsonTemplate = {
        ...normal,
        remnawave: {
            injectHosts: [
                { mode: 'random', tagPrefix: 'eu', selector: { type: 'tags', values: ['GEMINI'], expected: 3 } },
                { mode: 'random', tagPrefix: 'ru', selector: { type: 'tags', values: ['RU_GEMINI'], expected: 1 } },
            ],
        },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => normal });
    let report;
    const params = {
        hosts: [recipient, standalone, eu],
        isExtendedClient: false,
        onProfileReport: (value) => { report = value; },
    };
    const missing = JSON.parse(await generator.generateConfig(params));
    assert.deepEqual(missing.map(({ remarks }) => remarks), ['standalone']);
    assert.equal(report.emptyInjectPools.get('automatic'), 2);
    const ready = JSON.parse(await generator.generateConfig({ ...params, hosts: [...params.hosts, ru] }));
    assert.deepEqual(ready.find(({ remarks }) => remarks === 'automatic').outbounds.map(({ tag }) => tag), ['eu', 'ru', 'direct']);
    assert.equal(report.emptyInjectPools, undefined);
});

test('rendered fallback balancers contain their required observer for every injected member', async () => {
    const members = [host('first'), host('second')];
    for (const type of ['roundRobin', 'random', 'leastLoad']) {
        const template = {
            outbounds: [{ tag: 'direct', protocol: 'freedom' }],
            remnawave: {
                injectHosts: [
                    {
                        mode: 'all',
                        selectFrom: 'HIDDEN',
                        tagPrefix: 'pool',
                        selector: { type: 'uuids', values: ['first', 'second'] },
                    },
                ],
            },
            routing: {
                balancers: [
                    { tag: 'auto', selector: ['pool'], fallbackTag: 'pool', strategy: { type } },
                ],
                rules: [{ type: 'field', network: 'tcp,udp', balancerTag: 'auto' }],
            },
        };
        const original = structuredClone(template);
        const generator = new XrayJsonGeneratorService({
            getCachedTemplateByType: async () => template,
        });
        const [config] = JSON.parse(
            await generator.generateConfig({
                hosts: [host('recipient', false), ...members],
                isExtendedClient: false,
            }),
        );
        assert.deepEqual(config.observatory.subjectSelector, ['pool']);
        assert.deepEqual(
            config.outbounds.filter((o) => o.tag.startsWith('pool')).map((o) => o.tag),
            ['pool', 'pool-2'],
        );
        assert.equal(config.routing.balancers[0].strategy.type, type);
        assert.deepEqual(template, original);
    }
});

test('recipient proxy is optional and disabling a plaintext placeholder keeps the TLS pool and balancer', async () => {
    const recipient = host('automatic', false);
    recipient.security = 'none';
    recipient.securityOptions = {};
    const members = [host('first'), host('second')];
    for (const enabled of [true, false]) {
        const template = {
            outbounds: [{ tag: 'direct', protocol: 'freedom' }],
            remnawave: {
                addVirtualHostAsOutbound: enabled,
                injectHosts: [
                    {
                        mode: 'all',
                        selectFrom: 'ALL',
                        tagPrefix: 'pool',
                        selector: {
                            type: 'uuids',
                            values: members.map((item) => item.metadata.uuid),
                        },
                    },
                ],
            },
            routing: {
                balancers: [
                    { tag: 'autolte', selector: ['pool'], strategy: { type: 'leastLoad' } },
                ],
                rules: [{ type: 'field', network: 'tcp,udp', balancerTag: 'autolte' }],
            },
            observatory: {
                subjectSelector: ['pool'],
                probeURL: 'https://www.gstatic.com/generate_204',
                probeInterval: '30s',
            },
        };
        const original = structuredClone(template);
        const generator = new XrayJsonGeneratorService({
            getCachedTemplateByType: async () => template,
        });
        const [config] = JSON.parse(
            await generator.generateConfig({
                hosts: [recipient, ...members],
                isExtendedClient: false,
            }),
        );
        assert.equal(
            config.outbounds.some((outbound) => outbound.tag === 'proxy'),
            enabled,
        );
        const pool = config.outbounds.filter((outbound) => outbound.tag.startsWith('pool'));
        assert.deepEqual(
            pool.map((outbound) => outbound.settings.vnext[0].address),
            ['first.example.com', 'second.example.com'],
        );
        assert.ok(pool.every((outbound) => outbound.streamSettings.security === 'tls'));
        assert.deepEqual(config.routing, template.routing);
        assert.deepEqual(template, original);
    }
});

async function generate(hosts, values, selectFrom, extra = {}, priority = false) {
    const template = {
        outbounds: [
            { tag: 'direct', protocol: 'freedom' },
            { tag: 'block', protocol: 'blackhole' },
        ],
        remnawave: {
            injectHosts: [
                {
                    selector: { type: 'uuids', values },
                    tagPrefix: 'p',
                    ...(selectFrom && { selectFrom }),
                    ...extra,
                },
            ],
        },
        burstObservatory: { subjectSelector: ['p'] },
    };
    const generator = new XrayJsonGeneratorService({
        getCachedTemplateByType: async () => template,
    });
    if (priority)
        template.routing = {
            balancers: [{ tag: 'auto', selector: ['p'], strategy: { type: 'priority' } }],
            rules: [{ type: 'field', network: 'tcp,udp', balancerTag: 'auto' }],
        };
    return JSON.parse(await generator.generateConfig({ hosts, isExtendedClient: false }));
}

test('priority is expanded after authorized host injection and retains explicit UUID order', async () => {
    const hidden = [host('first'), host('second'), host('excluded')];
    hidden[2].metadata.excludeFromSubscriptionTypes = ['XRAY_JSON'];
    const [config] = await generate(
        [host('recipient', false), ...hidden],
        ['second', 'excluded', 'first'],
        'ALL',
        { mode: 'all' },
        true,
    );
    const aliases = config.outbounds.filter(
        (outbound) => outbound.tag.startsWith('rc-priority-') && outbound.protocol === 'vless',
    );
    assert.deepEqual(
        aliases.map((outbound) => outbound.settings.vnext[0].address),
        ['second.example.com', 'first.example.com'],
    );
    assert.ok(config.routing.balancers.every((balance) => balance.strategy.type === 'roundRobin'));
    assert.deepEqual(
        config.routing.balancers.map((balance) => balance.selector),
        aliases.map((alias) => [alias.tag]),
    );
    assert.ok(!config.burstObservatory.subjectSelector.includes('p'));
    assert.ok(
        aliases.every((alias) =>
            config.burstObservatory.subjectSelector.some((prefix) => alias.tag.startsWith(prefix)),
        ),
    );
    assert.equal(config.routing.balancers[0].tag, 'auto');
    assert.equal(config.remnawave, undefined);
});

test('all three hidden XHTTP/TLS hosts are injected in selector order into one visible profile', async () => {
    const configs = await generate(
        [host('recipient', false), host('vkcdn'), host('ddos-guard'), host('yccdn')],
        ['ddos-guard', 'vkcdn', 'yccdn'],
    );
    assert.equal(configs.length, 1);
    const proxies = configs[0].outbounds.filter((outbound) => outbound.protocol === 'vless');
    assert.deepEqual(
        proxies.map((outbound) => outbound.tag),
        ['p', 'p-2', 'p-3'],
    );
    assert.deepEqual(
        proxies.map((outbound) => outbound.settings.vnext[0].address),
        ['ddos-guard.example.com', 'vkcdn.example.com', 'yccdn.example.com'],
    );
    assert.ok(
        proxies.every(
            (outbound) =>
                outbound.streamSettings.network === 'xhttp' &&
                outbound.streamSettings.security === 'tls',
        ),
    );
    assert.deepEqual(
        configs[0].outbounds.slice(3).map((outbound) => outbound.tag),
        ['direct', 'block'],
    );
    assert.deepEqual(configs[0].burstObservatory.subjectSelector, ['p']);
    assert.equal(configs[0].remnawave, undefined);
});

test('default hidden-only selection does not inject visible copies with the same remark', async () => {
    const visible = host('visible-vkcdn', false);
    visible.finalRemark = 'vkcdn';
    const [config] = await generate(
        [host('recipient', false), host('ddos-guard'), visible],
        ['ddos-guard', 'vkcdn'],
    );
    assert.deepEqual(
        config.outbounds
            .filter((outbound) => outbound.protocol === 'vless')
            .map((outbound) => outbound.settings.vnext[0].address),
        ['ddos-guard.example.com'],
    );
});

test('ALL selection supports visible and hidden hosts but excludes the recipient itself', async () => {
    const [config] = await generate(
        [host('recipient', false), host('ddos-guard'), host('vkcdn', false), host('yccdn')],
        ['recipient', 'ddos-guard', 'vkcdn', 'yccdn'],
        'ALL',
    );
    assert.deepEqual(
        config.outbounds
            .filter((outbound) => outbound.protocol === 'vless')
            .map((outbound) => outbound.tag),
        ['p', 'p-2', 'p-3'],
    );
});

test('UUIDs unavailable in the resolved subscription cannot bypass upstream access filtering', async () => {
    const [config] = await generate(
        [host('recipient', false), host('ddos-guard')],
        ['ddos-guard', 'vkcdn', 'yccdn'],
        'ALL',
    );
    assert.deepEqual(
        config.outbounds
            .filter((outbound) => outbound.protocol === 'vless')
            .map((outbound) => outbound.settings.vnext[0].address),
        ['ddos-guard.example.com'],
    );
});

test('pool injection honors disabled hosts and Xray JSON exclusions for every explicit selection mode', async () => {
    const allowed = host('allowed'),
        excluded = host('excluded'),
        disabled = host('disabled');
    for (const item of [allowed, excluded, disabled]) item.metadata.tags = ['NL'];
    excluded.metadata.excludeFromSubscriptionTypes = ['XRAY_JSON'];
    disabled.metadata.isDisabled = true;
    for (const extra of [
        { mode: 'all' },
        { mode: 'all', selector: { type: 'tags', values: ['NL'] } },
        {
            mode: 'random',
            selector: { type: 'uuids', values: ['allowed', 'excluded', 'disabled'], expected: 3 },
        },
        { mode: 'group', selector: { type: 'tags', groups: { all: ['NL'] } } },
    ]) {
        const [config] = await generate(
            [host('recipient', false), allowed, excluded, disabled],
            ['allowed', 'excluded', 'disabled'],
            'ALL',
            extra,
        );
        const addresses = config.outbounds
            .filter((outbound) => outbound.protocol === 'vless')
            .map((outbound) => outbound.settings.vnext[0].address);
        assert.deepEqual(addresses, ['allowed.example.com']);
    }
});

test('geofile host routes use only already-authorized direct host credentials, including the recipient itself', async () => {
    const id = '12345678-1234-1234-1234-123456789abc';
    const recipient = host(id, false);
    const target = 'host:' + id;
    const template = {
        outbounds: [{ tag: 'direct', protocol: 'freedom' }],
        routing: { rules: [{ domain: ['domain:example.com'], outboundTag: target }] },
    };
    const generator = new XrayJsonGeneratorService({
        getCachedTemplateByType: async () => template,
    });
    const [config] = JSON.parse(
        await generator.generateConfig({ hosts: [recipient], isExtendedClient: false }),
    );
    assert.equal(
        config.outbounds.find((item) => item.tag === target).settings.vnext[0].address,
        recipient.address,
    );
    assert.deepEqual(template.outbounds, [{ tag: 'direct', protocol: 'freedom' }]);
    for (const candidate of [
        undefined,
        { ...recipient, metadata: { ...recipient.metadata, isDisabled: true } },
        { ...recipient, clientOverrides: { ...recipient.clientOverrides, selectionOnly: true } },
    ]) {
        const own = host('another', false);
        await assert.rejects(
            generator.generateConfig({
                hosts: candidate ? [own, candidate] : [own],
                isExtendedClient: false,
            }),
            /geofile-host-unavailable/,
        );
    }
    const conflicting = { ...template, outbounds: [{ tag: target, protocol: 'freedom' }] };
    await assert.rejects(
        new XrayJsonGeneratorService({
            getCachedTemplateByType: async () => conflicting,
        }).generateConfig({ hosts: [recipient], isExtendedClient: false }),
        /geofile-host-conflict/,
    );
});

test('a shared regex selection budget excludes slow credential registration and reuses matches per request', async () => {
    const load = require('./load-typescript.cjs');
    const path = require('node:path');
    const bounded = load(path.join(__dirname, '../src/common/utils/bounded-regex.ts'));
    try {
        await bounded.configuredRegex.test('^source$', 'source');
        const { XrayJsonGeneratorService: Generator } = source(
            'modules/subscription-template/generators/xray-json.generator.service.ts',
            {
                '@common/utils/bounded-regex': bounded,
                './inject-host-selection': source(
                    'modules/subscription-template/generators/inject-host-selection.ts',
                ),
                '../host-mapper': { applyHostMapper: (outbound) => outbound },
                '@common/utils': {
                    isNonEmptyObject: (value) => value && Object.keys(value).length > 0,
                },
            },
        );
        const template = {
            outbounds: [{ tag: 'direct', protocol: 'freedom' }],
            remnawave: {
                injectHosts: [
                    {
                        tagPrefix: 'pool',
                        selectFrom: 'HIDDEN',
                        mode: 'all',
                        selector: { type: 'remarkRegex', pattern: '^source$' },
                    },
                ],
            },
        };
        const members = [host('source')];
        let calls = 0;
        const result = JSON.parse(
            await new Generator({ getCachedTemplateByType: async () => template }).generateConfig({
                hosts: [host('first', false), host('second', false), ...members],
                isExtendedClient: false,
                bindAutoselect: async () => {
                    if (++calls === 1) await new Promise((resolve) => setTimeout(resolve, 1100));
                    return members;
                },
            }),
        );
        assert.equal(result.length, 2);
        assert.equal(calls, 2);
        assert(
            result.every((config) => config.outbounds.some((outbound) => outbound.tag === 'pool')),
        );
        const generator = new Generator({});
        await assert.rejects(
            generator.matchPoolRegex('new', 'input', { remainingMs: 0, matches: new Map() }),
            bounded.RegexBudgetError,
        );
    } finally {
        await bounded.configuredRegex.close();
    }
});
