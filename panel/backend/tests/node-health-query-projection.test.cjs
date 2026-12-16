const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const load = require('./load-typescript.cjs');

const root = path.join(__dirname, '../src/modules/nodes');
const { NodesRepository } = load(path.join(root, 'repositories/nodes.repository.ts'), {
    '@common/database': {},
    '@common/axios': {},
    '@common/helpers/kysely/get-kysely-uuid': {},
    '@common/helpers/kysely/values': {},
    '../../../../libs/contract/models/node-control-addresses.schema': {},
    '../entities/nodes.entity': {},
    '../node-control-addresses': {},
    '../node-ip-inventory': {},
    '../nodes.converter': {},
});

const queryModule = load(path.join(root, 'queries/get-node-by-uuid/get-node-by-uuid.query.ts'));
const { GetNodeByUuidHandler } = load(
    path.join(root, 'queries/get-node-by-uuid/get-node-by-uuid.handler.ts'),
    {
        './get-node-by-uuid.query': queryModule,
        '../../repositories/nodes.repository': { NodesRepository },
        '@common/types': {
            ok: (response) => ({ isOk: true, response }),
            fail: () => ({ isOk: false }),
        },
        '@libs/contracts/constants': { ERRORS: {} },
    },
);

test('node health checks select only the state needed for revision fencing and retries', async () => {
    const uuid = '11111111-1111-4111-8111-111111111111';
    const state = {
        isConnected: true,
        isConnecting: false,
        isDisabled: false,
        controlRevision: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        lastStatusMessage: null,
    };
    const seen = [];
    const repository = new NodesRepository({
        tx: {
            nodes: {
                findUnique: async (query) => {
                    seen.push(query);
                    return state;
                },
            },
        },
    });
    let fullReads = 0;
    repository.findByUUID = async () => {
        fullReads++;
        return state;
    };
    const handler = new GetNodeByUuidHandler(repository);
    const { GetNodeByUuidQuery } = queryModule;
    assert.deepEqual(await handler.execute(new GetNodeByUuidQuery(uuid, 'health')), {
        isOk: true,
        response: state,
    });
    assert.equal(fullReads, 0);
    assert.deepEqual(seen, [
        {
            where: { uuid },
            select: Object.fromEntries(Object.keys(state).map((key) => [key, true])),
        },
    ]);
    await handler.execute(new GetNodeByUuidQuery(uuid));
    assert.equal(fullReads, 1);
});
