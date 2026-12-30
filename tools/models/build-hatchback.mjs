// Builds public/models/hatchback.glb from the original RS3 file:
//  1. drops the engine, number plate and badges (rings, RS3 lettering)
//  2. keeps the authored smooth normals; welds vertices; fixes inward-facing triangles
//  3. splits body paint and end trims into parts named after panels ("panel-hood", ...) along the body's seams
//  4. simplifies only hidden-detail parts (tyre tread, upholstery, brakes), compresses.
import { getBounds, NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, simplifyPrimitive, weld } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'

const [input, output] = process.argv.slice(2)
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const scene = root.listScenes()[0]
const matName = (prim) => (prim.getMaterial()?.getName() ?? '').replace('M_2022_Audi_RS3_Hatchback_', '')
const triCount = () => root.listMeshes().reduce((t, m) => t + m.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
console.log('triangles in:', triCount())

// Car axes: x forward (0 = middle), y up (0 = ground), z right, in metres.
const sb = getBounds(scene)
const S = 4.389 / (sb.max[2] - sb.min[2])
const cx = (sb.max[0] + sb.min[0]) / 2
const cz = (sb.max[2] + sb.min[2]) / 2
const toCar = (w) => [(w[2] - cz) * S, (w[1] - sb.min[1]) * S, -(w[0] - cx) * S]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
const worldDir = (M, d) => { const v = [0, 1, 2].map((r) => M[r] * d[0] + M[4 + r] * d[1] + M[8 + r] * d[2]); const l = Math.hypot(...v) || 1; return v.map((x) => x / l) }
const dirToCar = (w) => [w[2], w[1], -w[0]]

// ---- 1. remove engine and plate
for (const node of root.listNodes()) {
  const prim = node.getMesh()?.listPrimitives()[0]
  if (prim && /engine__spec|Philippine_License_Plate/.test(prim.getMaterial()?.getName() ?? '')) {
    node.getMesh().dispose()
    node.dispose()
  }
}

// Drop texture coordinates of untextured parts so seams no longer split smooth vertices.
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  if (!prim.getMaterial()?.getBaseColorTexture()) for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
}
await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH] }), ...(process.env.NOWELD ? [] : [weld()]))

// ---- helpers over welded, indexed primitives
function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'); const nor = prim.getAttribute('NORMAL'); const idx = prim.getIndices()
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    // Position keys (0.1 mm): pieces are joined by position, not by vertex index,
    // because vertices on hard edges are kept apart by their normals.
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]); const e2 = P[2].map((x, d) => x - P[0][d])
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l)
    const vn = nor ? dirToCar(worldDir(M, [0, 1, 2].map((d) => v.reduce((s, i) => s + nor.getElement(i, [])[d], 0)))) : n
    list.push({ v, c, n, vn, keys })
  }
  return list
}

/** Connected pieces (union-find over shared vertices): piece id per triangle. */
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
  for (const p of info.values()) p.mid = p.min.map((v, d) => (v + p.max[d]) / 2)
  return { ids, info }
}

function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(root.listBuffers()[0]))
}

