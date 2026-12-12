const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const load = require('./load-typescript.cjs');

test('local images and startup notifications use the package version by default', () => {
    const root = path.resolve(__dirname, '../../..');
    const { version } = require('../package.json');
    const { configSchema } = load(
        path.resolve(__dirname, '../src/common/config/app-config/config.schema.ts'),
        { '@common/utils/short-uuid': { compileShortUuidPattern: () => /test/ } },
    );
    const field = configSchema.shape.__RW_METADATA_VERSION;
    assert.equal(field.parse(undefined), version);
    assert.equal(field.parse('custom'), 'custom');
    for (const component of ['panel', 'subscription-page']) {
        const dockerfile = fs.readFileSync(path.join(root, component, 'Dockerfile'), 'utf8');
        const label = dockerfile.match(/^LABEL org\.opencontainers\.image\.version="([^"]+)"/m);
        assert.equal(label?.[1], version, component);
        if (component === 'panel') {
            assert.equal(dockerfile.match(/^ARG __RW_METADATA_VERSION=(\S+)/m)?.[1], version);
        }
    }
});
