// Builds the pickup model (before slim.mjs) from "Ford F-150 Raptor" by Vehsource | VHS Mods (CC BY 4.0):
//  1. drops the engine (hidden under the hood), the police equipment (light strips, siren lens, radar)
//     and the badges (FORD letters on grille and tailgate, model badge, steering-wheel logo)
//  2. lamps: each lamp triangle takes a shared look from the colour of its texture atlas tile
//     (orange: blinker, red: tail, clear: headlamp at the front / clear lens at the rear);
//     glass: lamp lenses vs tinted windows by position
//  3. tyres named "tyre-fl", ... (the two spares in the bed "tyre-spare-1/2"); untextured and simplified
//     (the app draws them plain black)
//  4. paint and trims named after their panels ("panel-hood", ...): the doors, hood, tailgate and front
//     bumper are their own parts; the body shell splits into its modelled pieces (front fenders,
//     cab, roof, bed), which are divided along their seams.
// usage: node build-raptor.mjs <in.glb> <out.glb>
// Car axes used by every rule: X forward, Y up from the ground, Z to the car's right; metres.
// The file has the nose along -z and the driver's side at -x: car = [-z, y + 0.63, x].
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, simplifyPrimitive, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'
await MeshoptSimplifier.ready
import sharp from 'sharp'

const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(input)
const root = doc.getRoot()
const scene = root.listScenes()[0]
const buffer = root.listBuffers()[0]
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const primOf = (n) => n.getMesh().listPrimitives()[0]
const matOf = (n) => primOf(n)?.getMaterial()?.getName() ?? ''
const triCount = () => meshNodes().reduce((s, n) => s + n.getMesh().listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0)
console.log('triangles in:', triCount())

const toCar = (w) => [-w[2], w[1] + 0.63, w[0]]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
const dropTree = (n) => { for (const c of n.listChildren()) dropTree(c); n.getMesh()?.dispose(); n.dispose() }
const ancestors = (n) => { const out = []; for (let p = n.getParentNode(); p; p = p.getParentNode()) out.push(p.getName()); return out }

// ---- 1. engine, police equipment, duplicate lamp copies, steering-wheel logo
const DROP = [/^engine_new_0$/, /^extra_\d/, /^siren_glass/, /^radar_/, /^indicator_[lr]f\.001/]
let dropped = 0
for (const n of [...root.listNodes()]) if (DROP.some((re) => re.test(n.getName())) && !n.isDisposed?.()) { dropTree(n); dropped++ }
for (const n of meshNodes()) if (matOf(n) === 'for_badge.001') { n.getMesh().dispose(); n.dispose(); dropped++ }
console.log('groups dropped:', dropped)

// Texture coordinates only where a texture uses them, so UV seams don't split smooth vertices.
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const m = prim.getMaterial()
  const textured = m && (m.getBaseColorTexture() || m.getNormalTexture() || m.getMetallicRoughnessTexture() || m.getEmissiveTexture() || m.getOcclusionTexture())
  if (!textured) for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
}
await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

// ---- helpers
function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(), uv = prim.getAttribute('TEXCOORD_0')
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]), e2 = P[2].map((x, d) => x - P[0][d])
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l)
    const uvs = uv ? v.map((i) => uv.getElement(i, [])) : null
    list.push({ v, c, n, keys, P, uvs })
  }
  return list
}
/** Connected pieces (joined by position): piece id per triangle, and each piece's box and size. */
function pieces(tris) {
  const parent = new Map()
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a) } return a }
  for (const t of tris) for (const k of t.keys) if (!parent.has(k)) parent.set(k, k)
  for (const t of tris) { const a = find(t.keys[0]); parent.set(find(t.keys[1]), a); parent.set(find(t.keys[2]), a) }
  const ids = tris.map((t) => find(t.keys[0]))
  const info = new Map()
  tris.forEach((t, k) => {
    let p = info.get(ids[k]); if (!p) { p = { tris: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; info.set(ids[k], p) }
    p.tris++; for (const q of t.P) for (let d = 0; d < 3; d++) { p.min[d] = Math.min(p.min[d], q[d]); p.max[d] = Math.max(p.max[d], q[d]) }
  })
  for (const p of info.values()) { p.size = p.max.map((v, d) => v - p.min[d]); p.mid = p.min.map((v, d) => (v + p.max[d]) / 2) }
  return { ids, info }
}
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}
/** Splits a node's (single-primitive) triangles into named sibling parts; null labels stay in the node. */
function splitNode(node, labelOf, { material, prefix = 'panel-' } = {}) {
  const prim = primOf(node)
  const tris = triangles(node, prim)
  const groups = new Map()
  tris.forEach((t, k) => { const l = labelOf(t, k, tris); if (!groups.has(l)) groups.set(l, []); groups.get(l).push(t) })
  const parent = node.getParentNode()
  for (const [l, list] of groups) {
    if (l === null || l === undefined) continue
    const part = prim.clone(); setTriangles(part, list)
    if (material?.(l)) part.setMaterial(material(l))
    const name = l === 'DROP' ? null : `${prefix}${l}`
    if (!name) continue
    const partNode = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)).setMatrix(node.getMatrix())
    ;(parent ?? scene).addChild(partNode)
  }
  const rest = groups.get(null) ?? groups.get(undefined) ?? []
  if (rest.length) setTriangles(prim, rest); else { node.getMesh().dispose(); node.dispose() }
  return groups
}
const byName = (name) => root.listNodes().find((n) => n.getName() === name && n.getMesh())

