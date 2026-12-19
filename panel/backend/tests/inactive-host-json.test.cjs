const test = require('node:test');
const assert = require('node:assert/strict');
const { source } = require('./upstream-filter-fixture.cjs');
const load = require('./load-typescript.cjs');
const path = require('node:path');
const { pool } = require('./client-pool-fixture.cjs');
const constants = require('../libs/contract/build/backend/constants');
const openAiVoice = require('../src/modules/subscription-template/generators/openai-voice-ranges.json');
const geofilesPath = path.join(__dirname, '../src/modules/subscription-template/geofiles');
const { materializeGeofiles, geofileReferences } = load(path.join(geofilesPath, 'materialize-geofiles.ts'));
const { XrayGeofileDelivery } = load(path.join(geofilesPath, 'xray-geofile-delivery.ts'), {
    '../generators/client-pool': pool,
    './client-pool': pool,
});
const { RenderTemplatesService } = source('modules/subscription-template/render-templates.service.ts', {
    '@libs/contracts/constants': constants,
    './constants/config-types': { SUBSCRIPTION_CONFIG_TYPES: { XRAY_JSON: { CONTENT_TYPE: 'application/json' } } },
    './geofiles/xray-geofile-delivery': { xrayGeofileClient: () => undefined },
    './geofiles/automatic-xray-delivery': { automaticXrayDelivery: async ({ generate }) => ({ subscription: await generate(), inline: true }) },
});
const { XrayJsonGeneratorService } = source('modules/subscription-template/generators/xray-json.generator.service.ts', {
    '../host-mapper': { applyHostMapper: (value, mapper) => ({ ...value, ...mapper }) },
    '@common/utils': { isNonEmptyObject: value => value && Object.keys(value).length > 0 },
    './openai-voice-ranges.json': openAiVoice,
    '../geofiles/materialize-geofiles': { geofileReferences },
    '../../../common/host-policy/autoselect-route-policy': load(path.join(__dirname, '../src/common/host-policy/autoselect-route-policy.ts')),
    './inject-host-selection': load(path.join(__dirname, '../src/modules/subscription-template/generators/inject-host-selection.ts')),
});
function host() {
    return {
        protocol: 'vless', address: 'support.example.test', port: 443,
        protocolOptions: { id: '11111111-1111-4111-8111-111111111111', flow: '' },
        transport: 'tcp', transportOptions: {}, security: 'tls', securityOptions: { serverName: 'support.example.test' },
        streamOverrides: {}, mux: {}, finalRemark: 'Support',
        metadata: { uuid: '22222222-2222-4222-8222-222222222222', alwaysAvailable: true, isHidden: false, excludeFromSubscriptionTypes: [], domainRules: { mode: 'ALLOW_ONLY', domains: ['t.me', '149.154.160.0/20', '2001:b28:f23d::/48'] } },
        clientOverrides: { mapper: { xrayJson: null }, xrayJsonTemplate: { remnacust: { geofiles: [{ id: 'unavailable-file' }] } } },
    };
}

for (const mode of ['custom', 'default']) test('every generated JSON profile carries the selected core flavor: '+mode, async () => {
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => ({inbounds:[],xray:'incorrect-template-value'}) }, {get:async()=>({mode,revision:1})});
    const input=host(); delete input.clientOverrides.xrayJsonTemplate;
    for (const extended of [true,false]) {
        const configs=JSON.parse(await generator.generateConfig({hosts:[input,{...input,finalRemark:'Another'}],isExtendedClient:extended}));
        assert.equal(configs.length,2);
        assert.ok(configs.every(config=>config.xray===mode));
    }
});

test('inactive JSON delivers an exception without preparing shared or assigned geofiles', async () => {
    const generator = new XrayJsonGeneratorService({
        getCachedTemplateByType: async () => { throw Error('shared geofile cannot be delivered'); },
        prepareClientTemplate: async () => { throw Error('assigned geofile cannot be delivered'); },
    });
    for (const extended of [false, true]) {
        const [config] = JSON.parse(await generator.generateConfig({ hosts: [host()], isExtendedClient: extended, subscriptionInactive: true }));
        assert.equal(config.remarks, 'Support');
        assert.deepEqual(config.inbounds, [], 'INCY must recognize this as a full config and retain host routing');
        assert.equal(config.outbounds[0].settings.vnext[0].address, 'support.example.test');
        assert.equal(config.outbounds[0].streamSettings.security, 'tls');
        assert.deepEqual(config.routing.rules, [
            { domain: ['domain:t.me'], outboundTag: 'proxy' },
            { ip: ['149.154.160.0/20', '2001:b28:f23d::/48'], outboundTag: 'proxy' },
            { network: 'tcp,udp', outboundTag: 'block' },
        ]);
        assert(config.outbounds.some(o => o.tag === 'block' && o.protocol === 'blackhole'));
        assert.equal(config.remnacust, undefined);
        assert.equal(config.meta?.alwaysAvailable, extended ? true : undefined);
    }
});