// ---- 1b. the roof spoiler ships with broken normals (its top surface is shaded as if it faced down):
// orient its triangles consistently and give it fresh smooth normals.
function repairNormals(node, prim, select, creaseDeg = 40) {
  const M = node.getWorldMatrix()
  const tris = triangles(node, prim)
  const { ids, info } = pieces(tris)
  const fix = new Set([...info.entries()].filter(([, p]) => select(p)).map(([id]) => id))
  const chosen = tris.map((_, k) => k).filter((k) => fix.has(ids[k]))
  if (!chosen.length) return 0
  // Consistent winding by walking across shared edges (edges named by position keys).
  const edgeOwners = new Map()
  const ekey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  for (const k of chosen) for (let e = 0; e < 3; e++) {
    const key = ekey(tris[k].keys[e], tris[k].keys[(e + 1) % 3])
    if (!edgeOwners.has(key)) edgeOwners.set(key, []); edgeOwners.get(key).push(k)
  }
  const forward = (k, a, b) => { const ks = tris[k].keys; for (let e = 0; e < 3; e++) if (ks[e] === a && ks[(e + 1) % 3] === b) return true; return false }
  const flip = (t) => { t.v = [t.v[0], t.v[2], t.v[1]]; t.keys = [t.keys[0], t.keys[2], t.keys[1]]; t.n = t.n.map((x) => -x) }
  const seen = new Set()
  for (const start of chosen) {
    if (seen.has(start)) continue
    const group = [start]; seen.add(start)
    for (let q = 0; q < group.length; q++) {
      const k = group[q]; const ks = tris[k].keys
      for (let e = 0; e < 3; e++) {
        const a = ks[e], b = ks[(e + 1) % 3]
        const owners = edgeOwners.get(ekey(a, b)); if (owners.length !== 2) continue
        const o = owners[0] === k ? owners[1] : owners[0]
        if (seen.has(o)) continue
        if (forward(o, a, b)) flip(tris[o]) // neighbour must run the shared edge the other way
        seen.add(o); group.push(o)
      }
    }
    // Whole group the right way out: its highest triangle faces up.
    const top = group.reduce((a, b) => (tris[b].c[1] > tris[a].c[1] ? b : a))
    if (tris[top].n[1] < 0) for (const k of group) flip(tris[k])
  }
  // Smooth normals per corner: area-weighted faces at the same position within the crease angle.
  const byKey = new Map()
  for (const k of chosen) { const t = tris[k]; t.keys.forEach((key) => { if (!byKey.has(key)) byKey.set(key, []); byKey.get(key).push(k) }) }
  const area = (t) => { const p = t.keys.map((s) => s.split(',').map(Number)); const e1 = p[1].map((x, d) => x - p[0][d]); const e2 = p[2].map((x, d) => x - p[0][d]); return Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) }
  const cosCrease = Math.cos((creaseDeg * Math.PI) / 180)
  const semantics = prim.listSemantics(); const attrs = semantics.map((s) => prim.getAttribute(s))
  const data = attrs.map((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])))
  const ni = semantics.indexOf('NORMAL')
  for (const k of chosen) {
    const t = tris[k]
    t.v = t.v.map((vi, c) => {
      const n = [0, 0, 0]
      for (const o of byKey.get(t.keys[c])) {
        const on = tris[o].n; if (on[0] * t.n[0] + on[1] * t.n[1] + on[2] * t.n[2] < cosCrease) continue
        const w = area(tris[o]); for (let d = 0; d < 3; d++) n[d] += on[d] * w
      }
      // car axes -> world -> node-local (normals go through the transpose of the linear part)
      const w = [-n[2], n[1], n[0]]
      let local = [0, 1, 2].map((col) => M[col * 4] * w[0] + M[col * 4 + 1] * w[1] + M[col * 4 + 2] * w[2])
      const l = Math.hypot(...local) || 1; local = local.map((x) => x / l)
      data.forEach((list, s) => list.push(s === ni ? local : [...list[vi]]))
      return data[0].length - 1
    })
  }
  semantics.forEach((sem, s) => prim.setAttribute(sem, doc.createAccessor().setType(attrs[s].getType()).setArray(new Float32Array(data[s].flat())).setBuffer(root.listBuffers()[0])))
  setTriangles(prim, tris)
  return chosen.length
}
let repaired = 0
for (const node of root.listNodes()) {
  const prim = node.getMesh()?.listPrimitives()[0]
  if (prim && matName(prim) === 'Tango_Red') repaired += repairNormals(node, prim, (p) => p.max[0] < -1.3 && p.min[1] > 1.2)
}
console.log('spoiler triangles re-normalled:', repaired)

