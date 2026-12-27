import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buildPluginArchive, readPluginArchive} from '../plugins/lib/archive.mjs'
import {verifyExecutableManifest} from '../plugins/catalog.mjs'
import {stylePreviewPayload} from '../plugins/style-previews.mjs'

const declaration = {id: 'photo', title: 'Photo', entry: 'assets/photo.json'}
const contributes = {wallpapers: [declaration]}
const release = {
  format: 'bmplugin/1', version: '1.0.1', hostApiVersion: 2, minAppVersion: '0.6.6',
  platforms: ['macos', 'android'], permissions: []
}
const plugin = {id: 'community.photo', category: 'tool'}
const document = {
  backgrounds: {app: 'assets/photo.png'},
  customization: {background: 'user', controls: ['opacity', 'blur']},
  material: {background: {source: 'app', blur: 4}, dark: {background: {shade: 0.5}}}
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')

function build({manifest, doc = document, image = png} = {}) {
  return buildPluginArchive(new Map([
    ['manifest.json', Buffer.from(JSON.stringify({...release, id: plugin.id, entry: null, contributes, ...manifest}))],
    [declaration.entry, Buffer.from(typeof doc === 'string' ? doc : JSON.stringify(doc))],
    ...(image ? [[document.backgrounds.app, image]] : [])
  ]))
}

test('an independent wallpaper is a tool, never a selectable theme or a theme preview', async () => {
  const bytes = build()
  const archive = await verifyExecutableManifest(bytes, plugin, release)
  assert.deepEqual(archive.manifest.contributes, contributes)
  assert.equal(stylePreviewPayload(archive, '1'.repeat(64)), undefined)
  await assert.rejects(verifyExecutableManifest(bytes, {...plugin, category: 'theme'}, release), /tool category/)
  // Category belongs to the listing. Existing version records remain immutable
  // and their earlier theme archives can still be republished under that listing.
  const previous = {...release, version: '1.0.0'}
  const old = build({manifest: {...previous, contributes: {themes: [declaration]}}, doc: {...document, light: {accent: '#333333'}}})
  assert.ok((await verifyExecutableManifest(old, plugin, previous)).manifest.contributes.themes)
})

test('wallpapers require 0.6.6, API v2, one declaration and no executable or permissions', () => {
  for (const manifest of [
    {minAppVersion: '0.6.5'}, {hostApiVersion: 1}, {permissions: [{name: 'clipboard.write'}]},
    {entry: 'code/start.js'}, {contributes: {wallpapers: []}},
    {contributes: {wallpapers: [declaration, {...declaration, id: 'next'}]}},
    {contributes: {...contributes, themes: [{...declaration, id: 'other'}]}},
    {contributes: {wallpapers: [{...declaration, entry: 'assets/missing.json'}]}}
  ]) assert.throws(() => build({manifest}), undefined, JSON.stringify(manifest))
})

test('wallpaper documents can only affect the app background and expose bounded user controls', () => {
  for (const patch of [
    {light: {accent: '#ff6633'}}, {styles: []}, {bindings: {}}, {values: {}},
    {backgrounds: {}}, {backgrounds: {...document.backgrounds, player: document.backgrounds.app}},
    {backgrounds: {app: 'https://example.test/picture.png'}}, {customization: {controls: ['blur']}},
    {customization: {background: 'user', controls: ['url']}},
    {material: {panel: {opacity: 0.1}}}, {material: {light: {chrome: {blur: 2}}}},
    {material: {dark: {background: {source: 'nowPlaying'}}}}, {material: {background: {blur: 65}}}
  ]) assert.throws(() => build({doc: {...document, ...patch}}), undefined, JSON.stringify(patch))
  assert.throws(() => build({doc: JSON.stringify(document).replace('"blur":4', '"blur":2,"blur":4')}), /duplicate key/)
  for (const image of [null, Buffer.from('invalid')]) assert.throws(() => build({image}), /resource/)
  const {files} = readPluginArchive(build())
  assert.deepEqual(files.get(document.backgrounds.app), png)
})
