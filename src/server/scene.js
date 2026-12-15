/**
 * Scene-as-code: keep the world's `$scene` app in sync with a `.hyp` file on disk (SCENE_HYP).
 *
 * On boot the file's sha256 is compared with the one recorded in `config.sceneHyp`. When it differs,
 * the file's assets are uploaded and the `$scene` blueprint is replaced (version bumped so clients
 * reload it). An unchanged file is a no-op, so in-world edits to the scene survive restarts until the
 * file itself changes. See docs/design/2026-12-15-scene-hyp.md.
 */
import { createHash, randomUUID } from 'crypto'
import { importApp } from '../core/extras/appTools.js'

export const SCENE_ID = '$scene'
export const SCENE_HYP_KEY = 'sceneHyp'

export async function syncSceneHyp({ db, assets, buffer, now = new Date().toISOString(), uuid = randomUUID }) {
  const hash = createHash('sha256').update(buffer).digest('hex')
  const recorded = await db('config').where('key', SCENE_HYP_KEY).first()
  if (recorded?.value === hash) return { changed: false, hash }

  const app = await importApp(new File([buffer], 'scene.hyp', { type: 'application/octet-stream' }))
  // Asset storage names each file `<sha256>.<ext>` of its bytes. A hand-built .hyp may use other names, so
  // point the blueprint at the stored name instead of a file that will never exist.
  let blueprintJson = JSON.stringify(app.blueprint)
  for (const asset of app.assets) {
    const filename = asset.url.split('asset://').pop()
    const bytes = Buffer.from(await asset.file.arrayBuffer())
    await assets.upload(new File([bytes], filename, { type: 'application/octet-stream' }))
    const stored = `${createHash('sha256').update(bytes).digest('hex')}.${filename.split('.').pop().toLowerCase()}`
    if (stored !== filename) {
      console.warn(`[scene] ${filename} is stored as ${stored}; the scene now points there`)
      blueprintJson = blueprintJson.split(JSON.stringify(asset.url).slice(1, -1)).join(`asset://${stored}`)
    }
  }

  const existing = await db('blueprints').where('id', SCENE_ID).first()
  const prevVersion = existing ? JSON.parse(existing.data).version || 0 : -1
  const blueprint = { ...JSON.parse(blueprintJson), id: SCENE_ID, version: prevVersion + 1, preload: true, scene: true }
  const data = JSON.stringify(blueprint)
  if (existing) {
    await db('blueprints').where('id', SCENE_ID).update({ data, updatedAt: now })
  } else {
    await db('blueprints').insert({ id: SCENE_ID, data, createdAt: now, updatedAt: now })
  }

  const entities = await db('entities').select('data')
  const hasEntity = entities.some(row => JSON.parse(row.data).blueprint === SCENE_ID)
  if (!hasEntity) {
    const id = uuid()
    await db('entities').insert({
      id,
      data: JSON.stringify({
        id,
        type: 'app',
        blueprint: SCENE_ID,
        position: [0, 0, 0],
        quaternion: [0, 0, 0, 1],
        scale: [1, 1, 1],
        mover: null,
        uploader: null,
        pinned: false,
        state: {},
      }),
      createdAt: now,
      updatedAt: now,
    })
  }

  if (recorded) {
    await db('config').where('key', SCENE_HYP_KEY).update({ value: hash })
  } else {
    await db('config').insert({ key: SCENE_HYP_KEY, value: hash })
  }
  return { changed: true, hash, version: blueprint.version }
}