// ---- 2. inward-facing triangles: flip to match the authored normals
let flipped = 0
const NOFLIP = !!process.env.NOFLIP
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue
  for (const prim of mesh.listPrimitives()) {
    if (NOFLIP || !prim.getAttribute("NORMAL")) continue
    const tris = triangles(node, prim)
    let changed = false
    for (const t of tris) if (t.n[0] * t.vn[0] + t.n[1] * t.vn[1] + t.n[2] * t.vn[2] < 0) { t.v = [t.v[0], t.v[2], t.v[1]]; flipped++; changed = true }
    if (changed) setTriangles(prim, tris)
  }
}
console.log('triangles flipped:', flipped)

// ---- reference geometry, in car axes
const allTris = new Map()
for (const node of root.listNodes()) { const mesh = node.getMesh(); if (mesh) allTris.set(node, triangles(node, mesh.listPrimitives()[0])) }
const boxOf = (filter) => {
  const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }
  for (const [node, tris] of allTris) if (filter(node)) for (const t of tris) for (let d = 0; d < 3; d++) { b.min[d] = Math.min(b.min[d], t.c[d]); b.max[d] = Math.max(b.max[d], t.c[d]) }
  return b
}
const mat = (node) => matName(node.getMesh().listPrimitives()[0])
const tyres = [...allTris.keys()].filter((n) => mat(n) === 'Tires').map((n) => boxOf((m) => m === n))
const axle = (front) => { const xs = tyres.map((b) => (b.min[0] + b.max[0]) / 2).filter((x) => (front ? x > 0 : x < 0)); return xs.reduce((a, b) => a + b, 0) / xs.length }
const fx = axle(true), rx = axle(false)
const R = (tyres[0].max[1] - tyres[0].min[1]) / 2 + 0.02
const paintNodes = [...allTris.keys()].filter((n) => mat(n) === 'Tango_Red')
const doorNodes = paintNodes.filter((n) => { const b = boxOf((m) => m === n); const s = b.max.map((v, d) => v - b.min[d]); return s[2] < 0.3 && s[0] > 0.6 && s[0] < 1.4 && s[1] > 0.4 })
const doorBox = (n) => boxOf((m) => m === n)
const frontDoor = boxOf((n) => doorNodes.includes(n) && doorBox(n).max[0] > 0.5)
const rearDoor = boxOf((n) => doorNodes.includes(n) && doorBox(n).max[0] <= 0.5)
const beltY = Math.max(frontDoor.max[1], rearDoor.max[1])
const tailLens = boxOf((n) => /fara_zad__trans/.test(mat(n)))
const headLamp = boxOf((n) => /vehiclelights128__FR/.test(mat(n)))
console.log('refs', { fx: fx.toFixed(3), rx: rx.toFixed(3), R: R.toFixed(3), frontDoor: frontDoor.min[0].toFixed(2) + '..' + frontDoor.max[0].toFixed(2), rearDoor: rearDoor.min[0].toFixed(2) + '..' + rearDoor.max[0].toFixed(2), beltY: beltY.toFixed(3), tailLensBottom: tailLens.min[1].toFixed(3), headLamp: headLamp.min[1].toFixed(2) + '..' + headLamp.max[1].toFixed(2) })

