// Builds public/models/convertible.glb from the original Jaguar F-Type Convertible file
// (a SketchUp export: one mesh per material, all paint in a single mesh):
//  1. drops SketchUp edge lines, badges and number plates; blanks logos in interior textures
//  2. sorts the paint's connected pieces into panels; the black soft top becomes the roof panel
//  3. simplifies the very dense parts (interior, chrome, grille mesh, wheels), compresses.
import { getBounds, NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const scene = root.listScenes()[0]
const buffer = root.listBuffers()[0]
const PREFIX = '2021_Jaguar_F-Type_Convertible_R-Dynamic_'
const short = (m) => (m?.getName() ?? '').replace(PREFIX, '')
const triCount = () => root.listMeshes().reduce((t, m) => t + m.listPrimitives().reduce((n, p) => n + (p.getMode() === 4 ? (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3 : 0), 0), 0)
console.log('triangles in:', triCount())

// ---- 1. edge lines, badges, number plates
let removed = 0
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  if (prim.getMode() !== 4 || /^(edge_color000255|GreenBadges|RedBadges|material)$/.test(short(prim.getMaterial()))) { prim.dispose(); removed++ }
}
for (const node of root.listNodes()) { const m = node.getMesh(); if (m && !m.listPrimitives().length) { m.dispose(); node.dispose() } }
console.log('primitives removed:', removed)

// Logos in interior textures: the steering-wheel leaper and the speaker brand.
for (const tex of root.listTextures()) {
  const users = root.listMaterials().filter((m) => m.getBaseColorTexture() === tex).map(short)
  if (!users.includes('SteeringWheelIcons') && !users.includes('Meridian')) continue
  const img = sharp(Buffer.from(tex.getImage())); const { width, height } = await img.metadata()
  const box = users.includes('Meridian') ? { left: 0, top: 0, width, height } : { left: Math.round(width * 0.08), top: Math.round(height * 0.52), width: Math.round(width * 0.5), height: Math.round(height * 0.2) }
  const patch = await sharp({ create: { width: box.width, height: box.height, channels: 3, background: { r: 38, g: 38, b: 38 } } }).png().toBuffer()
  tex.setImage(await img.composite([{ input: patch, left: box.left, top: box.top }]).png().toBuffer()).setMimeType('image/png')
  console.log('logo blanked in texture of', users.join(','))
}

await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

// SketchUp exports every face twice (front and back) and splits vertices per face. Keep one copy of
// each face (the app draws both sides) and merge vertices that share a position and roughly a normal,
// so surfaces are connected again and can be simplified.
{
  let before = 0, after = 0
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
    if (!idx || !nor) continue
    const P = (i) => pos.getElement(i, []), N = (i) => nor.getElement(i, []), U = (i) => (uv ? uv.getElement(i, []) : null)
    const pkey = (i) => P(i).map((x) => Math.round(x * 1e3)).join(',') + (uv ? '|' + U(i).map((x) => Math.round(x * 1e4)).join(',') : '')
    // merged vertices: position(+uv) group → clusters of similar normals
    const groups = new Map(); const out = { P: [], N: [], U: [] }
    const vertexFor = (i) => {
      const k = pkey(i); const n = N(i)
      let list = groups.get(k); if (!list) { list = []; groups.set(k, list) }
      for (const c of list) { const d = c.n[0] * n[0] + c.n[1] * n[1] + c.n[2] * n[2]; if (d > 0.94 * c.len) { c.sum = c.sum.map((x, j) => x + n[j]); return c.id } }
      const id = out.P.length; out.P.push(P(i)); out.N.push(null); out.U.push(U(i))
      const c = { id, n, len: 1, sum: [...n] }; list.push(c); return id
    }
    const seen = new Set(); const tris = []
    const count = idx.getCount() / 3; before += count
    for (let t = 0; t < count; t++) {
      const v = [0, 1, 2].map((k) => idx.getScalar(t * 3 + k))
      const face = v.map((i) => P(i).map((x) => Math.round(x * 1e3)).join(',')).sort().join(';')
      if (seen.has(face)) continue
      seen.add(face)
      tris.push(v.map(vertexFor))
    }
    for (const list of groups.values()) for (const c of list) { const l = Math.hypot(...c.sum) || 1; out.N[c.id] = c.sum.map((x) => x / l) }
    after += tris.length
    prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(out.P.flat())).setBuffer(buffer))
    prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(out.N.flat())).setBuffer(buffer))
    if (uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(out.U.flat())).setBuffer(buffer))
    for (const s of prim.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(s)) prim.setAttribute(s, null)
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(tris.flat())).setBuffer(buffer))
  }
  console.log(`double faces removed: ${before} → ${after} triangles`)
}

