const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { generateKeyPairSync } = require('node:crypto');
const { sign } = require('jsonwebtoken');
const load = require('./load-typescript.cjs');
const { exchangeTelegramCode, verifyTelegramIdToken } = load(
    path.join(__dirname, '../src/modules/auth/telegram-oidc.ts'),
);

test('Telegram exchanges the code with the registered callback, client ID and PKCE verifier', async () => {
    const endpoint = 'https://panel.example.test/oauth2/callback/telegram';
    const result = await exchangeTelegramCode({
        async post(url, body, options) {
            assert.equal(url, 'https://oauth.telegram.org/token');
            assert.equal(options.maxRedirects, 0);
            assert.deepEqual(options.auth, { username: 'test-client', password: 'test-secret' });
            assert.deepEqual(Object.fromEntries(new URLSearchParams(body)), {
                grant_type: 'authorization_code', code: 'test-code', redirect_uri: endpoint,
                client_id: 'test-client', code_verifier: 'test-verifier',
            });
            return { data: { id_token: 'fixture' } };
        },
    }, 'test-client', 'test-secret', endpoint, 'test-code', 'test-verifier');
    assert.equal(result, 'fixture');
});

test('Telegram accepts a signed token for the configured audience using the official key source', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture', alg: 'RS256' };
    const http = { async get(url, options) {
        assert.equal(url, 'https://oauth.telegram.org/.well-known/jwks.json');
        assert.equal(options.maxRedirects, 0);
        return { data: { keys: [jwk] } };
    } };
    const token = sign({ id: 12345 }, privateKey, {
        algorithm: 'RS256', keyid: 'fixture', audience: 'test-client',
        issuer: 'https://oauth.telegram.org', subject: 'fixture-user', expiresIn: 60,
    });
    await verifyTelegramIdToken(http, token, 'test-client');
    await assert.rejects(verifyTelegramIdToken(http, token, 'other-client'), /audience/);
});
