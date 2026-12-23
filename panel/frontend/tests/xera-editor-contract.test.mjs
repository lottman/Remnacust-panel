import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import { TextDocument } from '../node_modules/monaco-editor/esm/external/vscode-languageserver-textdocument/lib/esm/main.js'
import {
    editorDocument,
    editorService,
    verifyXeraEditorSchemas
} from './helpers/xera-editor-contract.mjs'

const require = createRequire(import.meta.url)
const load = require('../../backend/tests/load-typescript.cjs')
const fixtures = JSON.parse(
    readFileSync(new URL('./xray-config-fixtures.json', import.meta.url), 'utf8')
)
const setupPath = fileURLToPath(
    new URL(
        '../src/widgets/dashboard/templates/subscription-template-editor/utils/setup-template-monaco.tsx',
        import.meta.url
    )
)
const app = {
    configEditor: { jsonSchemaUrl: '/en.json', jsonSchemaCnUrl: '/zh.json' },
    templateEditor: { singboxJsonSchemaUrl: '/singbox.json' }
}

function harness(language = 'en') {
    const registrations = []
    const requests = []
    const providers = []
    const errors = []
    const setup = load(setupPath, {
        '@shared/api/hooks/xray-mode': {
            loadXrayMode: async () => ({ mode: 'custom', revision: 0 })
        },
        '@remnawave/backend-contract': {
            SUBSCRIPTION_TEMPLATE_TYPE: { XRAY_JSON: 'XRAY_JSON', SINGBOX: 'SINGBOX' }
        },
        'src/config': { app },
        '@shared/i18n/interface-text': { translateUiText: (value) => value },
        '@shared/utils/monaco/json-schema-registry': {
            registerJsonSchema: (value) => registrations.push(value)
        },
        '@shared/utils/monaco/host-hover': load(
            fileURLToPath(new URL('../src/shared/utils/monaco/host-hover.ts', import.meta.url)),
            { 'monaco-editor/editor': {} }
        ),
        '@shared/utils/monaco/schema-cache': {
            loadEditorSchema: async (url) => {
                requests.push(url)
                return JSON.parse(
                    readFileSync(
                        new URL(
                            url === '/singbox.json'
                                ? '../public/assets/singbox.schema.json'
                                : `../public/assets/xray.schema${url === '/zh.json' ? '.cn' : ''}.json`,
                            import.meta.url
                        ),
                        'utf8'
                    )
                )
            }
        },
        i18next: { language, t: (value) => value },
        consola: { error: (...args) => errors.push(args) },
        'monaco-yaml': {}
    })
    const monaco = {
        languages: {
            CompletionItemKind: { EnumMember: 20 },
            registerCompletionItemProvider: (_language, provider) => {
                providers.push(provider)
                return { dispose() {} }
            }
        }
    }
    return { setup, monaco, registrations, requests, providers, errors }
}

async function labels(service, marked, uri) {
    const offset = marked.indexOf('|')
    assert.notEqual(offset, -1)
    const document = TextDocument.create(uri, 'json', 1, marked.replace('|', ''))
    const result = await service.doComplete(
        document,
        document.positionAt(offset),
        service.parseJSONDocument(document)
    )
    return result.items.map((item) => item.label.replace(/^"|"$/g, ''))
}

test('both localized schemas validate the shared native/WASM editor contract cases', async () => {
    const count = Object.values(fixtures)
        .flat()
        .filter((fixture) => fixture.editorContract).length
    assert.ok(count > 0)
    assert.equal(await verifyXeraEditorSchemas(fixtures), count * 2)
})

test('new adaptive schema help matches the selected editor language', () => {
    for (const suffix of ['', '.cn']) {
        const schema = JSON.parse(readFileSync(new URL(`../public/assets/xray.schema${suffix}.json`, import.meta.url), 'utf8'))
        const definition = schema.definitions.RemnacustCoreXeraAdaptiveConfig
        for (const entry of [definition, ...Object.values(definition.properties)]) {
            assert.equal(/[\u4e00-\u9fff]/u.test(entry.description), suffix === '.cn')
        }
    }
})

