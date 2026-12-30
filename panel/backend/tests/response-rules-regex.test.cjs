const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const load = require('./load-typescript.cjs');
const constants = require('../libs/contract/build/backend/constants');
const bounded = load(path.join(__dirname, '../src/common/utils/bounded-regex.ts'));
const { ResponseRulesMatcherService } = load(
    path.join(
        __dirname,
        '../src/modules/subscription-response-rules/services/response-rules-matcher.service.ts',
    ),
    { '@libs/contracts/constants': constants, '@common/utils/bounded-regex': bounded },
);
const matcher = new ResponseRulesMatcherService();
test.after(() => bounded.configuredRegex.close());
const rules = (pattern, operator = 'REGEX', caseSensitive = false) => ({
    rules: [
        {
            enabled: true,
            operator: 'AND',
            responseType: 'XRAY_JSON',
            conditions: [{ headerName: 'user-agent', operator, value: pattern, caseSensitive }],
        },
    ],
});

test('case-insensitive regex preserves escapes and evaluates only with the i flag', async () => {
    for (const [pattern, value, expected] of [
        ['^\\D+$', 'Client', true],
        ['^\\D+$', '123', false],
        ['^\\S+$', 'Client', true],
        ['^\\S+$', ' ', false],
        ['^\\W+$', '?!', true],
        ['^\\W+$', 'Client', false],
        ['^Client$', 'CLIENT', true],
    ]) {
        assert.equal(
            (await matcher.matchRules(rules(pattern), { 'user-agent': value })).matched,
            expected,
            `${pattern} with ${JSON.stringify(value)}`,
        );
        assert.equal(
            (await matcher.matchRules(rules(pattern, 'NOT_REGEX'), { 'user-agent': value }))
                .matched,
            !expected,
            `NOT_REGEX ${pattern}`,
        );
    }
    assert.equal(
        (await matcher.matchRules(rules('^Client$', 'REGEX', true), { 'user-agent': 'CLIENT' }))
            .matched,
        false,
    );
});