// ---- 1b. badges: separate raised pieces
// Grille: the painted FORD letters (four pieces standing on the grille). Tailgate: the FORD letters and
// the model badge (thin pieces on its face), and the badge's black backing.
function dropPieces(node, test) {
  const tris = triangles(node, primOf(node)); const { ids, info } = pieces(tris)
  const keep = tris.filter((_, k) => !test(info.get(ids[k])))
  const removed = tris.length - keep.length
  if (removed) setTriangles(primOf(node), keep)
  return removed
}
let badgeTris = 0
const isGrilleLetter = (p) => p.min[0] > 2.6 && p.min[1] > 1.02 && p.max[1] < 1.15 && Math.abs(p.mid[2]) < 0.6 && p.tris < 600 && p.size[0] < 0.12
// The grille's centre bar is shaped around the letters: once they are gone, a plain body-colour bar
// covers the band, following the grille's curve (the letters' front faces).
{
  const shell = byName('Object_55')
  const tris = triangles(shell, primOf(shell)); const { ids, info } = pieces(tris)
  const front = new Map() // z bin (2 cm) → frontmost x of the letters
  let y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9
  tris.forEach((t, k) => {
    if (!isGrilleLetter(info.get(ids[k]))) return
    for (const q of t.P) {
      const b = Math.round(q[2] / 0.02); front.set(b, Math.max(front.get(b) ?? -1e9, q[0]))
      y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2])
    }
  })
  const bins = [...front.keys()].sort((a, b) => a - b)
  const xAt = (z) => { const b = Math.round(z / 0.02); let best = bins[0]; for (const k of bins) if (Math.abs(k - b) < Math.abs(best - b)) best = k; return front.get(best) + 0.002 }
  const N = 40, pos = [], nrm = [], idx = []
  const toFile = (c) => [c[2], c[1] - 0.63, -c[0]]
  for (let i = 0; i <= N; i++) {
    const z = z0 + ((z1 - z0) * i) / N
    const dz = 0.02, slope = (xAt(z + dz) - xAt(z - dz)) / (2 * dz)
    const l = Math.hypot(1, slope); const nCar = [1 / l, 0, -slope / l]
    for (const y of [y0 - 0.004, y1 + 0.004]) { pos.push(...toFile([xAt(z), y, z])); nrm.push(nCar[2], nCar[1], -nCar[0]) }
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buffer))
    .setMaterial(primOf(shell).getMaterial())
  scene.addChild(doc.createNode('panel-grille').setMesh(doc.createMesh('panel-grille').addPrimitive(prim)))
  console.log('grille bar', { y: [y0.toFixed(3), y1.toFixed(3)], z: [z0.toFixed(3), z1.toFixed(3)] })
}
badgeTris += dropPieces(byName('Object_55'), isGrilleLetter)
badgeTris += dropPieces(byName('Object_72'), (p) => p.size[0] < 0.04 && p.min[1] > 1.0 && p.max[1] < 1.2 && p.tris < 700)
badgeTris += dropPieces(byName('Object_71'), (p) => p.size[0] < 0.04 && p.min[1] > 1.0 && p.max[1] < 1.1 && p.tris < 600)
console.log('badge triangles removed:', badgeTris)

