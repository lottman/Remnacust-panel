const assert = require('node:assert/strict');
const test = require('node:test');
const { source } = require('./upstream-filter-fixture.cjs');

const { ResolveProxyConfigService } = source(
    'modules/subscription-template/resolve-proxy/resolve-proxy-config.service.ts',
    {
        '@libs/contracts/constants': { SECURITY_LAYERS: { DEFAULT: 'DEFAULT' } },
        './utils': {
            ...source('modules/subscription-template/resolve-proxy/utils/override.util.ts'),
            ...source('modules/subscription-template/resolve-proxy/utils/to-non-empty-record.util.ts'),
        },
    },
);
const resolver = new ResolveProxyConfigService({ getOrThrow: () => 'sub.example.test' }, {});
resolver.nanoid = () => 'chosen';

for (const security of ['tls', 'reality']) {
    test(`${security} uses the selected host name and respects SNI overrides`, () => {
        const resolve = (host, name, address = 'second.example.test') =>
            resolver.resolveSecurity(
                { security, tlsSettings: { serverName: name }, realitySettings: { serverNames: [name] } },
                { securityLayer: 'DEFAULT', address: 'first.example.test,second.example.test', ...host },
                'entry', new Map(), new Map(), address,
            ).securityOptions.serverName;
        assert.equal(resolve({}), 'second.example.test');
        assert.equal(resolve({}, undefined, '192.0.2.1'), '');
        assert.equal(resolve({}, undefined, '2001:db8::1'), '');
        assert.equal(resolve({}, 'origin.example.test'), 'origin.example.test');
        assert.equal(resolve({ sni: 'custom.example.test' }, 'origin.example.test'), 'custom.example.test');
        assert.equal(resolve({ overrideSniFromAddress: true }, 'origin.example.test'), 'second.example.test');
        assert.equal(resolve({ keepSniBlank: true, overrideSniFromAddress: true }, 'origin.example.test'), '');
    });
}

test('a selected wildcard in a list is expanded once for addresses and SNI', () => {
    const list = '*.example.test, *.example.test';
    const address = resolver.resolveRandomizedValue(list);
    assert.equal(address, 'chosen.example.test');
    assert.equal(resolver.resolveFinalServerName({ sni: list }, undefined, address), address);
    assert.equal(resolver.resolveFinalServerName({ address: list }, undefined, address), address);
});
