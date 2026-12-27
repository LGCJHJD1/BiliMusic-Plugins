import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import test from 'node:test'
import {buildPluginArchive, readPluginArchive} from '../plugins/lib/archive.mjs'
import {validateManifest, validateProtocolPayload} from '../plugins/lib/contract.mjs'

const {manifestCases, resources, examples} = JSON.parse(await readFile(new URL('./protocols.json', import.meta.url), 'utf8'))

test('SDK wire examples are closed to undeclared fields', () => {
  for (const [name, value] of Object.entries(examples)) {
    assert.equal(validateProtocolPayload(name, value), value)
    assert.throws(() => validateProtocolPayload(name, {...value, extra: true}), {code: 'invalid_argument'})
  }
})
for (const {id, manifest, error} of manifestCases) {
  test('host package contract: ' + id, () => {
    const files = Object.entries({...resources, 'manifest.json': JSON.stringify(manifest)}).map(([path, source]) => [path, Buffer.from(source)])
    if (error === 'invalid_argument') assert.throws(() => validateManifest(manifest), {code: error})
    else assert.equal(validateManifest(manifest), manifest)
    if (error) assert.throws(() => buildPluginArchive(files), error === 'invalid_argument' ? {code: error} : /Missing plugin package resource|Unknown vector icon/)
    else assert.deepEqual(readPluginArchive(buildPluginArchive(files)).manifest, manifest)
  })
}

test('standard controls remain available alongside derived player layouts', () => {
  const node = {component: 'Pressable', props: {label: 'test'}}
  assert.equal(validateProtocolPayload('StandardNode', node), node)
  assert.throws(() => validateProtocolPayload('StandardNode', {...node, component: 'UnknownControl'}), {code: 'invalid_argument'})
})

test('console declarations require 0.6.6 even when empty or disabled', () => {
  const base = {format: 'bmplugin/1', id: 'demo.console', hostApiVersion: 2, version: '1.0.0', entry: 'code/main.js', platforms: ['windows'], permissions: [], minAppVersion: '0.6.5'}
  const pack = manifest => buildPluginArchive([['manifest.json', JSON.stringify(manifest)], ['code/main.js', 'export function activate() {}']].map(([path, text]) => [path, Buffer.from(text)]))
  assert.deepEqual(readPluginArchive(pack(base)).manifest, base)
  for (const config of [{}, {inspectHooks: false}, {inspectHooks: true}]) {
    assert.throws(() => pack({...base, console: config}), /0\.6\.6/)
    const supported = {...base, minAppVersion: '0.6.6', console: config}
    assert.deepEqual(readPluginArchive(pack(supported)).manifest, supported)
  }
  for (const config of [null, {inspectHooks: 1}, {unknown: true}]) {
    assert.throws(() => pack({...base, minAppVersion: '0.6.6', console: config}), {code: 'invalid_argument'})
  }
})
