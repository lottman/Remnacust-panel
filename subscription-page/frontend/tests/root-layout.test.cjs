const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const React = require('react');
const { createRoot } = require('react-dom/client');
const ts = require('typescript');

function load(name, modules = {}) {
    const file = path.join(__dirname, '../src', name);
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        fileName: file,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
    }).outputText;
    const ref = { exports: {} };
    new Function('require', 'module', 'exports', code)(
        id => Object.hasOwn(modules, id) ? modules[id] : require(id), ref, ref.exports
    );
    return ref.exports;
}

test('the subscription gate discards malformed payloads and ignores configuration after unmount', async t => {
    const dom = new JSDOM('<div id="root"></div><div id="sbpg"></div>');
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    t.after(() => {
        dom.window.close();
        delete global.IS_REACT_ACT_ENVIRONMENT;
        delete global.document;
        delete global.window;
    });
    const mount = document.getElementById('root');
    const requests = [];
    const saves = [];
    const logs = [];
    const configActions = { setConfig: config => saves.push(config) };
    const subscriptions = [];
    const actions = { setSubscriptionInfo: value => subscriptions.push(value) };
    const { RootLayout } = load('app/layouts/root/root.layout.tsx', {
        '@remnawave/subscription-page-types': {
            APP_CONFIG_ROUTE_LEADING_PATH: '/config',
            SubscriptionPageRawConfigSchema: { safeParseAsync: async data => ({ success: true, data }) }
        },
        'react-router': { Outlet: () => 'ready' },
        'consola/browser': { default: { log: value => logs.push(value), error: value => logs.push(value) } },
        ofetch: { ofetch: () => new Promise(resolve => requests.push(resolve)) },
        '@entities/subscription-info-store': {
            useSubscriptionInfoStoreActions: () => actions,
            useSubscriptionInfoStoreInfo: () => ({})
        },
        '@entities/app-config-store': {
            useAppConfigStoreActions: () => configActions,
            useIsConfigLoaded: () => false
        },
        '@shared/utils/decode-panel-data': load('shared/utils/decode-panel-data.ts'),
        '@shared/ui': { LoadingScreen: () => 'loading' },
        '@pages/errors/5xx-error': { ErrorPageComponent: () => 'error' },
        './root.module.css': { default: {} }
    });
    document.getElementById('sbpg').dataset.panel = Buffer.from('invalid JSON').toString('base64');
    const first = createRoot(mount);
    await React.act(async () => first.render(React.createElement(RootLayout)));
    assert.equal(mount.textContent, 'error');
    assert.equal(document.getElementById('sbpg'), null);
    assert.deepEqual([logs, requests, subscriptions], [[], [], []]);
    await React.act(async () => first.unmount());
    const payload = document.createElement('div');
    payload.id = 'sbpg';
    payload.dataset.panel = Buffer.from('{"response":{"name":"fixture"}}').toString('base64');
    document.body.append(payload);
    const second = createRoot(mount);
    await React.act(async () => second.render(React.createElement(RootLayout)));
    assert.equal(mount.textContent, 'loading');
    assert.deepEqual(subscriptions, [{ subscription: { name: 'fixture' } }]);
    assert.equal(requests.length, 1);
    await React.act(async () => second.unmount());
    await React.act(async () => requests[0]({}));
    assert.deepEqual(saves, []);
});
