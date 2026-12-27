import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {ICON_SLOTS, parseThemeDocument, THEME_ASSET_SLOTS, validThemeAsset} from './lib/theme.mjs'

export const previewLimit = 512 * 1024
export const previewDocumentLimit = 2 * 1024 * 1024
export const previewAssetLimit = 768 * 1024
const categories = ['themes', 'iconThemes', 'layouts', 'widgets', 'effects', 'presets']
const priority = ['play', 'pause', 'skip-back', 'skip-forward', 'heart', 'list-music', 'home', 'library', 'search', 'settings',
  'shuffle', 'repeat', 'volume-2', 'music', 'headphones', 'star', 'download', 'plus', 'share', 'chevron-left', 'x', 'check', 'sun', 'moon']
const decoder = new TextDecoder('utf-8', {fatal: true})

export const previewPath = (keyId, digest) => `previews/v1/${keyId}/${digest}.json`

function sampleIcons(document) {
  const names = [...new Set([...priority, ...ICON_SLOTS, ...Object.keys(document.icons)])]
    .filter(name => Object.hasOwn(document.icons, name)).slice(0, 24)
  return {...document, icons: Object.fromEntries(names.map(name => [name, document.icons[name]]))}
}

// Input is a verified archive. Never copy executable contributions, arbitrary package
// files or undeclared assets. Preserve the original documents for the host validators.
export function stylePreviewPayload(archive, sha256, onSkip = () => {}) {
  try {
    return extractPreview(archive, sha256)
  } catch (error) {
    // An unrepresentable optional preview must not block an otherwise valid release.
    // Do not log raw data from an archive or catch signing/verification failures.
    onSkip(error instanceof PreviewLimitError ? error.message : 'invalid preview document or resource')
    return undefined
  }
}

class PreviewLimitError extends Error {}

function extractPreview({manifest, files}, sha256) {
  const contributes = Object.fromEntries(categories.filter(key => manifest.contributes?.[key]?.length)
    .map(key => [key, manifest.contributes[key]]))
  if (!Object.keys(contributes).length) return
  const documents = {}
  const references = {}
  const assets = new Map()
  for (const [kind, items] of Object.entries(contributes)) {
    for (const {entry} of items) {
      if (Object.hasOwn(documents, entry)) continue
      const source = decoder.decode(files.get(entry))
      const document = JSON.parse(source)
      documents[entry] = kind === 'iconThemes' ? sampleIcons(document) : document
      if (kind !== 'themes') continue
      const theme = parseThemeDocument(source)
      for (const slot of Object.keys(THEME_ASSET_SLOTS)) {
        for (const path of Object.values(theme[slot] ?? {})) {
          const bytes = files.get(path)
          if (!validThemeAsset(slot, bytes) || bytes.length > previewAssetLimit) throw new Error('Invalid preview asset')
          const digest = createHash('sha256').update(bytes).digest('hex')
          references[path] = digest
          assets.set(`previews/v1/assets/${digest}.bin`, bytes)
        }
      }
    }
  }
  const notices = {}
  let noticeBytes = 0
  for (const [path, bytes] of files) {
    if (!/^(?:themes|icons|assets|layouts|presets|widgets|effects)\/(?:.*\/)?(?:LICENSE|NOTICE|COPYING|OFL)(?:\.txt|\.md)?$/iu.test(path)) continue
    noticeBytes += bytes.length
    // Skip the entire optional preview if attribution cannot be included intact.
    if (noticeBytes > 128 * 1024) throw new PreviewLimitError('license notices exceed 128 KiB')
    notices[path] = decoder.decode(bytes)
  }
  const payload = {format: 'bm-style-preview/1', sha256, manifest: {...manifest, entry: null, contributes}, documents,
    assets: references, ...(Object.keys(notices).length && {notices})}
  const plain = Buffer.from(JSON.stringify(payload))
  if (plain.length > previewDocumentLimit) throw new PreviewLimitError('documents exceed 2 MiB')
  const compressed = gzipSync(plain)
  // Reserve space for base64, Ed25519 signature and JSON envelope.
  if (Math.ceil(compressed.length / 3) * 4 + 128 > previewLimit) throw new PreviewLimitError('signed envelope exceeds 512 KiB')
  return {payload, plain, compressed, assets}
}