// ---- badges: small separate pieces at the centre of grille and tailgate (found by inspection)
const BADGES = [
  ['Object_8', [2.159, 0.631, 0.003]], // rings, grille
  ['Object_120', [2.137, 0.633, 0.003]], // second ring layer, grille
  ['Object_10', [-2.05, 0.95, -0.004]], // rings, tailgate
  ['Object_8', [-2.029, 0.736, -0.433]], // RS3 lettering, tailgate
  ['Object_11', [-2.035, 0.736, -0.387]],
  ['Object_11', [2.148, 0.609, 0.355]], // RS3 badge, grille
  ['Object_11', [2.14, 0.609, 0.388]],
  ['Object_12', [2.132, 0.609, 0.415]],
  ['Object_121', [2.128, 0.609, 0.428]],
  ['Object_103', [2.119, 0.609, 0.428]],
  // Ring layers and mounts in the grille centre
  ['Object_77', [2.143, 0.631, 0.092]],
  ['Object_78', [2.143, 0.631, -0.087]],
  ['Object_82', [2.145, 0.631, 0.03]],
  ['Object_102', [2.145, 0.631, -0.025]],
  ['Object_75', [2.151, 0.631, -0.052]],
  ['Object_101', [2.152, 0.631, 0.003]],
  ['Object_102', [2.151, 0.631, 0.058]],
  ['Object_76', [2.152, 0.587, -0.058]],
  ['Object_76', [2.152, 0.587, 0.064]],
  // Rest of the tailgate RS3 badge
  ['Object_12', [-2.022, 0.736, -0.471]],
  ['Object_101', [-2.018, 0.738, -0.483]],
  ['Object_121', [-2.019, 0.738, -0.482]],
]
let badgeTris = 0
for (const [name, mid] of BADGES) {
  const node = root.listNodes().find((n) => n.getName() === name); if (!node) continue
  const prim = node.getMesh().listPrimitives()[0]
  const tris = triangles(node, prim); const { ids, info } = pieces(tris)
  // Several pieces can sit near the same point; the badge is the biggest of them.
  const target = [...info.entries()].filter(([, p]) => p.mid.every((v, d) => Math.abs(v - mid[d]) < 0.015)).sort((a, b) => b[1].tris - a[1].tris)[0]
  if (!target) { console.log('badge not found', name, mid); continue }
  const keep = tris.filter((_, k) => ids[k] !== target[0])
  console.log('badge', name, 'piece of', target[1].tris, 'triangles')
  badgeTris += tris.length - keep.length
  setTriangles(prim, keep)
}
console.log('badge triangles removed:', badgeTris)

// ---- 3. cut paint and end trims into named panel parts, along the body's own lines
// Most panel gaps are modelled as open seams in the shell: the hood and the tailgate are separate pieces,
// and the door openings, sills and lamp cut-outs are seam edges. Those decide the borders directly.
// The two bumper seams have no gap in the mesh; they follow the lines measured off the model
// (the top edge of each bumper cover, running level from under the lamps to the wheel arch).
const DEBUG = !!process.env.DEBUG
const side = (z) => (z < 0 ? 'l' : 'r')

/**
 * An outline as a smoothed polyline over height: per 2 cm band, the extreme value of `value(x, y, z)`
 * over the given triangles' corners. at(y) interpolates between bands (and holds the end values beyond).
 */
function outline(trisList, value, pick) {
  const BAND = 0.02
  const bands = new Map()
  for (const t of trisList) for (const k of t.keys) {
    const p = k.split(',').map((v) => v / 1e4)
    const b = Math.round(p[1] / BAND), v = value(p), cur = bands.get(b)
    if (cur === undefined || (pick === 'min' ? v < cur : v > cur)) bands.set(b, v)
  }
  const keys = [...bands.keys()].sort((a, b) => a - b)
  const raw = keys.map((b) => bands.get(b))
  // Light smoothing: mean of each band and its neighbours, so the line follows the edge, not the tessellation.
  const pts = keys.map((b, i) => [b * BAND, (raw[Math.max(0, i - 1)] + raw[i] + raw[Math.min(raw.length - 1, i + 1)]) / 3])
  const at = (y) => {
    if (y <= pts[0][0]) return pts[0][1]
    if (y >= pts[pts.length - 1][0]) return pts[pts.length - 1][1]
    let i = 1; while (pts[i][0] < y) i++
    const [y0, v0] = pts[i - 1], [y1, v1] = pts[i]
    return v0 + ((v1 - v0) * (y - y0)) / (y1 - y0)
  }
  return { at, pts }
}
const doorsOf = (front, s) => doorNodes.filter((n) => { const b = doorBox(n); return (b.max[0] > 0.5) === front && side((b.min[2] + b.max[2]) / 2) === s })
const trisOf = (nodes) => nodes.flatMap((n) => allTris.get(n))
/** Door outlines: the front door's leading edge and the rear door's trailing edge, per side. */
const EDGE = Object.fromEntries(['l', 'r'].map((s) => [s, {
  front: outline(trisOf(doorsOf(true, s)), (p) => p[0], 'max'),
  rear: outline(trisOf(doorsOf(false, s)), (p) => p[0], 'min'),
}]))
const B_PILLAR_X = (frontDoor.min[0] + rearDoor.max[0]) / 2