test('a hostile header cannot leave the main API thread inside regex backtracking', async () => {
    const fixture = `
        const load = require(${JSON.stringify(path.join(__dirname, 'load-typescript.cjs'))});
        const constants = require(${JSON.stringify(path.join(__dirname, '../libs/contract/build/backend/constants'))});
        const bounded = load(${JSON.stringify(path.join(__dirname, '../src/common/utils/bounded-regex.ts'))});
        const { ResponseRulesMatcherService } = load(${JSON.stringify(
            path.join(
                __dirname,
                '../src/modules/subscription-response-rules/services/response-rules-matcher.service.ts',
            ),
        )},
            { '@libs/contracts/constants': constants, '@common/utils/bounded-regex': bounded });
        process.once('message', () => { (async () => {
            let responsive = false;
            setTimeout(() => responsive = true, 10);
            const result = await new ResponseRulesMatcherService().matchRules(
                ${JSON.stringify(rules('^(a+)+$', 'NOT_REGEX', true))}, { 'user-agent': 'a'.repeat(100) + '!' });
            if (!responsive || result.responseType !== 'BLOCK') throw new Error('Unsafe regex must fail closed without blocking timers');
            await bounded.configuredRegex.close();
            console.log('bounded');
        })().catch(() => process.exitCode = 1).finally(() => process.disconnect()); });
        process.send('ready');
    `;
    const child = spawn(process.execPath, ['-e', fixture], {
        stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
        windowsHide: true,
    });
    let phase = 'startup',
        timedOut = false,
        stdout = '',
        stderr = '';
    const expire = () => {
        timedOut = true;
        child.kill('SIGKILL');
    };
    let timer = setTimeout(expire, 30000);
    child.stdout.on('data', (data) => {
        stdout = (stdout + data).slice(-65536);
    });
    child.stderr.on('data', (data) => {
        stderr = (stderr + data).slice(-65536);
    });
    try {
        await new Promise((resolve, reject) => {
            child.once('error', reject);
            child.once('message', (message) => {
                if (message !== 'ready') {
                    child.kill('SIGKILL');
                    reject(new Error('Missing regex fixture readiness'));
                    return;
                }
                clearTimeout(timer);
                phase = 'evaluation';
                timer = setTimeout(expire, 3000);
                child.send('run', (error) => {
                    if (error) reject(error);
                });
            });
            child.once('close', (code, signal) => {
                try {
                    assert.equal(timedOut, false, `Regex fixture exceeded its ${phase} timeout`);
                    assert.equal(phase, 'evaluation');
                    assert.equal(code, 0, stderr || `Regex fixture exited with ${signal}`);
                    assert.match(stdout, /bounded/);
                    resolve();
                } catch (error) {
                    reject(error);
                }
            });
        });
    } finally {
        clearTimeout(timer);
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
});

test('invalid and oversized expressions fail closed before a permissive fallback', async () => {
    for (const pattern of ['[', 'a'.repeat(2049)]) {
        const config = rules(pattern, 'NOT_REGEX');
        config.rules.push({
            enabled: true,
            operator: 'OR',
            responseType: 'BROWSER',
            conditions: [],
        });
        const result = await matcher.matchRules(config, { 'user-agent': 'Client' });
        assert.equal(result.responseType, 'BLOCK');
    }
});

test('regex pool bounds concurrency, admission and recovery after a timeout', async () => {
    const pool = new bounded.BoundedRegexPool(2, 4, 50, 1000);
    try {
        const tasks = Array.from({ length: 12 }, () => pool.test('^(a+)+$', 'a'.repeat(100) + '!'));
        assert.equal(pool.workers, 2);
        assert.equal(pool.pending, 4);
        assert((await Promise.allSettled(tasks)).every((result) => result.status === 'rejected'));
        assert.equal(await pool.test('^Client$', 'Client'), true);
        assert.equal(pool.pending, 0);
        assert(pool.workers <= 2);
    } finally {
        await pool.close();
    }
    await assert.rejects(pool.test('x', 'x'), bounded.RegexBudgetError);
});

test('regex evaluation shares an absolute deadline instead of resetting it per condition', async () => {
    const pool = new bounded.BoundedRegexPool(1, 4, 1000, 1000);
    try {
        assert.equal(await pool.test('^Client$', 'Client'), true);
        const deadline = Date.now() + 40;
        await assert.rejects(
            pool.test('^(a+)+$', 'a'.repeat(100) + '!', '', deadline),
            bounded.RegexBudgetError,
        );
        await assert.rejects(
            pool.test('^Client$', 'Client', '', deadline),
            bounded.RegexBudgetError,
        );
    } finally {
        await pool.close();
    }
});

test('subscription injector uses the same bounded regex for remarks and tags', async () => {
    const { XrayJsonGeneratorService } = load(
        path.join(
            __dirname,
            '../src/modules/subscription-template/generators/xray-json.generator.service.ts',
        ),
        {
            '@common/utils': {},
            '@common/utils/bounded-regex': bounded,
            '../host-mapper': {},
            './client-pool': require('./client-pool-fixture.cjs').pool,
            '../generators/client-pool': require('./client-pool-fixture.cjs').pool,
            './inject-host-selection': load(
                path.join(
                    __dirname,
                    '../src/modules/subscription-template/generators/inject-host-selection.ts',
                ),
            ),
        },
    );
    const generator = new XrayJsonGeneratorService({});
    const host = {
        finalRemark: 'recipient',
        metadata: { uuid: 'r', isHidden: false, tags: ['LTE'] },
    };
    const hidden = { finalRemark: 'LTE', metadata: { uuid: 'h', isHidden: true, tags: ['LTE'] } };
    for (const type of ['remarkRegex', 'tagRegex']) {
        assert.deepEqual(
            await generator.resolveHosts(
                { selector: { type, pattern: '^LTE$' } },
                'HIDDEN',
                host,
                [host, hidden],
                Date.now() + 1000,
            ),
            [hidden],
        );
        const hostile = {
            ...hidden,
            finalRemark: 'a'.repeat(100) + '!',
            metadata: { ...hidden.metadata, tags: ['a'.repeat(100) + '!'] },
        };
        await assert.rejects(
            generator.resolveHosts(
                { selector: { type, pattern: '^(a+)+$' } },
                'HIDDEN',
                host,
                [host, hostile],
                Date.now() + 1000,
            ),
            bounded.RegexBudgetError,
        );
    }
});

test('a completed short regex survives delayed delivery while the API event loop is busy', async () => {
    const pool = new bounded.BoundedRegexPool(1, 4, 30, 1000);
    try {
        await pool.test('^Client$', 'Client');
        let result;
        await new Promise((resolve) =>
            setTimeout(() => {
                result = pool.test('^Client$', 'Client');
                result.catch(() => {});
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120);
                resolve();
            }, 0),
        );
        assert.equal(await result, true);
        assert.equal(pool.pending, 0);
    } finally {
        await pool.close();
    }
});

test('worker scheduling delay does not spend regex execution time, and late replies cannot finish the next task', async () => {
    const { EventEmitter } = require('node:events');
    class DelayedWorker extends EventEmitter {
        constructor() {
            super();
            setImmediate(() => this.emit('message', 'ready'));
        }
        unref() {}
        terminate() {
            setImmediate(() => this.emit('exit', 0));
            return Promise.resolve(0);
        }
        postMessage(task) {
            setTimeout(() => {
                if (!task.progress) {
                    this.emit('message', task.input === 'yes');
                    return;
                }
                const state = new Int32Array(task.progress, 0, 2),
                    clock = new BigInt64Array(task.progress, 8, 2);
                Atomics.store(clock, 0, process.hrtime.bigint());
                Atomics.store(state, 0, 1);
                Atomics.store(state, 1, task.input === 'yes' ? 1 : 0);
                Atomics.store(clock, 1, process.hrtime.bigint());
                Atomics.store(state, 0, 2);
                this.emit('message', { id: task.id });
                setImmediate(() => this.emit('message', { id: task.id }));
            }, 80);
        }
    }
    const { BoundedRegexPool } = load(
        path.join(__dirname, '../src/common/utils/bounded-regex.ts'),
        { 'node:worker_threads': { Worker: DelayedWorker } },
    );
    const pool = new BoundedRegexPool(1, 4, 30, 1000);
    try {
        const first = pool.test('^yes$', 'yes'),
            second = pool.test('^yes$', 'no');
        assert.deepEqual(await Promise.all([first, second]), [true, false]);
        assert.equal(pool.pending, 0);
    } finally {
        await pool.close();
    }
});