// ---- 2. lamps and glass
const LOOK_NAMES = ['head', 'blinker', 'tail', 'lens', 'window']
const look = Object.fromEntries(LOOK_NAMES.map((k) => [k, doc.createMaterial(`look-${k}`).setBaseColorFactor([1, 1, 1, 1]).setDoubleSided(true)]))
/** Plain dark lamp housing (for atlas tiles that are dark, or the atlas' blue police strobes). */
const housing = doc.createMaterial('lamp-housing').setBaseColorFactor([0.03, 0.03, 0.035, 1]).setMetallicFactor(0.3).setRoughnessFactor(0.35)
const images = new Map()
async function imageOf(material) {
  const tex = material.getBaseColorTexture(); if (!tex) return null
  if (!images.has(tex)) {
    const { data, info } = await sharp(Buffer.from(tex.getImage())).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    images.set(tex, { data, w: info.width, h: info.height })
  }
  const info = material.getBaseColorTextureInfo()
  const tt = info?.getExtension('KHR_texture_transform')
  return { img: images.get(tex), offset: tt?.getOffset() ?? [0, 0], scale: tt?.getScale() ?? [1, 1] }
}
const frac = (x) => ((x % 1) + 1) % 1
function texel(src, uv) {
  const u = frac(uv[0] * src.scale[0] + src.offset[0]), v = frac(uv[1] * src.scale[1] + src.offset[1])
  const { data, w, h } = src.img
  const x = Math.min(w - 1, Math.floor(u * w)), y = Math.min(h - 1, Math.floor(v * h))
  const i = (y * w + x) * 4
  return [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]
}
/** Look of one lamp triangle from its texture colour (mean of centroid and corners pulled towards it). */
function lampKind(src, t) {
  const mid = [0, 1].map((d) => (t.uvs[0][d] + t.uvs[1][d] + t.uvs[2][d]) / 3)
  const samples = [mid, ...t.uvs.map((q) => [0, 1].map((d) => (q[d] + 2 * mid[d]) / 3))]
  const c = [0, 0, 0]
  for (const s of samples) { const p = texel(src, s); for (let d = 0; d < 3; d++) c[d] += p[d] / samples.length }
  const [r, g, b] = c, mx = Math.max(r, g, b)
  const front = t.c[0] > 0
  if (mx < 0.16) return 'dark'
  if (b > r * 1.3 && b > g * 1.1) return 'dark' // police strobe tiles
  if (r > 0.35 && g < 0.45 * r && b < 0.5 * r) return 'tail'
  if (r > 0.45 && g >= 0.45 * r && b < 0.5 * r) return 'blinker'
  return front ? 'head' : 'lens'
}
const LAMP = /^(Headlamp__|vehiclelights|lasluces|deng\.)/
const lookCounts = {}
for (const node of meshNodes()) {
  const prim = primOf(node), m = prim.getMaterial()
  if (!m || !LAMP.test(m.getName()) || node.getMesh().listPrimitives().length !== 1) continue
  const src = await imageOf(m)
  const tris = triangles(node, prim)
  const kinds = tris.map((t) => (src && t.uvs ? lampKind(src, t) : t.c[0] > 0 ? 'head' : 'tail'))
  const groups = new Map()
  tris.forEach((t, k) => { const kind = kinds[k]; if (!groups.has(kind)) groups.set(kind, []); groups.get(kind).push(t) })
  const parent = node.getParentNode()
  for (const [kind, list] of groups) {
    lookCounts[kind] = (lookCounts[kind] ?? 0) + list.length
    const part = prim.clone(); setTriangles(part, list)
    part.setMaterial(kind === 'dark' ? housing : look[kind])
    if (kind !== 'dark') for (const s of part.listSemantics()) if (s.startsWith('TEXCOORD')) part.setAttribute(s, null)
    const name = `lamp-${kind}`
    const partNode = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)).setMatrix(node.getMatrix())
    ;(parent ?? scene).addChild(partNode)
  }
  node.getMesh().dispose(); node.dispose()
}
// Glass: lamp covers at the very front and back, tinted windows elsewhere.
for (const node of meshNodes()) {
  if (!/^glass\.006$/.test(matOf(node))) continue
  splitNode(node, (t) => (t.c[0] > 2.3 || t.c[0] < -2.8 ? 'lens' : 'window'), { material: (l) => look[l], prefix: 'glass-' })
}
for (const node of meshNodes()) if (node.getName() === 'glass-lens' || node.getName() === 'glass-window') lookCounts[node.getName()] = (lookCounts[node.getName()] ?? 0) + primOf(node).getIndices().getCount() / 3
console.log('lamp looks:', lookCounts)