// The tailgate skin is its own pieces in the shell (open seams all round). Its outline on the rear face,
// half-width per height, decides where the quarter panels end beside it.
const isTailgatePiece = (p, n) => p.max[0] < -1.3 && p.min[1] > 0.6 && n > 100 && Math.abs(p.max[2] - p.min[2]) > 0.9
const tailgateTris = []
for (const node of [...allTris.keys()]) {
  const prim = node.getMesh()?.listPrimitives()[0]
  if (!prim || matName(prim) !== 'Tango_Red' || doorNodes.includes(node)) continue
  const tris = allTris.get(node); const { ids, info } = pieces(tris)
  const size = new Map(); ids.forEach((id) => size.set(id, (size.get(id) ?? 0) + 1))
  tris.forEach((t, k) => { if (isTailgatePiece(info.get(ids[k]), size.get(ids[k])) && t.c[0] < -1.7) tailgateTris.push(t) })
}
const TAIL = {
  l: outline(tailgateTris.filter((t) => t.c[2] < 0), (p) => -p[2], 'max'),
  r: outline(tailgateTris.filter((t) => t.c[2] > 0), (p) => p[2], 'max'),
}
const tailgateBottom = Math.min(...tailgateTris.map((t) => t.c[1]))

// Lines read off the model (car axes, metres): see the seam plots in the build notes.
const LINES = {
  /** Front bumper cover: its top edge runs level under the headlamp, back to the front arch. */
  frontBumperTop: 0.625,
  /** ...and up the headlamp's lower edge: x of that edge at height y. */
  headlampEdge: (y) => 1.62 + (0.84 - y) * 0.77,
  /** The front arch's leading edge at the bumper seam. */
  frontArchX: 1.52,
  /** Rear bumper cover: top edge level with the bottom of the rear arch's trailing side. */
  rearBumperTop: 0.63,
  rearArchX: -1.64,
  /** Sill strip under the door openings, between the arches. */
  sillTop: 0.335,
  rearArchFrontX: -0.98,
  frontArchRearX: 0.9,
  /** Top of the rear panel, the strip between the tailgate's bottom edge and the bumper. */
  rearPanelTop: tailgateBottom + 0.02,
  /** The quarter panel ends at the roof rail, level with the top of the quarter window. */
  roofRail: 1.3,
}
console.log('tailgate bottom', tailgateBottom.toFixed(3), 'half-width at bottom', TAIL.l.at(LINES.rearPanelTop).toFixed(3), TAIL.r.at(LINES.rearPanelTop).toFixed(3))

