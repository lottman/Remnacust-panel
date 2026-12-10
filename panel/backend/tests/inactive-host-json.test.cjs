const test = require('node:test');
const assert = require('node:assert/strict');
const { source } = require('./upstream-filter-fixture.cjs');
const constants = require('../libs/contract/build/backend/constants');
const openAiVoice = require('../src/modules/subscription-template/generators/openai-voice-ranges.json');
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