// ---- 3. tyres
const TYRE = /^vehicle_generic_tyrewallblack(\.\d+)?$/
let spare = 0
for (const node of meshNodes()) {
  if (!TYRE.test(matOf(node))) continue
  const tris = triangles(node, primOf(node))
  const c = [0, 1, 2].map((d) => tris.reduce((s, t) => s + t.c[d], 0) / tris.length)
  if (c[1] > 0.9) node.setName(`tyre-spare-${++spare}`) // standing in the bed
  else node.setName(`tyre-${c[0] > 0 ? 'f' : 'r'}${c[2] < 0 ? 'l' : 'r'}`)
}
// The app draws tyres in plain matte black: no texture needed, and the knobbly tread can lose detail.
for (const node of meshNodes()) {
  if (!node.getName().startsWith('tyre-')) continue
  const prim = primOf(node)
  prim.getMaterial()?.setBaseColorTexture(null)
  for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
}
await doc.transform(weld())
for (const node of meshNodes()) if (node.getName().startsWith('tyre-')) simplifyPrimitive(primOf(node), { simplifier: MeshoptSimplifier, ratio: 0.12, error: 0.02 })
console.log('tyres:', meshNodes().filter((n) => n.getName().startsWith('tyre-')).map((n) => n.getName()).join(' '))