for (const language of ['en', 'zh']) {
    test(`XRAY_JSON registers transport schemas and injector completions (${language})`, async () => {
        const h = harness(language)
        const host = {
            uuid: '00000000-0000-4000-8000-000000000001',
            remark: 'Synthetic host',
            tags: [],
            address: 'example.test',
            port: 443,
            sni: null,
            path: null,
            host: null,
            isHidden: false,
            isDisabled: false,
            inbound: {}
        }
        await h.setup.configureMonaco(h.monaco, 'json', [host], 'XRAY_JSON')
        assert.deepEqual(h.errors, [])
        assert.deepEqual(h.requests, [language === 'zh' ? '/zh.json' : '/en.json'])
        const registration = h.registrations.find((item) => item.uri === 'https://subscription-template-xray_json-schema.json')
        assert.ok(registration)
        assert.deepEqual(registration.fileMatch, [
            'subscription-template://xray_json',
            'subscription-template://xray_json/*'
        ])
        const service = editorService(h.registrations)
        const uri = 'subscription-template://xray_json/synthetic-template'
        const prefix = '{"outbounds":[{"protocol":"freedom","streamSettings":'
        const suffix = '}}]}'
        const stream = await labels(service, `${prefix}{|}${suffix}`, uri)
        assert.ok(stream.includes('xeraHttpSettings'))
        const fields = await labels(
            service,
            `${prefix}{"network":"xera-http","xeraHttpSettings":{|}}${suffix}`,
            uri
        )
        const transportSchema = h.registrations.find(
            ({ schema }) => schema.definitions?.RemnacustCoreXeraHTTPConfig
        )
        assert.ok(transportSchema)
        const expected = Object.keys(
            transportSchema.schema.definitions.RemnacustCoreXeraHTTPConfig.properties
        )
        for (const field of expected) assert.ok(fields.includes(field), `Missing ${field}`)
        const extra = await labels(
            service,
            `${prefix}{"network":"xera-http","xeraHttpSettings":{"extra":{|}}}${suffix}`,
            uri
        )
        for (const field of ['customDownlinkPadding', 'downloadSettings', 'h2Params', 'xmux'])
            assert.ok(extra.includes(field), `Missing extra.${field}`)
        for (const placement of ['', '"extra":{']) {
            const tail = placement ? '}' : ''
            const h2 = await labels(
                service,
                `${prefix}{"network":"xera-http","xeraHttpSettings":{${placement}"h2Params":{|}${tail}}}${suffix}`,
                uri
            )
            for (const field of ['MaxConcurrentStreams', 'MaxReadFrameSize', 'SendPingTimeout'])
                assert.ok(h2.includes(field), `Missing ${placement}h2Params.${field}`)
            const padding = await labels(
                service,
                `${prefix}{"network":"xera-http","xeraHttpSettings":{${placement}"customDownlinkPadding":{|}${tail}}}${suffix}`,
                uri
            )
            for (const field of [
                'header',
                'token',
                'bytes',
                'blockBytes',
                'budgetPercent',
                'burstBytes',
                'uplink'
            ])
                assert.ok(padding.includes(field), `Missing padding.${field}`)
        }
        const injectorText = '{"remnawave":{"assignTo":{"hosts":[""]}}}'
        const offset = injectorText.indexOf('["') + 2
        const injector = h.providers[0].provideCompletionItems(
            {
                uri: { toString: () => uri },
                getValue: () => injectorText,
                getOffsetAt: () => offset,
                getPositionAt: (position) => ({ lineNumber: 1, column: position + 1 })
            },
            { lineNumber: 1, column: offset + 1 }
        )
        assert.ok(injector.suggestions.some((item) => item.label === host.uuid))
        const suggestion = injector.suggestions.find((item) => item.label === host.uuid)
        assert.ok(suggestion.filterText.includes(host.remark))
        assert.ok(suggestion.filterText.includes(host.uuid))
        assert.equal(suggestion.insertText, JSON.stringify(host.uuid))
        const valid = editorDocument(
            {
                ...fixtures.valid.find((fixture) => fixture.editorContract).config,
                remnawave: {},
                remnacust: {}
            },
            uri
        )
        assert.deepEqual(await service.doValidation(valid, service.parseJSONDocument(valid)), [])
        for (const metadata of [
            { geofiles: [{ id: '00' + 'a'.repeat(32), target: 'DIRECT', categories: ['ru'] }] },
            { geofiles: [{ id: '00' + 'b'.repeat(32), downloadToClient: false }] }
        ]) {
            const doc = editorDocument(
                { ...fixtures.valid.find((f) => f.editorContract).config, remnacust: metadata },
                uri
            )
            assert.deepEqual(await service.doValidation(doc, service.parseJSONDocument(doc)), [])
        }
        const invalidMetadata = editorDocument(
            { remnacust: { geofiles: [{ id: 'bad', target: 'DIRECT' }] } },
            uri
        )
        assert.ok(
            (
                await service.doValidation(
                    invalidMetadata,
                    service.parseJSONDocument(invalidMetadata)
                )
            ).length
        )
        const invalid = editorDocument(
            fixtures.invalid.find((fixture) => fixture.editorContract).config,
            uri
        )
        assert.ok((await service.doValidation(invalid, service.parseJSONDocument(invalid))).length)
    })
}