test('a Telegram-only exception receives its GeoSite and GeoIP without injecting the regular pool', async () => {
    const site = '00' + 'a'.repeat(32);
    const ip = '01' + 'b'.repeat(32);
    const input = host();
    input.metadata.domainRules.directFallback = true;
    const template = {
        remnacust: {
            geofilesEnabled: true,
            geofiles: [
                { id: site, target: 'DIRECT', categories: ['local'] },
                { id: ip, target: 'DIRECT', categories: ['local'] },
                { id: '02' + 'c'.repeat(32), target: 'paid-pool' },
                { id: '03' + 'd'.repeat(32), target: 'proxy' },
            ],
        },
        remnawave: { injectHosts: [{ tagPrefix: 'paid-pool' }] },
        outbounds: [{ tag: 'unrelated', protocol: 'vless' }],
        routing: { rules: [{ network: 'tcp,udp', outboundTag: 'unrelated' }] },
    };
    const generator = new XrayJsonGeneratorService({
        getCachedRawTemplateByType: async () => template,
        prepareClientTemplate: (config, type, delivery) => materializeGeofiles(
            config,
            type,
            async id => {
                assert([site, ip].includes(id), 'only permitted geofile targets are loaded');
                return { id, kind: id === site ? 'geosite' : 'geoip', sha256: '0'.repeat(64) };
            },
            async () => { throw Error('remote delivery should not compile inline rules'); },
            {
                validateDat: async () => {},
                datBundleUrl: async kind => 'https://sub.example.test/' + kind + '.dat',
            },
            delivery,
        ),
    });
    const generate = (delivery) => generator.generateConfig({
        hosts: [input],
        isExtendedClient: true,
        subscriptionInactive: true,
        geofilesEnabled: true,
        geofileDelivery: delivery,
        autoselectCandidates: async () => { throw Error('inactive access must not resolve an auto pool'); },
    });
    input.clientOverrides.xrayJsonTemplate = template;
    for (const assigned of [true, false]) {
        if (!assigned) delete input.clientOverrides.xrayJsonTemplate;
        const delivery = new XrayGeofileDelivery('happ', 'remote');
        const body = await generate(delivery);
        const [config] = JSON.parse(body);
        assert.deepEqual(config.outbounds.filter(o => o.protocol === 'vless').map(o => o.tag), ['proxy']);
        assert.equal(config.routing.rules[0].outboundTag, 'proxy');
        assert.equal(config.routing.rules[1].outboundTag, 'proxy');
        assert.match(config.routing.rules[2].domain[0], /^geosite:/);
        assert.match(config.routing.rules[3].ip[0], /^geoip:/);
        assert.equal(config.routing.rules.at(-1).outboundTag, 'remnacust-direct');
        const header = await delivery.header(body, 'expired-fixture');
        const routing = JSON.parse(Buffer.from(header.slice('happ://routing/onadd/'.length), 'base64').toString());
        assert.match(routing.Geoipurl, /\/geoip\.dat/);
        assert.match(routing.Geositeurl, /\/geosite\.dat/);
    }

    input.clientOverrides.xrayJsonTemplate = { remnacust: { ...template.remnacust, geofilesEnabled: false } };
    input.metadata.domainRules.directFallback = false;
    const delivery = new XrayGeofileDelivery('happ', 'remote');
    const [config] = JSON.parse(await generate(delivery));
    assert.equal(delivery.hasManagedRules, false);
    assert.equal(config.routing.rules.at(-1).outboundTag, 'block');
});

