const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { AxiosError } = require('axios');
require('reflect-metadata');
const load = require('./load-typescript.cjs');
const { GeofilesController } = load(
    path.join(__dirname, '../src/modules/subscription/geofiles.controller.ts'),
    { '@common/axios/axios.service': {} },
);

for (const [code, status, expected] of [
    ['ERR_TLS_CERT_ALTNAME_INVALID', undefined, 503],
    ['CERT_HAS_EXPIRED', undefined, 503],
    ['EPIPE', undefined, 503],
    ['ECONNRESET', undefined, 503],
    ['ERR_BAD_REQUEST', 408, 503],
    ['ERR_BAD_REQUEST', 429, 503],
    ['ERR_BAD_RESPONSE', 502, 503],
    ['ERR_BAD_REQUEST', 404, 404],
    ['ERR_BAD_REQUEST', 403, 404],
]) {
    test(`geofile upstream ${code} ${status ?? 'without HTTP response'} returns ${expected}`, async () => {
        const headers = {};
        const response = Object.assign(new EventEmitter(), {
            set(key, value) { headers[key] = value; },
            status(value) { this.code = value; return this; },
            end(body) { assert.equal(body, undefined); },
        });
        const controller = new GeofilesController({
            geofileAxiosInstance: {
                async request() {
                    throw new AxiosError('upstream fixture', code, undefined, {}, status ? { status } : undefined);
                },
            },
        });
        await controller.download('a'.repeat(34), 'latest.dat', undefined, { headers: {}, method: 'GET' }, response);
        assert.equal(response.code, expected);
        assert.equal(headers['Cache-Control'], 'no-store');
        assert.equal(headers['Retry-After'], expected === 503 ? '2' : undefined);
        assert.equal(response.listenerCount('close'), 0);
    });
}
