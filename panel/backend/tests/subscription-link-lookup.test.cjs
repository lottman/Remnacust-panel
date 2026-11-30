const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./load-typescript.cjs');
const { REQUEST_TEMPLATE_TYPE_VALUES } = require('../libs/contract/build/backend/constants');
const { subscriptionKeyFromLink } = load(
    path.join(__dirname, '../src/common/utils/subscription-link-lookup.ts'),
    { '@libs/contracts/constants': { REQUEST_TEMPLATE_TYPE_VALUES } },
);
const uuid = '3b937dea-247c-41d7-a895-17e7cc257921';
const domains = [
    { domain: 'primary.example', path: '/member' },
    { domain: 'cdn.example', path: '/proxy/member', uuid, kind: 'CDN' },
    { domain: 'plain.example', path: '' },
];
const key = 'Subscription_Key-a1';
const device = 'a'.repeat(14) + '.' + 'b'.repeat(43);
const format = REQUEST_TEMPLATE_TYPE_VALUES[0];

test('exact subscription key is extracted from registered primary, CDN, device and client-format links', () => {
    for (const url of [
        `https://primary.example/member/${key}`,
        `https://PRIMARY.EXAMPLE:443/member/${key}/?download=1#title`,
        ` https://plain.example/${key}/${format} `,
        `https://cdn.example/proxy/member/${key}/device/${device}/${format}`,
        `https://cdn.example/proxy/member/cdn/${uuid}/${key}`,
    ])
        assert.equal(subscriptionKeyFromLink(url, domains), key);
});

test('unregistered, misrouted and ambiguous URLs never become lookup keys', () => {
    for (const url of [
        `https://evil.example/member/${key}`,
        `https://primary.example.evil.example/member/${key}`,
        `https://evil.example@primary.example/member/${key}`,
        `http://primary.example/member/${key}`,
        `https://primary.example:8443/member/${key}`,
        `https://primary.example/other/${key}`,
        `https://primary.example/other/../member/${key}`,
        `https://primary.example/member//${key}`,
        'https://primary.example/member/%2e%2e',
        `https://primary.example/member/${key}/device/invalid`,
        `https://primary.example/member/${key}/arbitrary`,
        `https://cdn.example/proxy/member/cdn/00000000-0000-0000-0000-000000000000/${key}`,
        `https://primary.example/member/cdn/${uuid}/${key}`,
    ])
        assert.equal(subscriptionKeyFromLink(url, domains), undefined, url);
});
