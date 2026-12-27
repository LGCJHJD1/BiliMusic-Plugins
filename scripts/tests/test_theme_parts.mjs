import assert from 'node:assert/strict'
import {test} from 'node:test'
import {stylePreviewPayload} from '../plugins/style-previews.mjs'
import {buildPluginArchive, readPluginArchive} from '../plugins/lib/archive.mjs'

function packTheme(minAppVersion, document) {
  const entry = 'themes/colors.json'
  const manifest = {
    format: 'bmplugin/1', id: 'community.accent', version: '1.0.0', hostApiVersion: 2, minAppVersion,
    entry: null, platforms: ['macos'], permissions: [],
    contributes: {themes: [{id: 'colors', title: 'Colors', entry}]}
  }
  const archive = buildPluginArchive(new Map([
    ['manifest.json', Buffer.from(JSON.stringify(manifest))],
    [entry, Buffer.from(JSON.stringify(document))]
  ]))
  return readPluginArchive(archive)
}

function pack(minAppVersion, rule) {
  return packTheme(minAppVersion, {light: {accent: '#112233'}, styles: [{declarations: {'border-radius': '4px'}, ...rule}]})
}

test('theme archives require 0.6.5 only for extended selectors', () => {
  for (const rule of [
    {part: 'cover-frame'}, {part: 'cover-frame', variant: 'dock'}, {part: 'track-row'},
    {part: 'card', variant: 'item', states: ['current']},
    {part: 'button', variant: 'icon'}, {part: 'button', variant: 'playback'},
    {part: 'button', variant: 'tab'}, {part: 'button', variant: 'toolbar'},
    {part: 'card', variant: 'collection'}, {part: 'tabs'}, {part: 'tabs', variant: 'line'},
    {part: 'sidebar', variant: 'queue'}, {part: 'titlebar', variant: 'desktop'}
  ]) {
    assert.throws(() => pack('0.6.4', rule), /minAppVersion 0.6.5/)
    assert.equal(pack('0.6.5', rule).manifest.minAppVersion, '0.6.5')
  }
  const legacy = {part: 'button', variant: 'plain', states: ['hover']}
  assert.throws(() => pack('0.6.3', legacy), /minAppVersion 0.6.4/)
  assert.equal(pack('0.6.4', legacy).manifest.minAppVersion, '0.6.4')
})

test('theme archives protect native hit targets and drawer motion even on new hosts', () => {
  for (const part of ['titlebar', 'sidebar']) {
    for (const declarations of [{'min-height': '48px'}, {padding: '12px'}, {transform: 'translateY(2px)'}, {transition: 'transform 200ms'}]) {
      assert.throws(() => pack('0.6.5', {part, declarations}), /Invalid plugin theme styles/)
    }
  }
})

test('personalized themes require 0.6.6 and previews preserve declarations without user assets', () => {
  const controls = ['opacity', 'blur', 'brightness', 'saturation', 'panelOpacity', 'chromeOpacity', 'accentFromImage']
  for (const customization of [{background: 'user'}, {controls: ['blur']}, {background: 'user', controls}]) {
    const document = {material: {background: {source: 'app', blur: 8}}, customization}
    assert.throws(() => packTheme('0.6.5', document), /minAppVersion 0.6.6/)
    const archive = packTheme('0.6.6', document)
    const {payload, assets} = stylePreviewPayload(archive, '1'.repeat(64))
    assert.deepEqual(payload.documents['themes/colors.json'], document)
    assert.deepEqual(payload.assets, {})
    assert.equal(assets.size, 0)
  }
})

test('theme customization only accepts host-defined controls and a user image placeholder', () => {
  for (const customization of [
    null, [], {}, {background: 'app'}, {background: 'file:///picture.png'},
    {background: 'user', url: 'https://example.com'}, {controls: 'blur'},
    {controls: []}, {controls: ['opacity', 'opacity']}, {controls: ['accentFromImage']},
    {controls: ['unknown']}, {controls: ['constructor']}, {controls: [{blur: 20}]},
    {background: 'user', controls: ['accentFromImage', 'url']}
  ]) {
    assert.throws(() => packTheme('0.6.6', {customization}), /Invalid plugin theme/)
  }
})
