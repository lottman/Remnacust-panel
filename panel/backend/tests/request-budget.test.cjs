const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const http = require('node:http');
const { sign, verify } = require('jsonwebtoken');
const { UnauthorizedException } = require('@nestjs/common');
const load = require('./load-typescript.cjs');
const { boundedJsonParser } = load(
    path.join(__dirname, '../src/common/middlewares/bounded-json.middleware.ts'),
    { '@libs/contracts/constants': { ROLE: { ADMIN: 'ADMIN', API: 'API' } } },
);
test('large JSON requires early authorization; parsing never grants route permission', async () => {
    const app = express();
    app.use(
        boundedJsonParser(async (request) => {
            let user;
            try {
                user = verify(request.headers.authorization?.slice(7) ?? '', 'test-secret', {
                    algorithms: ['HS256'],
                });
            } catch {
                throw new UnauthorizedException();
            }
            if (!user.uuid || !['ADMIN', 'API'].includes(user.role))
                throw new UnauthorizedException();
        }),
    );
    app.post('/api/test', (req, res) => res.status(403).json({ parsed: true }));
    app.use((error, req, res, _next) => res.status(error.status || 500).end());
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const url = `http://127.0.0.1:${server.address().port}/api/test`;
    try {
        const large = JSON.stringify({ value: 'x'.repeat(1024 * 1024 + 10) });
        for (const token of [
            '',
            sign({ uuid: 'id', role: 'ADMIN' }, 'wrong-secret'),
            sign({ uuid: 'id', role: 'ADMIN', exp: 1 }, 'test-secret'),
            sign({ uuid: 'id', role: 'USER' }, 'test-secret'),
        ]) {
            await new Promise((resolve, reject) => {
                const request = http.request(
                    url,
                    {
                        method: 'POST',
                        headers: {
                            'content-type': 'application/json',
                            'content-length': Buffer.byteLength(large),
                            Authorization: `Bearer ${token}`,
                        },
                        timeout: 2000,
                    },
                    (response) => {
                        assert.equal(response.statusCode, 401);
                        assert.equal(response.headers.connection, 'close');
                        response.resume();
                        response.on('end', resolve);
                    },
                );
                request.on('error', reject);
                request.on('timeout', () =>
                    request.destroy(new Error('Unauthorized body was awaited')),
                );
                request.flushHeaders();
            });
        }
        for (const role of ['API', 'ADMIN']) {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    Authorization: `Bearer ${sign({ uuid: 'id', role }, 'test-secret', { expiresIn: 60 })}`,
                },
                body: large,
            });
            assert.equal(response.status, 403);
            assert.equal((await response.json()).parsed, true);
        }
        const normal = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{"username":"test"}',
        });
        assert.equal(normal.status, 401);
        await normal.arrayBuffer();
    } finally {
        await new Promise((r) => server.close(r));
    }
});

test('only an authorized configuration write can use the larger API JSON budget', async () => {
    const app = express();
    app.use(
        boundedJsonParser(async (request) => {
            request.user = verify(request.headers.authorization.slice(7), 'test-secret', {
                algorithms: ['HS256'],
            });
        }),
    );
    app.patch('/api/config-profiles', (req, res) => res.json({ length: req.body.value.length }));
    app.patch('/api/users', (req, res) => res.json({ length: req.body.value.length }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const value = 'x'.repeat(8 * 1024 * 1024);
    const body = JSON.stringify({ value });
    const authorization = (scopes) =>
        `Bearer ${sign({ role: 'API', scopes }, 'test-secret', { expiresIn: 60 })}`;
    try {
        for (const [route, scopes] of [
            ['/api/config-profiles', ['config-profiles:read']],
            ['/api/config-profiles', ['config-profiles:update']],
            ['/api/users', ['users:write']],
        ]) {
            const result = await new Promise((resolve, reject) => {
                const request = http.request(
                    origin + route,
                    {
                        method: 'PATCH',
                        headers: {
                            'content-type': 'application/json',
                            'content-length': Buffer.byteLength(body),
                            authorization: authorization(scopes),
                        },
                        timeout: 2000,
                    },
                    (response) => {
                        response.resume();
                        response.on('end', () =>
                            resolve([response.statusCode, response.headers.connection]),
                        );
                    },
                );
                request.on('error', reject);
                request.on('timeout', () =>
                    request.destroy(new Error('Rejected body was awaited')),
                );
                request.flushHeaders();
            });
            assert.deepEqual(result, [413, 'close']);
        }
        const response = await fetch(origin + '/api/config-profiles', {
            method: 'PATCH',
            headers: {
                'content-type': 'application/json',
                authorization: authorization(['config-profiles:update', 'config-profiles:get']),
            },
            body,
        });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { length: value.length });
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
});

test('large authenticated requests release their admission slot when the connection closes', async () => {
    const app = express();
    const entered = [];
    app.use(
        boundedJsonParser(async (request) => {
            request.user = { role: 'ADMIN' };
            const notify = entered.shift();
            if (notify) setImmediate(notify);
        }),
    );
    app.post('/api/test', (req, res) => res.json(req.body));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/test`;
    const closeEvents = [];
    const sockets = [];
    server.on('connection', (socket) => {
        closeEvents.push(new Promise((resolve) => socket.once('close', resolve)));
    });
    const occupySlot = async () => {
        const admitted = new Promise((resolve) => entered.push(resolve));
        const request = http.request(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'content-length': 8 * 1024 * 1024 + 1 },
        });
        request.on('error', () => {});
        sockets.push(request);
        request.flushHeaders();
        await admitted;
        return request;
    };
    const chunked = () =>
        new Promise((resolve, reject) => {
            const request = http.request(
                url,
                {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'transfer-encoding': 'chunked',
                    },
                },
                (response) => {
                    response.resume();
                    response.on('end', () =>
                        resolve([response.statusCode, response.headers['retry-after']]),
                    );
                },
            );
            request.on('error', reject);
            request.end('{}');
        });
    try {
        const first = await occupySlot();
        await occupySlot();
        assert.deepEqual(await chunked(), [503, '1']);
        first.destroy();
        await closeEvents[0];
        assert.deepEqual(await chunked(), [200, undefined]);
    } finally {
        for (const request of sockets) request.destroy();
        await new Promise((resolve) => server.close(resolve));
    }
});