test('a sole restricted Autoselect member is used without a foreign probe or fallback', async () => {
    const telegram = host();
    telegram.metadata.tags = [];
    telegram.metadata.domainRules.directFallback = true;
    const unrelated = {
        ...telegram,
        metadata: { ...telegram.metadata, uuid: '33333333-3333-4333-8333-333333333333', domainRules: null },
        address: 'unrelated.example.test',
    };
    const auto = {
        ...telegram,
        address: '1',
        port: 1,
        metadata: { ...telegram.metadata, uuid: '44444444-4444-4444-8444-444444444444', domainRules: null },
        clientOverrides: { ...telegram.clientOverrides, xrayJsonTemplate: null },
    };
    const template = {
        remnawave: { injectHosts: [{ mode: 'all', selectFrom: 'ALL', selector: { type: 'uuids', values: [telegram.metadata.uuid] }, tagPrefix: 'only' }] },
        observatory: { probeUrl: 'https://other.example.test/', subjectSelector: ['only'] },
        outbounds: [{ tag: 'unrelated', protocol: 'vless' }],
        routing: {
            balancers: [{ tag: 'auto', selector: ['only'], strategy: { type: 'priority' }, fallbackTag: 'unrelated' }],
            rules: [{ network: 'tcp,udp', balancerTag: 'auto' }],
        },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const generate = async () => JSON.parse(await generator.generateConfig({
        hosts: [auto],
        isExtendedClient: false,
        autoselectCandidates: async () => [unrelated, telegram],
    }))[0];
    const config = await generate();
    const [outbound] = config.outbounds.filter(o => o.protocol === 'vless');
    assert.equal(config.outbounds.filter(o => o.protocol === 'vless').length, 1);
    assert.equal(outbound.settings.vnext[0].address, telegram.address);
    assert.equal(config.observatory, undefined);
    assert.equal(config.routing.balancers, undefined);
    assert.deepEqual(config.routing.rules, [
        { domain: ['domain:t.me'], outboundTag: outbound.tag },
        { ip: ['149.154.160.0/20', '2001:b28:f23d::/48'], outboundTag: outbound.tag },
        { network: 'tcp,udp', outboundTag: 'remnacust-direct' },
    ]);

    auto.metadata.domainRules = { mode: 'ALLOW_ONLY', domains: ['different.example.test'] };
    assert.deepEqual((await generate()).routing.rules, [{ network: 'tcp,udp', outboundTag: 'block' }]);
});

test('active JSON retains assigned and shared templates while DENY separates domain and IP rules', async () => {
    const template = { outbounds: [{ tag: 'direct', protocol: 'freedom' }], dns: { servers: ['localhost'] }, routing: { rules: [{ network: 'tcp', outboundTag: 'direct' }] } };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    input.metadata.domainRules.mode = 'DENY';
    const [config] = JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }));
    assert.deepEqual(config.dns, template.dns);
    assert.deepEqual(config.routing.rules, [
        { domain: ['domain:t.me'], outboundTag: 'block' },
        { ip: ['149.154.160.0/20', '2001:b28:f23d::/48'], outboundTag: 'block' },
        ...template.routing.rules,
    ]);
    assert.deepEqual(template.routing.rules, [{ network: 'tcp', outboundTag: 'direct' }]);
});

test('split routing uses the host for selected destinations and a dedicated direct outbound for the rest', async () => {
    const template = {
        inbounds: [],
        outbounds: [{ tag: 'remnacust-direct', protocol: 'blackhole' }],
        routing: { rules: [{ network: 'tcp,udp', outboundTag: 'proxy' }] }
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    input.metadata.domainRules.directFallback = true;
    const render = async () => JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }))[0];
    const config = await render();
    assert.deepEqual(config.routing.rules, [
        { domain: ['domain:t.me'], outboundTag: 'proxy' },
        { ip: ['149.154.160.0/20', '2001:b28:f23d::/48'], outboundTag: 'proxy' },
        { network: 'tcp,udp', outboundTag: '_remnacust-direct' },
    ]);
    assert.deepEqual(config.outbounds.find(outbound => outbound.tag === '_remnacust-direct'), {
        tag: '_remnacust-direct', protocol: 'freedom',
    });
    assert.equal(template.outbounds.length, 1);
    input.metadata.domainRules.domains = [];
    assert.deepEqual((await render()).routing.rules, [
        { network: 'tcp,udp', outboundTag: '_remnacust-direct' },
    ]);
});

test('split DNS resolves direct destinations locally and forwards VPN hostnames for node resolution', async () => {
    const template = {
        inbounds: [],
        dns: { servers: ['localhost'] },
        outbounds: [{ tag: 'template-direct', protocol: 'freedom', settings: { domainStrategy: 'ForceIPv4' } }],
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    input.metadata.domainRules.directFallback = true;
    input.clientOverrides.mapper.xrayJson = { targetStrategy: 'UseIP' };
    const [config] = JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }));
    assert.equal(config.outbounds.find(outbound => outbound.tag === 'proxy').targetStrategy, 'AsIs');
    assert.equal(config.outbounds.find(outbound => outbound.tag === 'remnacust-direct').settings.domainStrategy, 'UseIP');
    assert.deepEqual(config.outbounds.find(outbound => outbound.tag === 'template-direct'), template.outbounds[0]);
    assert.deepEqual(config.dns, template.dns);
});

