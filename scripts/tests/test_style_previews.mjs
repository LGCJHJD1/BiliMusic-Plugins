import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {buildPluginArchive, readPluginArchive} from '../plugins/lib/archive.mjs'
import {validateIconThemeDocument} from '../plugins/lib/theme.mjs'
import {stylePreviewPayload} from '../plugins/style-previews.mjs'

const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const material = new URL('../../plugins/packages/bilimusic-examples.material-icons/1.1.1.bmplugin', import.meta.url)

test('a full icon theme becomes a deterministic sample with its attribution and valid vector geometry', async () => {
  const bytes = await readFile(material)
  const archive = readPluginArchive(bytes)
  const {payload, compressed} = stylePreviewPayload(archive, digest(bytes))
  const {entry} = payload.manifest.contributes.iconThemes[0]
  const sample = payload.documents[entry]
  validateIconThemeDocument(sample)
  assert.equal(Object.keys(sample.icons).length, 24)
  const original = JSON.parse(archive.files.get(entry))
  for (const name of ['play', 'pause', 'heart', 'search', 'settings']) assert.deepEqual(sample.icons[name], original.icons[name])
  for (const name of ['themes/LICENSE.txt', 'themes/NOTICE.txt']) assert.equal(payload.notices[name], archive.files.get(name).toString())
  assert.deepEqual(compressed, stylePreviewPayload(archive, digest(bytes)).compressed)
  assert.ok(compressed.length < bytes.length / 4)
})

test('visual previews include all referenced documents for full, derived and animated player pages', async () => {
  const {visual: {samples}} = JSON.parse(await readFile(new URL('./protocols.json', import.meta.url)))
  for (const {manifest, files} of Object.values(samples)) {
    const packageFiles = Object.entries({'manifest.json': manifest, ...files}).map(([path, value]) => [path, Buffer.from(JSON.stringify(value))])
    const bytes = buildPluginArchive(packageFiles)
    const {payload} = stylePreviewPayload(readPluginArchive(bytes), digest(bytes))
    assert.deepEqual(payload.documents, files)
    assert.deepEqual(payload.manifest.contributes, manifest.contributes)
  }
})

test('skip unrepresentable previews with a bounded diagnostic, and omit code-only packages silently', async () => {
  const archive = readPluginArchive(await readFile(material))
  const reasons = []
  const project = data => stylePreviewPayload(data, '1'.repeat(64), reason => reasons.push(reason))
  assert.equal(project({manifest: {entry: 'code/main.js'}}), undefined)
  assert.deepEqual(reasons, [])
  archive.files.set('themes/NOTICE.txt', Buffer.alloc(129 * 1024))
  assert.equal(project(archive), undefined)
  archive.files.set('themes/NOTICE.txt', Buffer.from([0xff]))
  assert.equal(project(archive), undefined)
  assert.deepEqual(reasons, ['license notices exceed 128 KiB', 'invalid preview document or resource'])
})