const pieceIds = new Map()
function classifyPaint(t, piece, pieceTris) {
  if (process.env.PIECES) { if (!pieceIds.has(piece)) pieceIds.set(piece, pieceIds.size); return 'P' + pieceIds.get(piece) }
  const [x, y, z] = t.c; const s = side(z); const az = Math.abs(z)
  const pmin = piece.min, pmax = piece.max
  // Whole pieces: the seams around them are open edges in the mesh.
  if (pmin[0] > 0.8 && pmin[1] > 0.6 && pmax[0] - pmin[0] > 0.8) return 'hood'
  if (isTailgatePiece(piece, pieceTris)) return 'tailgate' // tailgate skin and roof spoiler
  // Door handles are separate small pieces on the door skins.
  if (pmax[0] - pmin[0] < 0.3 && pmax[1] - pmin[1] < 0.1 && pmin[1] > 0.8 && pmax[1] < 1.05 && Math.min(Math.abs(pmin[2]), Math.abs(pmax[2])) > 0.7) return x > B_PILLAR_X ? `door-front-${s}` : `door-rear-${s}`
  // Bumper covers.
  if (x > LINES.frontArchX && y < LINES.frontBumperTop) return 'bumper-front'
  if (y < 0.84 && x > LINES.headlampEdge(y)) return 'bumper-front'
  if (x < LINES.rearArchX && y < LINES.rearBumperTop) return 'bumper-rear'
  // The sill strip between the arches, under both door openings.
  if (y < LINES.sillTop && x > LINES.rearArchFrontX && x < LINES.frontArchRearX) return `sill-${s}`
  // Behind the rear door's trailing edge: the quarter panel, from the arch up the C-pillar to the roof rail
  // and round the tail lamp to the tailgate's edge.
  if (x < EDGE[s].rear.at(y)) {
    if (y > LINES.roofRail) return 'roof'
    if (x < -1.7 && y < LINES.rearPanelTop && az < TAIL[s].at(LINES.rearPanelTop)) return 'rear-panel'
    // Shell lying under the tailgate's outline (behind its skin) belongs to the tailgate.
    if (x < -1.7 && y < 1.25 && az < TAIL[s].at(y)) return 'tailgate'
    return `quarter-${s}`
  }
  // Ahead of the front door's leading edge: the fender below the belt, the A-pillar above it.
  if (x > EDGE[s].front.at(y)) return y > beltY + 0.02 ? 'roof' : `fender-${s}`
  if (y > beltY - 0.01) return 'roof' // roof, pillars, window frames
  if (y < LINES.sillTop) return `sill-${s}`
  // Inside a door's outline: shell under the door skin, door shut faces and the B-pillar between the doors.
  return x > B_PILLAR_X ? `door-front-${s}` : `door-rear-${s}`
}
function classifyTrim(t) {
  const [x, y, z] = t.c
  if (x > fx + R) {
    const grille = t.n[0] > 0.4 && Math.abs(z) < 0.5 && y > 0.3 && y < headLamp.max[1]
    return grille ? 'grille' : 'bumper-front'
  }
  // Only the bumper's trims: the rear window surround and the wiper are not panels.
  if (x < rx - R && y < LINES.rearBumperTop + 0.05) return 'bumper-rear'
  return null
}

