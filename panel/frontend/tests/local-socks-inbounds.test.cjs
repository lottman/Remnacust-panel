const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const load = require('../../backend/tests/load-typescript.cjs')

const { localSocksInbounds } = load(path.join(__dirname,
    '../src/shared/_modals/nodes/nodes-config-profiles-drawer/local-socks-inbounds.ts'))

test('node picker extracts both local authentication modes while omitting credentials', () => {
    const result = localSocksInbounds({ inbounds: [
        { protocol: 'socks', tag: 'IN(LOCAL-PROXY)', listen: '127.0.0.1', port: 2080,
            settings: { auth: 'noauth', udp: true } },
        { protocol: 'socks', tag: 'LOCAL-AUTH', listen: '::1', port: '2081',
            settings: { auth: 'password', accounts: [{ user: 'fixture-user', pass: 'fixture-password' }] } },
        { protocol: 'mixed', tag: 'LOCAL-MIXED', listen: '127.0.0.1', port: 2082 },
        { protocol: 'socks', tag: 'DOCKER-BRIDGE', listen: '172.18.0.1', port: 2080,
            settings: { auth: 'password', accounts: [{ user: 'fixture-user', pass: 'fixture-password' }] } },
        { protocol: 'mixed', tag: 'BRIDGE-NOAUTH', listen: '172.18.0.1', port: 2080 },
        { protocol: 'mixed', tag: 'NOT-A-LITERAL', listen: '172.18.0.1.example.com', port: 2080,
            settings: { auth: 'password' } },
        { protocol: 'socks', tag: 'LEGACY-PUBLIC', listen: '0.0.0.0', port: 2083 },
        { protocol: 'vless', tag: 'VLESS', listen: '127.0.0.1', port: 443 },
        null
    ] })
    assert.deepEqual(JSON.parse(JSON.stringify(result)), [
        { tag: 'IN(LOCAL-PROXY)', endpoint: '127.0.0.1:2080', protocol: 'socks', auth: 'noauth' },
        { tag: 'LOCAL-AUTH', endpoint: '[::1]:2081', protocol: 'socks', auth: 'password' },
        { tag: 'LOCAL-MIXED', endpoint: '127.0.0.1:2082', protocol: 'mixed', auth: 'noauth' },
        { tag: 'DOCKER-BRIDGE', endpoint: '172.18.0.1:2080', protocol: 'socks', auth: 'password' }
    ])
    assert.equal(localSocksInbounds({ inbounds: {} }).length, 0)
})