test('OpenAI Voice ranges match only UDP 3478 and leave disabled and unrelated host rules intact', async () => {
    const template = {
        inbounds: [],
        outbounds: [{ tag: 'dns-out', protocol: 'dns' }, { tag: 'template-block', protocol: 'blackhole' }],
        routing: { rules: [{ port: '53', outboundTag: 'dns-out' }, { network: 'tcp,udp', outboundTag: 'template-block' }] },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    const generate = async () =>
        JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }))[0];
    input.metadata.domainRules = {
        mode: 'ALLOW_ONLY',
        domains: ['chatgpt.com', 'openai.com', 'oaistatic.com', 'oaiusercontent.com'],
        directFallback: true,
    };
    const config = await generate();
    assert.ok(openAiVoice.ranges.length > 0 && openAiVoice.ranges.length <= 4096);
    assert.equal(new Set(openAiVoice.ranges).size, openAiVoice.ranges.length);
    assert.deepEqual(config.routing.rules.slice(1), [
        { network: 'udp', port: '3478', ip: openAiVoice.ranges, outboundTag: 'proxy' },
        { port: '53', outboundTag: 'dns-out' },
        { network: 'tcp,udp', outboundTag: 'remnacust-direct' },
    ]);
    assert.deepEqual(config.routing.rules[0].domain, input.metadata.domainRules.domains.map(value => 'domain:' + value));
    input.metadata.domainRules.directFallback = false;
    assert.equal((await generate()).routing.rules.some(rule => rule.port === '3478'), false);
    input.metadata.domainRules.directFallback = true;
    input.metadata.domainRules.domains = ['discord.com'];
    assert.equal((await generate()).routing.rules.some(rule => rule.port === '3478'), false);
    assert.equal(template.routing.rules.length, 2);
});

test('the renderer isolates inactive JSON by account status and expiry without changing active templates', async () => {
    for (const [status, expired, expected] of [['EXPIRED', false, true], ['FROZEN', false, true], ['DISABLED', false, true], ['LIMITED', false, true], ['ACTIVE', true, true], ['ACTIVE', false, false]]) {
        const renderer = Object.create(RenderTemplatesService.prototype);
        renderer.resolveProxyConfigService = { resolveProxyConfig: async () => [host()] };
        let actual;
        renderer.xrayJsonGeneratorService = { generateConfig: async options => { actual = options.subscriptionInactive; return '[]'; } };
        await renderer.generateSubscription({
            user: { id: 42n, status, expireAt: new Date(expired ? 0 : Date.now() + 86400000) },
            srrContext: { matchedResponseType: 'XRAY_JSON', userAgent: 'fixture', subscriptionSettings: {} },
        });
        assert.equal(actual, expected, `${status}, expired=${expired}`);
    }
});

test('a host allowlist takes priority over template blocks and passes the sniffed hostname to the node', async () => {
    const template = {
        inbounds: [{ protocol: 'socks', sniffing: { enabled: true, routeOnly: true, destOverride: ['tls'], domainsExcluded: ['t.me'] } }],
        outbounds: [{ tag: 'template-block', protocol: 'blackhole' }],
        routing: { script: 'template.lua', rules: [{ domain: ['domain:t.me'], outboundTag: 'template-block' }] },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    input.metadata.domainRules.directFallback = true;
    const [config] = JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }));
    const sniffing = config.inbounds[0].sniffing;
    assert.equal(sniffing.enabled, true);
    assert.equal(sniffing.routeOnly, false);
    assert.deepEqual(sniffing.destOverride, ['tls', 'http', 'quic']);
    assert.deepEqual(sniffing.ipsExcluded, ['149.154.160.0/20', '2001:b28:f23d::/48']);
    assert.deepEqual(sniffing.domainsExcluded, []);
    assert.equal(config.routing.script, undefined);
    assert.deepEqual(config.routing.rules[0], { domain: ['domain:t.me'], outboundTag: 'proxy' });
    assert.equal(config.routing.rules.at(-1).outboundTag, 'remnacust-direct');
    assert.equal(template.inbounds[0].sniffing.routeOnly, true);
});

test('a host restriction also takes priority in a template with an injected virtual outbound', async () => {
    const template = {
        outbounds: [{ tag: 'template-block', protocol: 'blackhole' }],
        remnawave: { addVirtualHostAsOutbound: true },
        routing: { rules: [{ domain: ['domain:t.me'], outboundTag: 'template-block' }] },
    };
    const generator = new XrayJsonGeneratorService({ getCachedTemplateByType: async () => template });
    const input = host();
    delete input.clientOverrides.xrayJsonTemplate;
    input.metadata.domainRules.directFallback = true;
    const [config] = JSON.parse(await generator.generateConfig({ hosts: [input], isExtendedClient: false }));
    assert.equal(config.routing.rules[0].outboundTag, 'proxy');
    assert.equal(config.routing.rules.at(-1).outboundTag, 'remnacust-direct');
});
