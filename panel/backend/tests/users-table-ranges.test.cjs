const assert = require('node:assert/strict');
const test = require('node:test');
const { database, source, userFilter } = require('./upstream-filter-fixture.cjs');

test('expiry sorting uses the filtered date and breaks ties after explicit sort columns', async () => {
    let query;
    const { UsersRepository } = source('modules/users/repositories/users.repository.ts', {
        './user-subscription-domain-query': { userSubscriptionDomainSelection: () => 'users.id' },
        '@common/helpers/kysely': {
            paginateQuery: async (builder, { offset, limit }) => {
                query = builder.limit(limit).offset(offset).compile();
                return { rows: [], count: 0 };
            },
        },
    });
    const repository = Object.create(UsersRepository.prototype);
    repository.qb = { kysely: database() };
    repository.includeActiveInternalSquads = () => 'users.id';
    for (const desc of [true, false]) {
        await repository.getAllUsers({
            start: 5,
            size: 5,
            filters: [{ id: 'expireAt', value: ['2026-01-01T00:00:00Z', null] }],
            filterModes: { expireAt: 'between' },
            sorting: [{ id: 'expireAt', desc }, { id: 'username', desc: false }],
        });
        const [filter, order] = query.sql.split(' order by ');
        const projection = filter.split(' where ')[1].split(' >= ')[0];
        assert.match(projection, /users\.frozen_at IS NOT NULL/);
        assert.equal(
            order,
            `${projection} ${desc ? 'desc' : 'asc'} nulls last, "username" asc nulls last, "users"."id" desc limit $2 offset $3`,
        );
    }
});

test('expiration ranges use the same projected expiration as sorting and preserve UTC boundaries', () => {
    const from = '2026-12-10T00:00:00.000+03:00';
    const to = '2026-12-10T20:59:59.999Z';
    const { sql, parameters } = userFilter(database(), 'expireAt', [from, to], 'between').compile();
    assert.match(sql, /CASE WHEN users.status = 'FROZEN'.* >= \$1::timestamptz AT TIME ZONE 'UTC'/);
    assert.match(sql, / <= \$2::timestamptz AT TIME ZONE 'UTC'/);
    assert.deepEqual(parameters, ['2026-12-09T21:00:00.000Z', to]);
});

test('used traffic accepts one-sided bounds without losing bigint precision', () => {
    const { sql, parameters } = userFilter(
        database(), 'usedTrafficBytes', [null, '9007199254740993'], 'between',
    ).compile();
    assert.match(sql, /"user_traffic"\."used_traffic_bytes" <= \$1/);
    assert.deepEqual(parameters, [9007199254740993n]);

    const zero = userFilter(database(), 'usedTrafficBytes', ['0', null], 'between').compile();
    assert.deepEqual(zero.parameters, [0n]);
});

test('invalid range inputs are rejected without sending casts or comparisons to PostgreSQL', () => {
    for (const [column, range] of [
        ['expireAt', ['2026-02-30T00:00:00.000Z', null]],
        ['expireAt', '2026-12-10'],
        ['expireAt', ['0000-01-01T00:00:00Z', null]],
        ['usedTrafficBytes', ['9223372036854775808', null]],
        ['usedTrafficBytes', ['-1', null]],
        ['usedTrafficBytes', ['1', '2', '3']],
    ]) {
        const { sql, parameters } = userFilter(database(), column, range, 'between').compile();
        assert.match(sql, / where false$/);
        assert.deepEqual(parameters, []);
    }
});