test('non-Xray JSON editors do not load or register the Xray transport schema', async () => {
    const h = harness()
    await h.setup.configureMonaco(h.monaco, 'json', [], 'SINGBOX')
    assert.deepEqual(h.errors, [])
    assert.deepEqual(h.requests, ['/singbox.json'])
    assert.ok(h.registrations.some((item) => item.uri === 'https://subscription-template-singbox-schema.json'))
    assert.ok(!h.registrations.some((item) => item.uri === 'https://subscription-template-xray_json-schema.json'))
})

for (const type of ['XRAY_JSON', 'SINGBOX']) {
    test(`${type}: late hosts refresh completions without reregistering the schema`, async () => {
        const h = harness()
        const updateHosts = await h.setup.configureMonaco(h.monaco, 'json', [], type)
        const requests = [...h.requests]
        const schemaCount = h.registrations.length
        const host = {
            uuid: '00000000-0000-4000-8000-000000000002',
            remark: 'Late host',
            tags: ['late-tag'],
            address: 'example.test',
            port: 443,
            sni: null,
            path: null,
            host: null,
            isHidden: false,
            isDisabled: false,
            inbound: {}
        }
        const text = '{"remnawave":{"assignTo":{"hosts":[""]}}}'
        const offset = text.indexOf('["') + 2
        const complete = () =>
            h.providers[0].provideCompletionItems(
                {
                    uri: {
                        toString: () => `subscription-template://${type.toLowerCase()}/fixture`
                    },
                    getValue: () => text,
                    getOffsetAt: () => offset,
                    getPositionAt: (position) => ({ lineNumber: 1, column: position + 1 })
                },
                { lineNumber: 1, column: offset + 1 }
            ).suggestions
        assert(!complete().some((item) => item.label === host.uuid))
        updateHosts([host])
        assert(complete().some((item) => item.label === host.uuid))
        assert.equal(h.providers.length, 1)
        assert.deepEqual(h.requests, requests)
        const registration = h.registrations.at(-1)
        assert.equal(h.registrations.length, schemaCount)
        assert(!JSON.stringify(registration.schema).includes(host.uuid))
        if (type === 'XRAY_JSON') {
            assert(registration.schema.definitions.RemnacustCoreXeraHTTPConfig)
        }
        updateHosts([])
        assert(!complete().some((item) => item.label === host.uuid))
        assert(!JSON.stringify(h.registrations.at(-1).schema).includes(host.uuid))
        assert.deepEqual(h.errors, [])
    })
}