// Exact cuts along the lines above, so borders that cross the shell's coarse triangles stay clean.
function cutPrimitive(node, prim, planes) {
  const M = node.getWorldMatrix()
  const semantics = prim.listSemantics()
  const attrs = semantics.map((sem) => prim.getAttribute(sem))
  const data = attrs.map((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])))
  const car = data[semantics.indexOf('POSITION')].map((p) => toCar(worldPoint(M, p)))
  const idx = prim.getIndices()
  let tris = []
  for (let t = 0; t < idx.getCount(); t += 3) tris.push([idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)])
  const addVertex = (i, j, t) => {
    data.forEach((list, k) => {
      const a = list[i], b = list[j]
      let v = a.map((q, d) => q + (b[d] - q) * t)
      if (semantics[k] === 'NORMAL') { const l = Math.hypot(...v) || 1; v = v.map((q) => q / l) }
      list.push(v)
    })
    car.push(car[i].map((q, d) => q + (car[j][d] - q) * t))
    return car.length - 1
  }
  for (const plane of planes) {
    const dist = (i) => { const v = plane.n[0] * car[i][0] + plane.n[1] * car[i][1] + plane.n[2] * car[i][2] - plane.d; return v === 0 ? 1e-9 : v }
    const inside = (tri) => (plane.any ? tri.some((i) => plane.keep(car[i])) : tri.every((i) => plane.keep(car[i])))
    const edges = new Map()
    const cutEdge = (i, j) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`
      if (!edges.has(key)) { const di = dist(i), dj = dist(j); edges.set(key, addVertex(i, j, di / (di - dj))) }
      return edges.get(key)
    }
    const out = []
    for (const tri of tris) {
      const d = tri.map(dist)
      if (((d[0] > 0) === (d[1] > 0) && (d[1] > 0) === (d[2] > 0)) || !inside(tri)) { out.push(tri); continue }
      const k = (d[0] > 0) !== (d[1] > 0) && (d[0] > 0) !== (d[2] > 0) ? 0 : (d[1] > 0) !== (d[0] > 0) && (d[1] > 0) !== (d[2] > 0) ? 1 : 2
      const a = tri[k], b = tri[(k + 1) % 3], c = tri[(k + 2) % 3]
      const m1 = cutEdge(a, b), m2 = cutEdge(a, c)
      out.push([a, m1, m2], [m1, b, c], [m1, c, m2])
    }
    tris = out
  }
  semantics.forEach((sem, k) => prim.setAttribute(sem, doc.createAccessor().setType(attrs[k].getType()).setArray(new Float32Array(data[k].flat())).setBuffer(root.listBuffers()[0])))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(tris.flat())).setBuffer(root.listBuffers()[0]))
}
/** Planes along a polyline: in the x-y side view for door edges, in the z-y rear view for the tailgate. */
function polylineCuts(pts, view, keepExtra) {
  const planes = []
  for (let i = 1; i < pts.length; i++) {
    const [y1, a1] = pts[i - 1], [y2, a2] = pts[i]
    // Line through (a1, y1) and (a2, y2); a is x (side view) or z (rear view).
    let na = y2 - y1, ny = -(a2 - a1)
    const l = Math.hypot(na, ny) || 1; na /= l; ny /= l
    const n = view === 'side' ? [na, ny, 0] : [0, ny, na]
    const d = na * a1 + ny * y1
    const lo = Math.min(y1, y2) - 0.03, hi = Math.max(y1, y2) + 0.03, mid = (a1 + a2) / 2
    const axis = view === 'side' ? 0 : 2
    planes.push({ n, d, keep: (p) => p[1] > lo && p[1] < hi && Math.abs(p[axis] - mid) < 0.12 && keepExtra(p), any: true })
  }
  return planes
}
const CUTS = [
  { n: [0, 1, 0], d: LINES.frontBumperTop, keep: (p) => p[0] > LINES.frontArchX - 0.05 },
  { n: [0, 1, 0], d: LINES.rearBumperTop, keep: (p) => p[0] < LINES.rearArchX + 0.05 },
  { n: [0, 1, 0], d: LINES.sillTop, keep: (p) => p[0] > LINES.rearArchFrontX - 0.05 && p[0] < LINES.frontArchRearX + 0.05 && Math.abs(p[2]) > 0.6 },
  { n: [1, 0, 0], d: LINES.rearArchFrontX, keep: (p) => p[1] < LINES.sillTop + 0.04 && Math.abs(p[2]) > 0.6 },
  { n: [1, 0, 0], d: LINES.frontArchRearX, keep: (p) => p[1] < LINES.sillTop + 0.04 && Math.abs(p[2]) > 0.6 },
  { n: [0, 1, 0], d: LINES.roofRail, keep: (p) => p[0] < -0.9 && Math.abs(p[2]) > 0.45, any: true },
  { n: [0, 1, 0], d: LINES.rearPanelTop, keep: (p) => p[0] < -1.7 && Math.abs(p[2]) < 0.75, any: true },
  ...['l', 'r'].flatMap((s) => {
    const onSide = (p) => side(p[2]) === s && Math.abs(p[2]) > 0.55
    const sign = s === 'l' ? -1 : 1
    const rearPts = TAIL[s].pts.filter(([y]) => y < 1.25).map(([y, w]) => [y, sign * w])
    const bottomW = TAIL[s].at(LINES.rearPanelTop)
    return [
      ...polylineCuts(EDGE[s].rear.pts.filter(([y]) => y < beltY + 0.02), 'side', onSide),
      ...polylineCuts(EDGE[s].front.pts.filter(([y]) => y < beltY + 0.02), 'side', onSide),
      ...polylineCuts(rearPts, 'rear', (p) => p[0] < -1.65 && side(p[2]) === s),
      { n: [0, 0, 1], d: sign * bottomW, keep: (p) => p[0] < -1.7 && p[1] < LINES.rearPanelTop + 0.03 && side(p[2]) === s, any: true },
    ]
  }),
]
for (const node of [...allTris.keys()]) {
  const prim = node.getMesh()?.listPrimitives()[0]
  if (prim && matName(prim) === 'Tango_Red' && !doorNodes.includes(node)) cutPrimitive(node, prim, CUTS)
}

const counts = {}
for (const node of [...allTris.keys()]) {
  const mesh = node.getMesh(); if (!mesh) continue
  const prim = mesh.listPrimitives()[0]; const m = matName(prim)
  const paint = m === 'Tango_Red'
  const trim = /^(plastic__spec|Black1|Black2|rs322_mesh_shader__spec)$/.test(m)
  if (!paint && !trim) continue
  const tris = triangles(node, prim)
  const labels = new Map()
  if (doorNodes.includes(node)) {
    const b = doorBox(node); labels.set(`door-${b.max[0] > 0.5 ? 'front' : 'rear'}-${side((b.min[2] + b.max[2]) / 2)}`, tris)
  } else {
    const { ids, info } = paint ? pieces(tris) : { ids: [], info: new Map() }
    const pieceSize = new Map(); ids.forEach((id) => pieceSize.set(id, (pieceSize.get(id) ?? 0) + 1))
    tris.forEach((t, k) => {
      const label = paint ? classifyPaint(t, info.get(ids[k]), pieceSize.get(ids[k])) : classifyTrim(t)
      if (!label) return
      if (!labels.has(label)) labels.set(label, []); labels.get(label).push(t)
    })
  }
  const taken = new Set([...labels.values()].flat())
  const rest = tris.filter((t) => !taken.has(t))
  const parent = node.getParentNode()
  for (const [label, list] of labels) {
    const part = prim.clone()
    setTriangles(part, list)
    const partMesh = doc.createMesh(`panel-${label}`).addPrimitive(part)
    const partNode = doc.createNode(`panel-${label}`).setMesh(partMesh).setMatrix(node.getMatrix())
    if (parent) parent.addChild(partNode); else scene.addChild(partNode)
    counts[label] = (counts[label] ?? 0) + list.length
  }
  if (rest.length) setTriangles(prim, rest)
  else { mesh.dispose(); node.dispose() }
}
console.log('panel triangles:', counts)

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], tailgate: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], grille: [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-front-l': [0.2, 0.8, 0.3], 'door-front-r': [0.2, 0.8, 0.3], 'door-rear-l': [1, 0.4, 0.8], 'door-rear-r': [1, 0.4, 0.8], 'quarter-l': [0.55, 0.3, 0.1], 'quarter-r': [0.55, 0.3, 0.1], 'sill-l': [0.1, 0.5, 0.5], 'sill-r': [0.1, 0.5, 0.5], 'rear-panel': [0.9, 0.1, 0.1], frame: [0, 0, 0.9] }
  const mats = {}
  for (const node of root.listNodes()) {
    const name = node.getMesh()?.getName() ?? ''; if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    const rnd = (q) => { const x = Math.sin(q * 99.13) * 43758.5; return x - Math.floor(x) }; const pi = l.startsWith('P') ? +l.slice(1) : -1
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? (pi >= 0 ? [0.15 + 0.85 * rnd(pi + 1), 0.15 + 0.85 * rnd(pi + 7), 0.15 + 0.85 * rnd(pi + 13)] : [0.5, 0.5, 0.5])), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
}

// ---- 4. simplify hidden-detail parts only
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const m = matName(prim)
  // Paint, glass and lamps stay untouched; trims are simplified gently, hidden details more.
  const ratio = { Tires: 0.3, leather_dark__spec: 0.35, brake_00__spec: 0.5, 'Matte__FF114182__sec_spec': 0.35, plastic__spec: 0.5, Black1: 0.5, Black2: 0.5, rs322_mesh_shader__spec: 0.5 }[m]
  const error = /^(plastic__spec|Black1|Black2|rs322_mesh_shader__spec)$/.test(m) ? 0.0008 : 0.002
  if (ratio) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error, lockBorder: true })
}
await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
if (!DEBUG) {
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  doc.createExtension(EXTMeshoptCompression).setRequired(true)
}
await io.write(output, doc)