// ---- 4. panels
const side = (z) => (z < 0 ? 'l' : 'r')
/** Door groups: driver's side (dside) is the left. */
const doorOf = (node) => {
  const a = ancestors(node).find((s) => /^door_[dp]side_[fr]_/.test(s))
  if (!a) return null
  const [, dp, fr] = a.match(/^door_([dp])side_([fr])_/)
  return `door-${fr === 'f' ? 'front' : 'rear'}-${dp === 'd' ? 'l' : 'r'}`
}
const LINES = {
  /** The painted header between the headlamps belongs to the grille surround. */
  headerHalf: 0.6,
  /** Bottom of the cab's door openings: the rocker (sill) below, between the arches. */
  sillTop: 0.75,
  sillFront: 1.08,
  sillRear: -1.1,
  /** The cab's back wall, behind the bed. */
  cabBack: -1.12,
  /** The bed's front wall, facing the cab. */
  bedFront: -1.3,
}
/** The shell's pieces, told apart by their boxes. */
function shellLabel(t, p) {
  const [x, y, z] = t.c, s = side(z), az = Math.abs(z)
  if (p.min[0] > 1.0 && p.min[1] > 0.4 && p.size[2] > 2) return x > 2.4 && az < LINES.headerHalf ? 'grille' : `fender-${s}` // both front fenders, joined by the header
  if (p.min[0] > 2.6 && p.size[2] < 1.3) return 'grille' // painted grille surround
  if (p.max[0] < -1.1 && p.size[0] > 1.5) return x > LINES.bedFront && az < 0.8 ? 'load-bed' : `quarter-${s}` // the bed: sides, and its front wall
  if (p.max[0] < -2.8 && p.max[1] < 0.9) return 'bumper-rear' // painted ends of the rear bumper
  if (p.min[1] > 1.85) return 'roof' // roof panel and its trims
  if (p.max[0] < -1.15 && p.size[0] < 0.1) return 'rear-panel' // cab back above the bed
  // The cab: pillars and roof rails, the rocker under the door openings, its back wall.
  if (y < LINES.sillTop && x > LINES.sillRear && x < LINES.sillFront && az > 0.8) return `sill-${s}`
  if (x < LINES.cabBack && az < 0.85 && t.n[0] < -0.5) return 'rear-panel'
  return 'roof'
}
function doorLabel(door, t, p) {
  // The mirror on each front door: its painted cap and black housing.
  if (door.startsWith('door-front') && p.min[1] > 1.3 && Math.abs(p.mid[2]) > 0.95 && p.min[0] > 0.4) return `mirror-${side(t.c[2])}`
  return door
}
const counts = {}
const label = (node, fn) => { const groups = splitNode(node, fn); for (const [l, list] of groups) if (l) counts[l] = (counts[l] ?? 0) + list.length }
for (const node of meshNodes()) {
  const name = node.getName(), m = matOf(node), anc = ancestors(node).join('/')
  if (name.startsWith('panel-') || name.startsWith('lamp-') || name.startsWith('glass-') || name.startsWith('tyre-')) continue
  const door = doorOf(node)
  const paint = m === 'PANT_HUH'
  const tris = triangles(node, primOf(node)); const { ids, info } = pieces(tris)
  const pieceOf = (k) => info.get(ids[k])
  if (door) {
    if (paint) label(node, (t, k) => doorLabel(door, t, pieceOf(k)))
    else if (m === 'b55.004' || m === 'blackish.003') label(node, (t, k) => (door.startsWith('door-front') && pieceOf(k).min[1] > 1.3 && Math.abs(pieceOf(k).mid[2]) > 0.93 ? `mirror-${side(t.c[2])}` : null))
    continue
  }
  if (/bonnet_/.test(anc)) { if (paint) label(node, () => 'hood'); continue }
  if (/boot_/.test(anc)) { label(node, () => 'tailgate'); continue }
  if (/bumper_f_/.test(anc)) { if (m !== 'redpul' && m !== 'bw00a.002') label(node, () => 'bumper-front'); continue }
  if (name === 'Object_55') { label(node, (t, k) => shellLabel(t, pieceOf(k))); continue }
  if (name === 'Object_48') {
    // Body black trims: grille, rear bumper, bed liner and rail caps, fender vents.
    label(node, (t, k) => {
      const p = pieceOf(k), [x, y, z] = t.c
      if (p.min[0] > 2.6 && Math.abs(p.mid[2]) < 0.6 && p.max[1] < 1.3) return 'grille'
      if (p.max[0] < -2.85 && p.max[1] < 0.9) return 'bumper-rear'
      if (p.max[0] < -1.2 && p.min[0] > -3.1 && p.min[1] > 0.8 && p.size[0] > 1) return Math.abs(p.mid[2]) > 0.75 ? `quarter-${side(z)}` : 'load-bed' // rail caps on the bed sides; liner
      if (p.min[0] > 1.15 && p.max[0] < 1.55 && p.min[1] > 1.15 && p.max[1] < 1.4 && Math.abs(p.mid[2]) > 0.95) return `fender-${side(z)}` // fender vents
      void x; void y
      return null
    })
    continue
  }
  if (/misc_skirt_/.test(anc)) { label(node, (t) => `sill-${side(t.c[2])}`); continue } // running boards, along the sills
}
console.log('panel triangles:', counts)

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], tailgate: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], grille: [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-front-l': [0.2, 0.8, 0.3], 'door-front-r': [0.2, 0.8, 0.3], 'door-rear-l': [1, 0.4, 0.8], 'door-rear-r': [1, 0.4, 0.8], 'quarter-l': [0.55, 0.3, 0.1], 'quarter-r': [0.55, 0.3, 0.1], 'sill-l': [0.1, 0.5, 0.5], 'sill-r': [0.1, 0.5, 0.5], 'mirror-l': [1, 1, 1], 'mirror-r': [1, 1, 1], 'rear-panel': [0.9, 0.1, 0.1], 'load-bed': [0.4, 0.4, 0.4] }
  const mats = {}
  for (const node of meshNodes()) {
    const name = node.getName(); if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5, 0.5, 0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
  // Lamps in plain colours for checking.
  const LC = { head: [1, 1, 1, 1], blinker: [1, 0.35, 0, 1], tail: [1, 0, 0.05, 1], lens: [0.7, 0.9, 1, 0.4], window: [0.05, 0.06, 0.08, 0.7] }
  for (const [k, m] of Object.entries(look)) { m.setBaseColorFactor(LC[k]); if (k === 'lens' || k === 'window') m.setAlphaMode('BLEND') }
  if (process.env.NOTEX) for (const t of root.listTextures()) t.dispose()
}

await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await io.write(output, doc)