const panelStrategies = [
    { type: 'roundRobin', settings: { remnacustLoadBalance: true } },
    { type: 'roundRobin', settings: { remnacustOrder: true } },
    { type: 'priority' }
]
function panelStrategyConfig(strategy) {
    return {
        outbounds: [{ protocol: 'freedom', tag: 'pool' }],
        routing: {
            balancers: [{ tag: 'auto', selector: ['pool'], strategy }],
            rules: [{ network: 'tcp,udp', balancerTag: 'auto' }]
        }
    }
}
for (const language of ['en', 'zh']) {
    test(`${language}: template schema accepts panel distribution and priority intent with strict settings`, async () => {
        const h = harness(language)
        await h.setup.configureMonaco(h.monaco, 'json', [], 'XRAY_JSON')
        const service = editorService(h.registrations)
        const uri = 'subscription-template://xray_json/panel-intent'
        const validate = async (strategy) => {
            const document = editorDocument(panelStrategyConfig(strategy), uri)
            return service.doValidation(document, service.parseJSONDocument(document))
        }
        for (const strategy of panelStrategies) {
            assert.deepEqual(await validate(strategy), [], JSON.stringify(strategy))
        }
        for (const name of ['remnacustLoadBalance', 'remnacustOrder']) {
            assert(
                (await validate({ type: 'roundRobin', settings: { [name]: 'true' } })).length > 0
            )
        }
        assert(
            (await validate({ type: 'roundRobin', settings: { unexpectedPanelOption: true } }))
                .length > 0
        )
        assert((await validate({ type: 'unknownStrategy' })).length > 0)
        const raw = JSON.parse(
            readFileSync(
                new URL(
                    `../public/assets/xray.schema${language === 'zh' ? '.cn' : ''}.json`,
                    import.meta.url
                )
            )
        )
        assert.equal(
            raw.definitions.StrategySettingsObject.properties.remnacustLoadBalance,
            undefined
        )
        assert.equal(raw.definitions.StrategySettingsObject.properties.remnacustOrder, undefined)
        assert(
            !raw.definitions.StrategyObject.properties.type.anyOf.some(
                (option) => option.const === 'priority'
            )
        )
    })
}

test('panel strategy metadata is lowered before both shipped native/WASM validators', async () => {
    const { materializePriority } = load(
        fileURLToPath(
            new URL(
                '../../backend/src/modules/subscription-template/generators/priority-failover.ts',
                import.meta.url
            )
        ),
        {
            './client-pool': { ClientPoolError: class ClientPoolError extends Error {} }
        }
    )
    const sources = panelStrategies.map(panelStrategyConfig)
    const original = structuredClone(sources)
    const configs = sources.map((source) => materializePriority(source))
    assert.deepEqual(sources, original)
    for (const config of configs) {
        assert(!JSON.stringify(config).includes('remnacustLoadBalance'))
        assert(!JSON.stringify(config).includes('remnacustOrder'))
        assert(config.routing.balancers.every((balance) => balance.strategy.type !== 'priority'))
    }
    const script = `
        const fs = require('node:fs');
        require('node:vm').runInThisContext(fs.readFileSync(process.argv[1], 'utf8'));
        const go = new Go();
        const ready = new Promise(resolve => { globalThis.onWasmInitialized = resolve; });
        (async () => {
            const wasm = await WebAssembly.instantiate(fs.readFileSync(process.argv[2]), go.importObject);
            void go.run(wasm.instance);
            await ready;
            for (const config of JSON.parse(process.argv[3])) {
                const error = globalThis.XrayParseConfig(JSON.stringify(config));
                if (error) throw new Error(error);
            }
            process.exit(0);
        })().catch(error => { console.error(error); process.exit(1); });
    `
    for (const name of ['main.wasm', 'default.wasm']) {
        await promisify(execFile)(
            process.execPath,
            [
                '-e',
                script,
                fileURLToPath(new URL('../public/assets/wasm_exec.js', import.meta.url)),
                fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url)),
                JSON.stringify(configs)
            ],
            { timeout: 15_000, maxBuffer: 64 * 1024 }
        )
    }
})

test('planned runtime keepalive and header limits are reflected in direct and extra schemas', async () => {
    const schema = JSON.parse(
        readFileSync(new URL('../public/assets/xray.schema.json', import.meta.url), 'utf8')
    )
    const service = editorService([
        { uri: 'https://contract/runtime-bounds', fileMatch: ['xray-config://*'], schema }
    ])
    for (const settings of [
        { xmux: { hKeepAlivePeriod: -2 } },
        { xmux: { hKeepAlivePeriod: 604801 } },
        { headers: { Host: 'example.test' } },
        { headers: { 'bad name': 'value' } },
        { headers: { 'X-Research': 'value\r\nInjected: true' } }
    ]) {
        for (const extra of [false, true]) {
            const document = editorDocument({
                outbounds: [
                    {
                        protocol: 'freedom',
                        streamSettings: {
                            network: 'xera-http',
                            xeraHttpSettings: extra ? { extra: settings } : settings
                        }
                    }
                ]
            })
            assert.ok(
                (await service.doValidation(document, service.parseJSONDocument(document))).length
            )
        }
    }
})
