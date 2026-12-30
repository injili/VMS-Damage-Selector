// Slims a finished vehicle model (public/models/*.glb) and gives its lamps and glass shared looks.
//  1. lamp and window parts get shared materials named look-head / look-blinker / look-tail / look-lens /
//     look-window (the app styles those names the same way on every vehicle); where one material mixes
//     kinds, its triangles are split by rule (atlas tile or position)
//  2. simplifies: paint keeps its shading (normals weighed) and panel borders; other parts within a small error
//  3. merges unnamed parts per material (fewer draw calls), keeping panel- and tyre- parts separate
//  4. textures to WebP at most TEXTURE px, strongest meshopt compression
// usage: node slim.mjs <model id> <in.glb> <out.glb>
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, dequantize, flatten, join, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'
import { CONFIG } from './slim-config.mjs'

const [id, input, output] = process.argv.slice(2)
const base = CONFIG[id]
if (!base) throw new Error(`no config for ${id}`)
// Optional overrides for trying settings: RATIO, ERROR, PAINT_RATIO, PAINT_ERROR, TEXTURE.
const env = (k) => (process.env[k] ? Number(process.env[k]) : undefined)
const cfg = { ...base, ratio: env('RATIO') ?? base.ratio, error: env('ERROR') ?? base.error, paintRatio: env('PAINT_RATIO') ?? base.paintRatio, paintError: env('PAINT_ERROR') ?? base.paintError, texture: env('TEXTURE') ?? base.texture }
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready])
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const buffer = root.listBuffers()[0] ?? doc.createBuffer()
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const tris = () => meshNodes().reduce((s, n) => s + n.getMesh().listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0)
await doc.transform(dequantize(), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.TEXTURE] }))
for (const n of meshNodes()) for (const p of n.getMesh().listPrimitives()) if (!p.getIndices()) {
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: p.getAttribute('POSITION').getCount() }, (_, i) => i)).setBuffer(buffer))
}
const before = tris()

// ---- 1. looks
const LOOK = {
  head: { color: [1, 0.96, 0.9, 1], emissive: [1, 0.94, 0.84] },
  blinker: { color: [0.16, 0.05, 0, 1], emissive: [1, 0.3, 0] },
  tail: { color: [0.15, 0, 0.01, 1], emissive: [1, 0.03, 0.09] },
  lens: { color: [1, 1, 1, 0.12], blend: true },
  window: { color: [0.04, 0.05, 0.07, 0.6], blend: true },
}
const looks = {}
const lookMaterial = (kind) => {
  if (looks[kind]) return looks[kind]
  const l = LOOK[kind]
  const m = doc.createMaterial(`look-${kind}`).setBaseColorFactor(l.color).setMetallicFactor(0).setRoughnessFactor(0.1).setDoubleSided(true)
  if (l.emissive) m.setEmissiveFactor(l.emissive)
  if (l.blend) m.setAlphaMode('BLEND')
  return (looks[kind] = m)
}
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
let looked = 0
for (const node of meshNodes()) {
  for (const prim of [...node.getMesh().listPrimitives()]) {
    const name = prim.getMaterial()?.getName() ?? ''
    const whole = cfg.kinds?.[name]
    if (whole) { prim.setMaterial(lookMaterial(whole)); looked++; continue }
    const rule = cfg.rules?.[name]
    if (!rule) continue
    // Split the primitive's triangles by kind; null keeps the original material.
    const M = node.getWorldMatrix(), pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
    const groups = new Map()
    for (let t = 0; t < idx.getCount(); t += 3) {
      const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
      const c = [0, 0, 0], u = [0, 0]
      for (const i of v) {
        const w = worldPoint(M, pos.getElement(i, []))
        for (let d = 0; d < 3; d++) c[d] += w[d] / 3
        if (uv) { const q = uv.getElement(i, []); u[0] += q[0] / 3; u[1] += q[1] / 3 }
      }
      const kind = rule({ c, uv: u }) ?? null
      if (!groups.has(kind)) groups.set(kind, [])
      groups.get(kind).push(...v)
    }
    for (const [kind, list] of groups) {
      if (kind === null) continue
      const part = prim.clone().setMaterial(lookMaterial(kind))
      part.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(buffer))
      const partNode = doc.createNode(`look-${kind}`).setMesh(doc.createMesh(`look-${kind}`).addPrimitive(part)).setMatrix(node.getMatrix())
      ;(node.getParentNode() ?? root.listScenes()[0]).addChild(partNode)
      looked++
    }
    const rest = groups.get(null) ?? []
    if (rest.length) prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(rest)).setBuffer(buffer))
    else prim.dispose()
  }
}
console.log('look parts:', looked, Object.keys(looks).join(' '))

// ---- 2. simplify
// Materials are never merged: the vehicles find paint and tyres by material name, and identical-looking
// materials (a tyre and a black plastic) would end up sharing one name.
await doc.transform(weld())
const isPaint = (p) => cfg.paint.test(p.getMaterial()?.getName() ?? '')
/**
 * Simplifies one primitive, weighing normals (shading) and UVs (textures) so collapses keep the look.
 * Permissive lets it work across the normal and UV seams that otherwise block most of these models.
 */