// Car axes, scaled to the real length for the rules below (the file stays in its own units).
const sb = getBounds(scene)
const S = 4.47 / (sb.max[2] - sb.min[2])
const cx = (sb.max[0] + sb.min[0]) / 2, cz = (sb.max[2] + sb.min[2]) / 2
const toCar = (w) => [(w[2] - cz) * S, (w[1] - sb.min[1]) * S, -(w[0] - cx) * S]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())

function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices()
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    list.push({ v, c, keys })
  }
  return list
}
function pieces(tris) {
  const parent = new Map()
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a) } return a }
  for (const t of tris) for (const k of t.keys) if (!parent.has(k)) parent.set(k, k)
  for (const t of tris) { const a = find(t.keys[0]); parent.set(find(t.keys[1]), a); parent.set(find(t.keys[2]), a) }
  const ids = tris.map((t) => find(t.keys[0]))
  const info = new Map()
  tris.forEach((t, k) => {
    let p = info.get(ids[k]); if (!p) { p = { tris: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; info.set(ids[k], p) }
    p.tris++; for (let d = 0; d < 3; d++) { p.min[d] = Math.min(p.min[d], t.c[d]); p.max[d] = Math.max(p.max[d], t.c[d]) }
  })
  for (const p of info.values()) { p.mid = p.min.map((v, d) => (v + p.max[d]) / 2); p.size = p.max.map((v, d) => v - p.min[d]) }
  return { ids, info }
}
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}

// ---- paint and soft top: after dropping one face of each pair, neighbours can face opposite ways,
// which shades as blotches. Turn every face outward, then rebuild smooth normals (with creases).
function reorient(node, prim, creaseDeg = 40) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices()
  const tris = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]), e2 = P[2].map((x, d) => x - P[0][d])
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const area = Math.hypot(...n) / 2 || 1e-12
    tris.push({ v, keys, c, P, n: n.map((x) => x / (2 * area)), area })
  }
  const flip = (t) => { t.v = [t.v[0], t.v[2], t.v[1]]; t.keys = [t.keys[0], t.keys[2], t.keys[1]]; t.P = [t.P[0], t.P[2], t.P[1]]; t.n = t.n.map((x) => -x) }
  const ekey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const owners = new Map()
  tris.forEach((t, k) => { for (let e = 0; e < 3; e++) { const key = ekey(t.keys[e], t.keys[(e + 1) % 3]); if (!owners.has(key)) owners.set(key, []); owners.get(key).push(k) } })
  const forward = (t, a, b) => { for (let e = 0; e < 3; e++) if (t.keys[e] === a && t.keys[(e + 1) % 3] === b) return true; return false }
  const seen = new Uint8Array(tris.length)
  const centre = [0, 0.6, 0]
  for (let s = 0; s < tris.length; s++) {
    if (seen[s]) continue
    const group = [s]; seen[s] = 1
    for (let q = 0; q < group.length; q++) {
      const t = tris[group[q]]
      for (let e = 0; e < 3; e++) {
        const a = t.keys[e], b = t.keys[(e + 1) % 3]
        const os = owners.get(ekey(a, b)); if (os.length !== 2) continue
        const o = os[0] === group[q] ? os[1] : os[0]
        if (seen[o]) continue
        if (forward(tris[o], a, b)) flip(tris[o])
        seen[o] = 1; group.push(o)
      }
    }
    // outward: faces should point away from the middle of the car, area-weighted
    let score = 0
    for (const k of group) { const t = tris[k]; score += t.area * t.n.reduce((acc, x, d) => acc + x * (t.c[d] - centre[d]), 0) }
    if (score < 0) for (const k of group) flip(tris[k])
  }
  // smooth normals per corner, faces at the same position within the crease angle
  const byKey = new Map()
  tris.forEach((t, k) => t.keys.forEach((key) => { if (!byKey.has(key)) byKey.set(key, []); byKey.get(key).push(k) }))
  const cos = Math.cos((creaseDeg * Math.PI) / 180)
  const semantics = prim.listSemantics(); const attrs = semantics.map((s) => prim.getAttribute(s))
  const src = attrs.map((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])))
  const out = semantics.map(() => [])
  const ni = semantics.indexOf('NORMAL')
  const newIdx = []
  for (const t of tris) for (let c = 0; c < 3; c++) {
    const n = [0, 0, 0]
    for (const o of byKey.get(t.keys[c])) { const on = tris[o].n; if (on[0] * t.n[0] + on[1] * t.n[1] + on[2] * t.n[2] < cos) continue; for (let d = 0; d < 3; d++) n[d] += on[d] * tris[o].area }
    const w = [-n[2], n[1], n[0]] // car → world direction
    let local = [0, 1, 2].map((col) => M[col * 4] * w[0] + M[col * 4 + 1] * w[1] + M[col * 4 + 2] * w[2])
    const l = Math.hypot(...local) || 1; local = local.map((x) => x / l)
    semantics.forEach((s, k) => out[k].push(k === ni ? local : src[k][t.v[c]]))
    newIdx.push(newIdx.length)
  }
  semantics.forEach((s, k) => prim.setAttribute(s, doc.createAccessor().setType(attrs[k].getType()).setArray(new Float32Array(out[k].flat())).setBuffer(buffer)))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(newIdx)).setBuffer(buffer))
  return tris.length
}
for (const node of meshNodes()) for (const prim of node.getMesh().listPrimitives()) {
  if (/^(Sunset_Gold_Gloss|BlackTrims)$/.test(short(prim.getMaterial()))) console.log('re-normalled', short(prim.getMaterial()), reorient(node, prim))
}
await doc.transform(weld()) // corners that ended up identical share a vertex again

