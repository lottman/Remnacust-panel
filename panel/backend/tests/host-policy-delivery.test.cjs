const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const load = require('./load-typescript.cjs');
const root = path.join(__dirname, '../src/common/host-policy');
function fixture(revisionAware = true) {
    const state = {
        active: false,
        events: [],
        failCommit: false,
        failSend: false,
        seen: [],
        recoveryProofs: [],
        caps: {
            version: 'xera-host-policy-v2',
            supported: true,
            policyRevisionsSupported: revisionAware,
            policyRevision: '9',
        },
    };
    const sql = (parts, ...values) => ({
        execute: async () => {
            if (parts.join('').includes('UPDATE nodes SET last_status_message=NULL')) {
                assert.equal(state.active, false);
                if (state.failWarning) throw new Error('notice storage unavailable');
                state.events.push(['clear-legacy', parts.join(''), values]);
                return { rows: [] };
            }
            if (parts.join('').includes('pg_try_advisory_xact_lock'))
                return { rows: [{ acquired: state.lockAvailable !== false }] };
            if (parts.join('').includes('xera_next_host_policy_revision')) {
                state.seen.push(values);
                return { rows: [{ revision: String(Math.max(42, Number(values[1]) + 1)) }] };
            }
            return { rows: [] };
        },
    });
    sql.join = (values) => values;
    const { HostPolicyService } = load(path.join(root, 'host-policy.service.ts'), {
        kysely: { sql },
        '@common/database': {},
        '@common/axios': {},
        '@common/raw-cache': {},
        '@common/config/app-config/typed-config.service': {},
        '@common/utils/host-identity': load(path.join(root, '../utils/host-identity.ts')),
        './host-policy-scopes': load(path.join(root, 'host-policy-scopes.ts')),
        './quota-policy': load(path.join(__dirname, '../src/common/host-policy/quota-policy.ts'), {kysely: {sql}}),
        './destination-rule': load(path.join(root, 'destination-rule.ts')),
    });
    const cache = require('./host-policy-cache.cjs')();
    const service = new HostPolicyService(
        { kysely: {} },
        {
            hostPolicy: async (_node, body, recoveryProof) => {
                if (!body) {
                    state.events.push('status');
                    return { isOk: true, response: state.caps };
                }
                state.events.push(['send', state.active, body]);
                state.recoveryProofs.push(recoveryProof);
                return state.failSend
                    ? { isOk: false }
                    : { isOk: true, response: { version: 'xera-host-policy-v2', applied: true } };
            },
        },
        cache,
        { getOrThrow: () => 'fixture-secret' },
        {
            isTransactionActive: () => state.active,
            withTransaction: async (_options, fn) => {
                state.active = true;
                state.events.push('begin');
                try {
                    const result = await fn();
                    if (state.failCommit) throw Error('commit failed');
                    state.events.push('commit');
                    return result;
                } finally {
                    state.active = false;
                }
            },
        },
    );
    service.scopes = async () => ({
        hosts: [],
        groups: [],
        identities: [],
        protectedInboundIds: new Set(),
    });
    return {
        state,
        service,
        cache,
        node: { uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', address: '127.0.0.1', port: 1 },
    };
}
test('upgraded core clears only its old compatibility warning after confirmed policy delivery', async () => {
    for (const revisionAware of [true, false]) {
        const { state, service, node } = fixture(revisionAware);
        state.caps.routedDeviceSpeedLimitsSupported = true;
        await service.syncNode(node);
        const clears = state.events.filter(event => Array.isArray(event) && event[0] === 'clear-legacy');
        assert.equal(clears.length, 1);
        assert.match(clears[0][1], /last_status_message='\[NODE_LEGACY_AUTOSELECT\]'/);
        assert.match(clears[0][1], /NOT is_disabled/);
        assert.match(clears[0][1], /address=.*port IS NOT DISTINCT FROM.*proxy_url IS NOT DISTINCT FROM/s);
        assert.deepEqual(clears[0][2], [node.uuid, node.address, node.port, null]);
        assert.ok(state.events.findIndex(event => Array.isArray(event) && event[0] === 'send') < state.events.indexOf(clears[0]));
    }
});

test('failed delivery and missing routed support never clear compatibility warnings', async () => {
    for (const failure of ['send', 'commit', 'missing', 'unsupported']) {
        const { state, service, node } = fixture();
        state.caps.routedDeviceSpeedLimitsSupported = true;
        if (failure === 'send') state.failSend = true;
        if (failure === 'commit') state.failCommit = true;
        if (failure === 'missing') delete state.caps.routedDeviceSpeedLimitsSupported;
        if (failure === 'unsupported') state.caps.routedDeviceSpeedLimitsSupported = false;
        if (['send', 'commit'].includes(failure)) await assert.rejects(service.syncNode(node));
        else await service.syncNode(node);
        assert.equal(state.events.some(event => Array.isArray(event) && event[0] === 'clear-legacy'), false);
    }
});

test('rechecking an expired capability cache clears a persistent pre-upgrade warning', async () => {
    const { state, service, node, cache } = fixture();
    await service.syncNode(node);
    state.caps.routedDeviceSpeedLimitsSupported = true;
    const saved = await cache.get(service.capabilityKey(node));
    saved.checkedAt = Date.now() - 60_001;
    await service.syncNode(node);
    assert.equal(state.events.filter(event => Array.isArray(event) && event[0] === 'clear-legacy').length, 1);
    assert.equal(state.events.filter(event => event === 'status').length, 2);
});

test('a notice storage failure does not turn an acknowledged policy into a failed delivery', async () => {
    const { state, service, node } = fixture();
    state.caps.routedDeviceSpeedLimitsSupported = true;
    state.failWarning = true;
    service.logger.warn = () => {};
    await service.syncNode(node);
    assert.equal(state.events.filter(event => Array.isArray(event) && event[0] === 'send').length, 1);
});

test('concurrent fleet refreshes coalesce and retain a follow-up pass for later mutations',async()=>{
    const {service}=fixture();let release;let passes=0;
    const gate=new Promise(resolve=>{release=resolve});
    service.synchronizeConnectedNodes=async()=>{passes++;if(passes===1)await gate;};
    const first=service.syncConnected();await Promise.resolve();const second=service.syncConnected();service.requestSync();
    assert.equal(passes,1,'Concurrent UI actions do not start parallel fleet scans');
    release();await Promise.all([first,second]);
    assert.equal(passes,2,'A mutation after the first scan began receives a new pass');
    await service.syncConnected();assert.equal(passes,3,'The finished task does not block later refreshes');
});
test('a burst before a fleet scan starts is served by a single pass',async()=>{
    const {service}=fixture();let passes=0;
    service.synchronizeConnectedNodes=async()=>{passes++;};
    await Promise.all(Array.from({length:100},()=>service.syncConnected()));
    assert.equal(passes,1);
});

test('node refreshes serialize locally and a change during delivery receives a new snapshot', async () => {
    const { service, node } = fixture();
    let release, passes = 0, active = 0, peak = 0;
    const gate = new Promise(resolve => { release = resolve; });
    service.applyNodePolicy = async () => {
        peak = Math.max(peak, ++active);
        if (++passes === 1) await gate;
        active--;
    };
    const first = service.syncNode(node);
    await Promise.resolve();
    const concurrent = Array.from({ length: 100 }, () => service.syncNode(node));
    assert.equal(passes, 1);
    release();
    await Promise.all([first, ...concurrent]);
    assert.equal(peak, 1);
    assert.equal(passes, 2);
    assert.equal(service.nodeSynchronizations.size, 0);
});

test('an occupied distributed policy lock refuses work without building a snapshot or posting policy', async () => {
    const { service, node, state } = fixture();
    state.lockAvailable = false;
    service.scopes = () => { throw Error('a losing worker must not scan identities'); };
    await assert.rejects(service.applyNodePolicy(node), { code: 'HOST_POLICY_BUSY' });
    assert.equal(state.events.some(event => Array.isArray(event) && event[0] === 'send'), false);
    state.lockAvailable = true;
    service.scopes = async () => ({ hosts: [], groups: [], identities: [], protectedInboundIds: new Set() });
    await service.syncNode(node);
});

test('a large node fleet cannot occupy every database connection with policy work', async () => {
    const { service, node } = fixture();
    let release, active = 0, peak = 0;
    const gate = new Promise(resolve => { release = resolve; });
    service.applyNodePolicy = async () => {
        peak = Math.max(peak, ++active);
        await gate;
        active--;
    };
    const requests = Array.from({ length: 32 }, (_, index) => service.syncNode({ ...node, uuid: 'node-' + index }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(active, 3);
    release();
    await Promise.all(requests);
    assert.equal(peak, 3);
    assert.equal(service.nodeSynchronizations.size, 0);
});

test('repeated hot-node mutations yield queue slots to the rest of a 32-node fleet', async () => {
    const { service, node } = fixture();
    const events = [], followups = [];
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    service.applyNodePolicy = async target => {
        events.push(target.uuid);
        if (events.length <= 3) await gate;
    };
    const first = Array.from({ length: 3 }, (_, i) => service.syncNode({ ...node, uuid: 'hot-' + i }));
    await new Promise(resolve => setImmediate(resolve));
    const cold = Array.from({ length: 29 }, (_, i) => service.syncNode({ ...node, uuid: 'cold-' + i }));
    for (let round = 0; round < 100; round++)
        for (let i = 0; i < 3; i++) followups.push(service.syncNode({ ...node, uuid: 'hot-' + i }));
    release();
    await Promise.all([...first, ...cold, ...followups]);
    assert.equal(events.length, 35);
    assert(events.slice(3, 32).every(id => id.startsWith('cold-')),
        'a follow-up must join the FIFO tail instead of retaining one of the three active slots');
    assert.equal(service.nodeSynchronizations.size, 0);
});

test('a successful caller does not wait indefinitely for later mutations', async () => {
    const { service, node } = fixture();
    let releaseFirst, releaseSecond, passes = 0;
    const firstGate = new Promise(resolve => { releaseFirst = resolve; });
    const secondGate = new Promise(resolve => { releaseSecond = resolve; });
    service.applyNodePolicy = async () => { if (++passes === 1) await firstGate; else await secondGate; };
    const first = service.syncNode(node);
    await new Promise(resolve => setImmediate(resolve));
    const second = service.syncNode(node);
    releaseFirst();
    await Promise.race([first, new Promise((_, reject) => setTimeout(() => reject(Error('first caller starved')), 2000))]);
    releaseSecond();
    await second;
    assert.equal(passes, 2);
});

test('native Remnawave nodes accept basic configurations but never bypass saved host restrictions', async () => {
    for (const restricted of [false, true]) {
        const { service, node, state } = fixture();
        service.axios.hostPolicy = async () => ({ isOk: false, code: 'NODE_HTTP_404' });
        service.axios.getNodeHealth = async () => ({ isOk: true, response: { nodeVersion: '2.5.1', isAlive: true } });
        service.scopes = async (_user, _node, _quota, options) => {
            assert.equal(options.identities, false);
            return { hosts: [{ uuid: 'host', inboundUuid: 'in', boundNodes: [node.uuid], domains: restricted ? { mode: 'ALLOW_ONLY' } : null }],
                groups: [], identities: [], protectedInboundIds: new Set(['in']) };
        };
        if (restricted) await assert.rejects(service.syncNode(node), { code: 'HOST_POLICY_NOT_APPLIED' });
        else await service.syncNode(node);
        assert.equal(state.events.some(event => Array.isArray(event) && event[0] === 'send'), false);
    }
});

test('an unavailable custom node cannot be mistaken for a native legacy node', async () => {
    const { service, node } = fixture();
    service.axios.hostPolicy = async () => ({ isOk: false, code: 'ECONNRESET' });
    service.axios.getNodeHealth = () => { throw Error('a network error is not compatibility evidence'); };
    service.scopes = async () => ({ hosts: [{ uuid: 'host', inboundUuid: 'in', boundNodes: [node.uuid], nodes: [] }],
        groups: [], identities: [], protectedInboundIds: new Set(['in']) });
    await assert.rejects(service.syncNode(node), /host policy capabilities unavailable/);
});
test('background policy failure is logged and a later request can retry',async()=>{
    const {service}=fixture();const errors=[];let attempts=0;
    service.logger={error:message=>errors.push(message)};
    service.synchronizeConnectedNodes=async()=>{attempts++;if(attempts===1)throw Error('node unavailable');};
    service.requestSync();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(errors.length,1);assert.match(errors[0],/node unavailable/);
    await service.syncConnected();assert.equal(attempts,2);
});
test('revision-aware node delivery happens strictly after SQL commit', async () => {
    const { state, service, node } = fixture();
    await service.syncNode(node);
    assert.deepEqual(state.events.slice(0, 3), ['status', 'begin', 'commit']);
    assert.equal(state.events[3][0], 'send');
    assert.equal(state.events[3][1], false);
    assert.equal(state.events[3][2].revision, '42');
    assert.equal(
        state.seen[0][1],
        '9',
        'The node durable high-water mark participates in revision allocation',
    );
});
test('failed SQL commit never sends an allocated revision to a node', async () => {
    const { state, service, node } = fixture();
    state.failCommit = true;
    await assert.rejects(service.syncNode(node), /commit failed/);
    assert.equal(
        state.events.some((event) => Array.isArray(event) && event[0] === 'send'),
        false,
    );
});
test('legacy nodes retain locked delivery without receiving an unsupported revision field', async () => {
    const { state, service, node } = fixture(false);
    await service.syncNode(node);
    const send = state.events.find((event) => Array.isArray(event));
    assert.equal(send[1], true);
    assert.equal(Object.hasOwn(send[2], 'revision'), false);
    assert.equal(state.events.at(-1), 'commit');
    assert.deepEqual(state.seen, []);
});
test('failed delivery invalidates cached capabilities before retry', async () => {
    const { state, service, node } = fixture();
    state.failSend = true;
    await assert.rejects(
        service.syncNode(node),
        (error) => error.code === 'HOST_POLICY_NOT_APPLIED',
    );
    state.failSend = false;
    await service.syncNode(node);
    assert.equal(state.events.filter((event) => event === 'status').length, 2);
});

test('a concurrent newer policy revision triggers a fresh acknowledged delivery', async () => {
    const { state, service, node } = fixture();
    const send = service.axios.hostPolicy;
    let conflict = true;
    service.axios.hostPolicy = async (target, body, proof) => {
        const result = await send(target, body, proof);
        if (body && conflict) {
            conflict = false;
            state.caps = { ...state.caps, policyRevision: '43' };
            return { isOk: false, code: 'NODE_HTTP_409' };
        }
        return result;
    };
    await service.syncNode(node);
    assert.deepEqual(
        state.seen.map((params) => params[1]),
        ['9', '43'],
    );
    const sent = state.events.filter((event) => Array.isArray(event) && event[0] === 'send');
    assert.deepEqual(
        sent.map(([, active, body]) => [active, body.revision]),
        [
            [false, '42'],
            [false, '44'],
        ],
    );
});
test('an active caller transaction, malformed revision or autonomous policy cannot be silently replaced', async () => {
    for (const reason of ['caller', 'revision', 'autonomous']) {
        const { state, service, node } = fixture();
        if (reason === 'caller') state.active = true;
        if (reason === 'revision') state.caps.policyRevision = '9223372036854775808';
        if (reason === 'autonomous') state.caps.offlineReserves = 'remnacust-quota-reserves-v1';
        await assert.rejects(
            service.syncNode(node),
            /after SQL commit|invalid saved policy revision|quota coordinator/,
        );
        assert.equal(state.events.includes('begin'), false);
        assert.equal(
            state.events.some((event) => Array.isArray(event)),
            false,
        );
    }
});


test('normal policy delivery binds released recovery before allocating a revision and keeps proof outside the policy',async()=>{
 const {state,service,node}=fixture();const helpers=load(path.join(root,'quota-recovery-policy.ts'));
 const generation='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',core='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',instance='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 const record={version:'remnacust-quota-recovery-fence-v1',generation,token:core,state:'RELEASED',sequence:'2',previous:'a'.repeat(64)};
 record.digest=require('node:crypto').createHash('sha256').update([record.version,generation,core,record.state,'2',record.previous,''].join('\n')).digest('hex');
 Object.assign(state.caps,{quotaRecoveryPolicyBindingsRequired:true,quotaRecoveryPolicyBindingsSupported:true,quotaRecovery:{version:record.version,record},coreProcessId:core,quotaInstanceId:instance});
 await service.syncNode(node);assert.deepEqual(state.recoveryProofs,[helpers.recoveryPolicyTransportProof(state.caps)]);
 const body=state.events.find(e=>Array.isArray(e)&&e[0]==='send')[2];assert.equal(JSON.stringify(body).includes(record.digest),false);
 for(const mode of ['paused','missing','unsupported']){
  const f=fixture();Object.assign(f.state.caps,state.caps);
  if(mode==='paused'){const paused={...record,state:'FENCED',sequence:'1',previous:null};paused.digest=require('node:crypto').createHash('sha256').update([paused.version,generation,core,'FENCED','1','-',''].join('\n')).digest('hex');f.state.caps.quotaRecovery={version:record.version,record:paused};}
  if(mode==='missing')f.state.caps.quotaRecovery=null;
  if(mode==='unsupported')f.state.caps.quotaRecoveryPolicyBindingsSupported=false;
  await assert.rejects(f.service.syncNode(f.node));assert.equal(f.state.events.includes('begin'),false);assert.equal(f.state.seen.length,0);assert.equal(f.state.recoveryProofs.length,0);
 }
});