function simplifyLook(prim, ratio, error, flags, attrScale = 1) {
  const idx = Uint32Array.from(prim.getIndices().getArray())
  const pos = Float32Array.from(prim.getAttribute('POSITION').getArray())
  const n = pos.length / 3
  const nrm = prim.getAttribute('NORMAL')?.getArray(), uv = prim.getAttribute('TEXCOORD_0')?.getArray()
  const stride = (nrm ? 3 : 0) + (uv ? 2 : 0)
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3)
  let out
  if (!stride) [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, error, flags)
  else {
    const attrs = new Float32Array(n * stride), weights = []
    for (let i = 0; i < n; i++) {
      let o = i * stride
      if (nrm) for (let d = 0; d < 3; d++) attrs[o++] = nrm[i * 3 + d]
      if (uv) for (let d = 0; d < 2; d++) attrs[o++] = uv[i * 2 + d]
    }
    // In absolute mode the weights are in the same units as the error: a normal turned by ~0.25 or a UV
    // shift of ~0.05 costs the whole error budget.
    if (nrm) weights.push(4 * attrScale, 4 * attrScale, 4 * attrScale)
    if (uv) weights.push(20 * attrScale, 20 * attrScale)
    ;[out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, attrs, stride, weights, null, target, error, flags)
  }
  if (out.length) prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(buffer))
}
// Errors are absolute: a fraction of the vehicle length, so small parts are simplified as much as large ones.
const span = (() => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const n of meshNodes()) { const M = n.getWorldMatrix(); for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); const mn = a.getMin([]), mx = a.getMax([]); for (const c of [mn, mx]) { const w = worldPoint(M, c); for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], w[d]); hi[d] = Math.max(hi[d], w[d]) } } } } return Math.max(...hi.map((v, d) => v - lo[d])) })()
for (const node of meshNodes()) {
  const panel = node.getName().startsWith('panel-')
  const M = node.getWorldMatrix(), scale = Math.hypot(M[0], M[1], M[2]) || 1
  const local = (fraction) => (fraction * span) / scale
  for (const prim of node.getMesh().listPrimitives()) {
    const mat = prim.getMaterial()?.getName() ?? ''
    if (prim.getIndices().getCount() / 3 < 64 || mat.startsWith('look-')) continue
    // Panels keep their borders (the outlines); other parts may also drop tiny loose bits.
    // Paint: glossy, so shading changes cost ten times more than on trim.
    if (isPaint(prim)) simplifyLook(prim, cfg.paintRatio, local(cfg.paintError), ['LockBorder', 'ErrorAbsolute'], 10 * local(cfg.paintError))
    else {
      const e = local(cfg.error)
      simplifyLook(prim, cfg.ratio, e, panel ? ['LockBorder', 'Permissive', 'ErrorAbsolute'] : ['Permissive', 'Prune', 'ErrorAbsolute'], e)
    }
  }
}

// ---- 3. merge unnamed parts per material
if (cfg.join) {
  // Tyres are found by material in some vehicles: keep each one its own part (the ground shadow needs four).
  let tyre = 0
  const tyreNodes = meshNodes().filter((n) => cfg.tyre?.test(n.getMesh().listPrimitives()[0]?.getMaterial()?.getName() ?? '') && !n.getName().startsWith('tyre-'))
  if (tyreNodes.length === 1) {
    // All four tyres in one mesh: split it into wheels by quarter around its centre.
    const node = tyreNodes[0], prim = node.getMesh().listPrimitives()[0], M = node.getWorldMatrix()
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
    const W = Array.from({ length: pos.getCount() }, (_, i) => worldPoint(M, pos.getElement(i, [])))
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
    for (const w of W) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], w[d]); hi[d] = Math.max(hi[d], w[d]) }
    const mid = lo.map((v, d) => (v + hi[d]) / 2)
    const quarters = new Map()
    for (let t = 0; t < idx.getCount(); t += 3) {
      const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
      const c = [0, 2].map((d) => (W[v[0]][d] + W[v[1]][d] + W[v[2]][d]) / 3 > mid[d] ? 1 : 0)
      const key = `${c[0]}${c[1]}`
      if (!quarters.has(key)) quarters.set(key, [])
      quarters.get(key).push(...v)
    }
    for (const list of quarters.values()) {
      const part = prim.clone()
      part.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(buffer))
      const name = `tyre-${++tyre}`
      ;(node.getParentNode() ?? root.listScenes()[0]).addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)).setMatrix(node.getMatrix()))
    }
    node.getMesh().dispose(); node.dispose()
  } else for (const n of tyreNodes) n.setName(`tyre-${++tyre}`)
  await doc.transform(flatten())
  const keepName = (s) => s.startsWith('panel-') || s.startsWith('tyre-')
  for (const n of meshNodes()) if (!keepName(n.getName())) { n.setName(''); n.getMesh().setName('') }
  await doc.transform(join({ keepNamed: true }))
}
await doc.transform(weld(), prune({ keepLeaves: false }))
console.log(`triangles ${before} → ${tris()}, mesh nodes ${meshNodes().length}`)

// ---- 4. textures and compression
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texture ?? 512, cfg.texture ?? 512], quality: 80 }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