// ---- badges modelled in chrome: remove every chrome/black piece lying wholly inside these boxes
const BADGE_BOXES = [
  [[2.16, 0.44, -0.06], [2.2, 0.55, 0.06]], // grille emblem
  [[2.13, 0.46, -0.41], [2.17, 0.5, -0.27]], // grille model badge
  [[-2.08, 0.86, -0.1], [-1.98, 0.9, 0.1]], // trunk: leaper and lettering
  [[-2.14, 0.65, 0.46], [-2.07, 0.7, 0.59]], // rear right model badge
  [[-2.15, 0.65, -0.62], [-2.05, 0.7, -0.4]], // rear left model name
]
{
  let gone = 0
  for (const node of meshNodes()) for (const prim of node.getMesh().listPrimitives()) {
    if (short(prim.getMaterial()) === 'Sunset_Gold_Gloss') continue
    const tris = triangles(node, prim); const { ids, info } = pieces(tris)
    const drop = new Set([...info.entries()].filter(([, p]) => BADGE_BOXES.some(([lo, hi]) => [0, 1, 2].every((d) => p.min[d] >= lo[d] && p.max[d] <= hi[d]))).map(([id]) => id))
    if (!drop.size) continue
    const keep = tris.filter((_, k) => !drop.has(ids[k])); gone += tris.length - keep.length
    setTriangles(prim, keep)
  }
  console.log('badge triangles removed:', gone)
}

// ---- 2. panels from the paint's pieces (found by inspection; car axes, metres)
const side = (z) => (z < 0 ? 'l' : 'r')
function paintPiece(p) {
  const [, , mz] = p.mid, s = side(mz)
  if (p.max[1] > 1.0 && p.min[0] > -0.2 && p.max[0] < 0.7 && p.size[2] > 1) return 'windscreen-frame'
  if (p.min[1] > 0.88 && p.min[0] > 0.1 && p.max[0] < 0.45 && Math.abs(mz) > 0.7) return `mirror-${s}`
  if (p.min[0] > 0.4 && p.min[1] > 0.6 && p.size[0] > 1) return 'hood' // clamshell, over the fenders
  if (p.min[0] > 1.4 && p.max[1] < 0.75) return 'bumper-front'
  if (p.min[0] > 0.4 && p.max[0] < 1.2 && Math.abs(mz) > 0.8) return `fender-${s}`
  if (p.min[0] > -0.85 && p.max[0] < 0.6 && p.size[1] > 0.5 && Math.abs(mz) > 0.7) return `door-${s}`
  if (p.max[1] < 0.55 && p.size[0] > 1.5) return `sill-${s}`
  if (p.min[1] > 0.78 && p.max[0] < -1.2 && p.size[2] > 1.0) return 'trunk'
  if (p.max[0] < -1.4 && p.max[1] < 0.85) return 'bumper-rear'
  if (p.max[0] < -0.6 && Math.abs(mz) > 0.6) return `quarter-${s}`
  return null
}
function blackPiece(p) {
  if (p.size[0] > 1 && p.min[1] > 0.85) return 'roof' // the soft top
  if (p.min[0] > 0.1 && p.max[0] < 0.5 && Math.abs(p.mid[2]) > 0.65) return `mirror-${side(p.mid[2])}` // mirror bases
  return null
}

