import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const manifestSha256 = 'bf96bfb393d54ae2dc1e151a117159fd15b1e1ca4f17699a433dad160edbd1ac'
const reviewedAssets = {
    'default.wasm': '47fc0deda283630849a0a9ccd0b7b6e1123a09d05cdadf8ff7686f546dc416a4',
    'xray.default.schema.json': 'a8ece617e6af9fdf4a46adfabad8c299c4b3b40eb5b5e9c504cf668db1d105f9',
    'xray.default.schema.cn.json': 'a8ece617e6af9fdf4a46adfabad8c299c4b3b40eb5b5e9c504cf668db1d105f9'
}

export function verifyDefaultEditorProvenance(
    readAsset = (name) => readFileSync(new URL(`./public/assets/${name}`, import.meta.url))
) {
    const provenance = JSON.parse(readAsset('xray.default.provenance.json'))
    if (
        provenance.flavor !== 'default' ||
        provenance.upstreamVersion !== 'v26.11.9' ||
        provenance.upstreamCommit !== '676eaf66f8f05d4d558ee7a74b4736623d3feeb9' ||
        provenance.sourceArchiveSha256 !==
            'eab6fad20dfabc862c2537552e136e195de93d166c9a0bab72e408b4295eb7dc' ||
        provenance.configurationSourceSha256 !==
            '01666deb53beae1df9df9fccbca8e807dc7405996cc8a368c1be6713c26e7cba' ||
        !provenance.goVersion?.startsWith('go version go1.27.5 ')
    )
        throw new Error('Stale default editor source provenance')
    const { manifestSha256: recordedHash, ...manifest } = provenance.dependencySecurityUpdates ?? {}
    if (
        recordedHash !== manifestSha256 ||
        sha256(JSON.stringify(manifest, null, 2) + '\n') !== manifestSha256 ||
        manifest.policy !== 'official-baseline-with-security-dependency-updates' ||
        manifest.upstreamCommit !== provenance.upstreamCommit ||
        manifest.configurationSourceSha256 !== provenance.configurationSourceSha256
    )
        throw new Error('Default editor security dependency manifest integrity mismatch')
    if (Object.keys(provenance.files ?? {}).length !== Object.keys(reviewedAssets).length)
        throw new Error('Default editor asset integrity mismatch: artifact set')
    for (const [name, expected] of Object.entries(reviewedAssets)) {
        if (provenance.files?.[name] !== expected || sha256(readAsset(name)) !== expected)
            throw new Error(`Default editor asset integrity mismatch: ${name}`)
    }
    return provenance
}
