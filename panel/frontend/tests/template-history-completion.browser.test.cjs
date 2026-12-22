const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const path = require('node:path')
const test = require('node:test')
const { launchBrowser } = require('./fixtures/node-wizard/cdp.cjs')

test('the restored Xray template opens with Monaco suggestions', {
    skip: process.env.TEMPLATE_HISTORY_BROWSER !== '1', timeout: 120000
}, async t => {
    const root = path.resolve(__dirname, '..')
    const url = 'http://127.0.0.1:4337/'
    const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config',
        'tests/fixtures/template-opening/vite.config.ts', '--configLoader', 'runner'],
        { cwd: root, stdio: 'ignore', windowsHide: true })
    t.after(() => server.kill())
    let ready = false
    for (let attempt = 0; attempt < 120; attempt++) {
        try { ready = (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok } catch {}
        if (ready) break
        assert.equal(server.exitCode, null, 'fixture server exited')
        await new Promise(resolve => setTimeout(resolve, 200))
    }
    assert.ok(ready, 'template fixture is ready')
    const browser = await launchBrowser()
    t.after(() => browser.close())
    await browser.send('Page.navigate', { url })
    await browser.waitFor('!!document.querySelector(".monaco-editor")', 45000)
    await browser.evaluate(`window.previousEditor = document.querySelector('.monaco-editor');
        [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'History').click()`)
    const restore = `[...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Open in editor')`
    await browser.waitFor(`!!(${restore})`, 15000)
    await browser.evaluate(`(${restore}).click()`)
    await browser.waitFor(`document.querySelector('.monaco-editor') !== window.previousEditor &&
        document.querySelector('.monaco-editor .view-lines')?.textContent.includes('restored')`, 15000)
    await browser.evaluate('window.showRestoredTemplateSuggestions()')
    await browser.waitFor(`document.querySelector('.suggest-widget.visible')?.textContent.includes('random')`, 15000)
    const suggestions = await browser.evaluate(`[...document.querySelectorAll('.suggest-widget.visible .monaco-list-row')]
        .map(row => row.getAttribute('aria-label') ?? row.textContent)`)
    for (const mode of ['all', 'random', 'group']) {
        assert.equal(suggestions.filter(label => new RegExp(`^"?${mode}"?(,|$)`).test(label.trim())).length, 1)
    }
    const before = await browser.evaluate('window.getTemplateSelection().text')
    await browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    const selectAll = { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 }
    await browser.send('Input.dispatchKeyEvent', { ...selectAll, type: 'rawKeyDown' })
    await browser.send('Input.dispatchKeyEvent', { ...selectAll, type: 'keyUp' })
    assert.deepEqual(await browser.evaluate('window.getTemplateSelection()'), { text: before, selected: before })
})