const counts = {}
for (const node of meshNodes()) {
  for (const prim of node.getMesh().listPrimitives()) {
    const m = short(prim.getMaterial())
    const rule = m === 'Sunset_Gold_Gloss' ? paintPiece : m === 'BlackTrims' ? blackPiece : null
    if (!rule) continue
    const tris = triangles(node, prim)
    const { ids, info } = pieces(tris)
    const big = [...info.entries()].filter(([, p]) => p.tris >= 150).map(([id, p]) => ({ id, p, label: rule(p) }))
    const labelOf = new Map(big.map((b) => [b.id, b.label]))
    // Small pieces (clips, trim strips) join the big piece around them, or the nearest one.
    for (const [id, p] of info) {
      if (labelOf.has(id)) continue
      const inside = big.filter((b) => b.label && p.mid.every((v, d) => v >= b.p.min[d] - 0.02 && v <= b.p.max[d] + 0.02))
      const pool = inside.length ? inside : big.filter((b) => b.label)
      const near = pool.reduce((a, b) => (Math.hypot(...b.p.mid.map((v, d) => v - p.mid[d])) < Math.hypot(...a.p.mid.map((v, d) => v - p.mid[d])) ? b : a), pool[0])
      labelOf.set(id, m === 'BlackTrims' && !inside.length ? null : near?.label ?? null)
    }
    const labels = new Map()
    tris.forEach((t, k) => { const l = labelOf.get(ids[k]); if (!l) return; if (!labels.has(l)) labels.set(l, []); labels.get(l).push(t) })
    const taken = new Set([...labels.values()].flat())
    const rest = tris.filter((t) => !taken.has(t))
    const parent = node.getParentNode()
    for (const [l, list] of labels) {
      const part = prim.clone(); setTriangles(part, list)
      const partNode = doc.createNode(`panel-${l}`).setMesh(doc.createMesh(`panel-${l}`).addPrimitive(part)).setMatrix(node.getMatrix())
      if (parent) parent.addChild(partNode); else scene.addChild(partNode)
      counts[l] = (counts[l] ?? 0) + list.length
    }
    if (rest.length) setTriangles(prim, rest); else prim.dispose()
  }
}
for (const node of meshNodes()) { const m = node.getMesh(); if (!m.listPrimitives().length) { m.dispose(); node.dispose() } }
console.log('panel triangles:', counts)

// The soft top gets its own material so the app can give it a fabric finish.
{
  const black = root.listMaterials().find((m) => short(m) === 'BlackTrims')
  const top = black.clone().setName('Soft_Top')
  for (const node of meshNodes()) if (node.getName() === 'panel-roof') node.getMesh().listPrimitives().forEach((p) => p.setMaterial(top))
}

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], trunk: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], 'windscreen-frame': [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-l': [0.2, 0.8, 0.3], 'door-r': [0.2, 0.8, 0.3], 'quarter-l': [0.5, 0.3, 0.1], 'quarter-r': [0.5, 0.3, 0.1], 'sill-l': [0.1, 0.1, 0.5], 'sill-r': [0.1, 0.1, 0.5], 'mirror-l': [1, 1, 1], 'mirror-r': [1, 1, 1] }
  const mats = {}
  for (const node of meshNodes()) {
    const name = node.getMesh().getName(); if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5, 0.5, 0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
}

// ---- 3. simplify the dense parts; paint keeps nearly all its detail
const RATIOS = {
  Interior: 0.12, ChromeTrims: 0.3, Grille1: 0.25, Grille2: 0.4, Rims1: 0.35, Rims2: 0.35, Calipers: 0.3, BrakeRotors1: 0.4, BrakeRotors2: 0.3, BrakeRotorsScrew: 0.2,
  BlackChrome: 0.4, BlackChrome1: 0.4, Black1: 0.5, Reflectors: 0.4, BrakeLightsGlass: 0.5, HeadLightsGlass: 0.5, Tires: 0.5, BlackTrims: 0.5, Soft_Top: 0.5,
  Icons1: 0.5, SteeringWheelIcons: 0.5, DarkRed: 0.5, Red1: 0.5,
}
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const name = short(prim.getMaterial())
  const ratio = RATIOS[name]
  if (ratio && prim.getIndices().getCount() / 3 > 500) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: name === 'Sunset_Gold_Gloss' || name === 'Soft_Top' ? 0.0004 : 0.004, lockBorder: name === 'Sunset_Gold_Gloss' || name === 'Soft_Top' })
}
await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
