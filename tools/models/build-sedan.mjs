// Builds the sedan model (before slim.mjs) from "BMW M3 Sedan 2013" by David_Holiday (CC BY 4.0):
//  1. drops the badges (roundels on hood, boot, wheel centres and steering wheel, with their chrome rings;
//     M3 / M badges) and the plate; names the kidney grille
//  2. lamps and glass get the shared looks: headlamp inners → head, front side markers → blinker,
//     red lamp glass → tail, clear lamp covers → lens, windows → window
//  3. the tyres (spread over several meshes, all four wheels in each) are gathered per wheel: "tyre-fl", ...
//  4. paint named after its panels ("panel-hood", ...). The file keeps the modeller's groups: every panel
//     is one or more separate pieces bounded by its gaps, so pieces are labelled whole by their boxes;
//     the body sides (C-pillar, rear quarter, roof rail, A-pillar in one) are cut along the door outlines,
//     the belt line and the C-pillar; the dark glass roof panel becomes a body-colour roof panel.
// usage: node build-m3.mjs <in.glb> <out.glb>
// Car axes: X forward, Y up from the ground, Z to the right; metres (the file is in arbitrary units, nose at +x).
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, prune, simplifyPrimitive, weld } from '@gltf-transform/functions'
import { MeshoptSimplifier } from 'meshoptimizer'

await MeshoptSimplifier.ready
const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
const doc = await io.read(input)
const root = doc.getRoot()
const buffer = root.listBuffers()[0]
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const primOf = (n) => n.getMesh().listPrimitives()[0]
const matOf = (n) => primOf(n)?.getMaterial()?.getName() ?? ''
const triCount = () => meshNodes().reduce((s, n) => s + n.getMesh().listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0)
console.log('triangles in:', triCount())

const S = 4.58 / 115.71 // real length / file length
const toCar = (w) => [(w[0] + 80.28) * S, (w[1] - 74.6) * S, (w[2] - 36.6) * S]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
// Every mesh node hangs, untransformed, from one group: new parts go there too.
const group = meshNodes()[0].getParentNode()

for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  if (!prim.getMaterial()?.getBaseColorTexture()) for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
}
await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices()
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]), e2 = P[2].map((x, d) => x - P[0][d])
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l)
    list.push({ v, c, n, keys, P })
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
    p.tris++; for (const q of t.P) for (let d = 0; d < 3; d++) { p.min[d] = Math.min(p.min[d], q[d]); p.max[d] = Math.max(p.max[d], q[d]) }
  })
  for (const p of info.values()) { p.size = p.max.map((v, d) => v - p.min[d]); p.mid = p.min.map((v, d) => (v + p.max[d]) / 2) }
  return { ids, info }
}
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}
/** Moves labelled triangles of a node into named sibling parts (one per label); null stays. */
function splitNode(node, labelOf, { material, prefix = 'panel-' } = {}) {
  const prim = primOf(node)
  const tris = triangles(node, prim)
  const { ids, info } = pieces(tris)
  const groups = new Map()
  tris.forEach((t, k) => { const l = labelOf(t, info.get(ids[k])) ?? null; if (!groups.has(l)) groups.set(l, []); groups.get(l).push(t) })
  for (const [l, list] of groups) {
    if (l === null || l === 'DROP') continue
    const part = prim.clone(); setTriangles(part, list)
    if (material?.(l)) part.setMaterial(material(l))
    const name = `${prefix}${l}`
    group.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)).setMatrix(node.getMatrix()))
  }
  const rest = groups.get(null) ?? []
  if (rest.length) setTriangles(prim, rest); else { node.getMesh().dispose(); node.dispose() }
  return groups
}
const side = (z) => (z < 0 ? 'l' : 'r')

// ---- 1. badges and plate
let dropped = 0
for (const node of meshNodes()) if (/^(logo|material|wire_135110008|plate)$/.test(matOf(node))) { dropped += primOf(node).getIndices().getCount() / 3; node.getMesh().dispose(); node.dispose() }
console.log('badge and plate triangles removed:', dropped)

// Roundel rings (chrome bases under the hood and boot roundels).
for (const node of meshNodes()) {
  if (matOf(node) !== 'chrome_ok') continue
  splitNode(node, (t, p) => (Math.abs(p.mid[2]) < 0.05 && p.size[2] < 0.09 && p.size[1] < 0.1 && (p.min[0] > 2.1 || p.max[0] < -2.1) ? 'DROP' : null))
}
// The kidney grille: slats, chrome surrounds and backing at the very front.
for (const node of meshNodes()) {
  if (!/^(alum|chrome_ok|black|gris)$/.test(matOf(node))) continue
  splitNode(node, (t, p) => (p.min[0] > 2.1 && p.min[1] > 0.48 && p.max[1] < 0.69 && Math.abs(p.mid[2]) < 0.45 ? 'grille' : null))
}

// ---- 2. lamps and glass
const look = Object.fromEntries(['head', 'blinker', 'tail', 'lens', 'window'].map((k) => [k, doc.createMaterial(`look-${k}`).setBaseColorFactor([1, 1, 1, 1]).setDoubleSided(true)]))
const lookOf = (l) => look[l]
for (const node of meshNodes()) {
  const m = matOf(node)
  if (m === 'wire_087225143') splitNode(node, () => 'head', { material: lookOf, prefix: 'lamp-' })
  else if (m === 'r_glass') splitNode(node, () => 'tail', { material: lookOf, prefix: 'lamp-' })
  else if (m === 'wire_060110190') splitNode(node, (t, p) => (process.env.REARBLUE ? null : p.size[1] < 0.11 && p.min[1] > 0.76 && p.max[1] < 0.88 ? 'blinker' : 'tail'), { material: lookOf, prefix: 'lamp-' })
  else if (m === 'glass_toit') splitNode(node, () => 'roof', { material: () => root.listMaterials().find((x) => x.getName() === 'body') }) // the dark roof panel: body colour, selectable
  else if (m === 'glass') splitNode(node, (t, p) => {
    // Front side markers at the headlamp corners: blinkers. Lamp covers at either end: clear lenses.
    if (p.min[0] > 1.85 && p.max[0] < 1.96 && Math.abs(p.mid[2]) > 0.7 && p.size[1] < 0.1) return 'blinker'
    if (t.c[0] > 1.6 || t.c[0] < -1.8) return 'lens'
    return 'window'
  }, { material: lookOf, prefix: 'glass-' })
}

// Lamp inners are very dense and get flat looks: simplify them (slim.mjs leaves look-* parts alone).
await doc.transform(weld())
for (const node of meshNodes()) if (node.getName().startsWith('lamp-') || node.getName().startsWith('glass-')) simplifyPrimitive(primOf(node), { simplifier: MeshoptSimplifier, ratio: 0.2, error: 0.002 })

// ---- 3. tyres: gather the tyre triangles of every mesh, per wheel (the steering wheel shares the material)
{
  const byWheel = { fl: [], fr: [], rl: [], rr: [] }
  let normals = true
  for (const node of meshNodes()) {
    if (matOf(node) !== 'tire') continue
    const prim = primOf(node), pos = prim.getAttribute('POSITION'), nor = prim.getAttribute('NORMAL')
    if (!nor) normals = false
    const keep = []
    for (const t of triangles(node, prim)) {
      if (t.c[1] > 0.75) { keep.push(t); continue } // steering wheel rim
      const k = (t.c[0] > 0 ? 'f' : 'r') + (t.c[2] < 0 ? 'l' : 'r')
      byWheel[k].push(t.v.map((i) => [pos.getElement(i, []), nor ? nor.getElement(i, []) : null]))
    }
    if (keep.length) setTriangles(prim, keep); else { node.getMesh().dispose(); node.dispose() }
  }
  const material = root.listMaterials().find((m) => m.getName() === 'tire')
  for (const [k, list] of Object.entries(byWheel)) {
    const pos = new Float32Array(list.length * 9), nor = new Float32Array(list.length * 9)
    list.forEach((tri, i) => tri.forEach(([p, n], c) => { pos.set(p, i * 9 + c * 3); if (n) nor.set(n, i * 9 + c * 3) }))
    const prim = doc.createPrimitive().setMaterial(material)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({ length: list.length * 3 }, (_, i) => i)).setBuffer(buffer))
    if (normals) prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer))
    group.addChild(doc.createNode(`tyre-${k}`).setMesh(doc.createMesh(`tyre-${k}`).addPrimitive(prim)))
  }
  await doc.transform(weld())
  // The app draws tyres plain black: the tread can lose detail.
  // (Sloppy: the exported tyres are full of seams that block regular simplification.)
  for (const node of meshNodes()) {
    if (!node.getName().startsWith('tyre-')) continue
    const prim = primOf(node), idx = prim.getIndices().getArray()
    const target = Math.floor((idx.length * 0.06) / 3) * 3
    const [out] = MeshoptSimplifier.simplifySloppy(Uint32Array.from(idx), Float32Array.from(prim.getAttribute('POSITION').getArray()), 3, null, target, 0.02)
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(out).setBuffer(buffer))
  }
  console.log('tyres:', Object.entries(byWheel).map(([k, l]) => `${k} ${l.length}`).join(', '))
}

// ---- 4. paint
const byName = (name) => meshNodes().find((n) => n.getName() === name)
/** Door outline per 2 cm of height, lightly smoothed: points [x, y] from bottom to top, and x at any y. */
function outline(tris, pick) {
  const bands = new Map()
  for (const t of tris) for (const q of t.P) { const b = Math.round(q[1] / 0.02), cur = bands.get(b); if (cur === undefined || (pick === 'min' ? q[0] < cur : q[0] > cur)) bands.set(b, q[0]) }
  const keys = [...bands.keys()].sort((a, b) => a - b), raw = keys.map((k) => bands.get(k))
  const pts = keys.map((k, i) => [(raw[Math.max(0, i - 1)] + raw[i] + raw[Math.min(raw.length - 1, i + 1)]) / 3, k * 0.02])
  const at = (y) => {
    if (y <= pts[0][1]) return pts[0][0]
    if (y >= pts[pts.length - 1][1]) return pts[pts.length - 1][0]
    let i = 1; while (pts[i][1] < y) i++
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]
    return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)
  }
  return { at, pts }
}
// Door outlines from the door skins (the doors are their own pieces): rear doors' trailing edge, front doors' leading edge.
const doorTris = triangles(byName('Object_34'), primOf(byName('Object_34')))
const EDGE = Object.fromEntries(['l', 'r'].map((s) => [s, {
  rear: outline(doorTris.filter((t) => side(t.c[2]) === s && t.c[0] < -0.18), 'min'),
  front: outline(doorTris.filter((t) => side(t.c[2]) === s && t.c[0] > -0.18), 'max'),
}]))
const LINES = {
  bPillar: -0.18, // between the front and rear door skins
  /** The belt line under the side windows: from the rear window's kink corner to the mirror. */
  belt: (x) => 0.96 - (x + 1.22) * 0.038,
  /** Above the belt the quarter takes the C-pillar, behind the rear window's kink corner. */
  cPillar: -1.22,
}
/** Body side (one piece per side): rear quarter behind the rear door and up the C-pillar to the roof edge,
 * fender ahead of the front door, roof rail and A/B-pillars above the belt. */
function bodySide(t) {
  const [x, y, z] = t.c, s = side(z)
  if (y > LINES.belt(x)) return x < LINES.cPillar ? `quarter-${s}` : 'roof'
  if (x < EDGE[s].rear.at(y)) return `quarter-${s}`
  if (x > EDGE[s].front.at(y)) return `fender-${s}`
  return x > LINES.bPillar ? `door-front-${s}` : `door-rear-${s}` // door jambs, behind the door skins
}
// Exact cuts along those lines, so the borders are clean instead of following the dense mesh's triangles.
function cutPrimitive(node, prim, planes) {
  const M = node.getWorldMatrix()
  const semantics = prim.listSemantics(), attrs = semantics.map((sem) => prim.getAttribute(sem))
  const data = attrs.map((a) => Array.from({ length: a.getCount() }, (_, i) => a.getElement(i, [])))
  const car = data[semantics.indexOf('POSITION')].map((p) => toCar(worldPoint(M, p)))
  const idx = prim.getIndices()
  let tris = []
  for (let t = 0; t < idx.getCount(); t += 3) tris.push([idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)])
  const addVertex = (i, j, f) => {
    data.forEach((list, k) => {
      const a = list[i], b = list[j]
      let v = a.map((q, d) => q + (b[d] - q) * f)
      if (semantics[k] === 'NORMAL') { const l = Math.hypot(...v) || 1; v = v.map((q) => q / l) }
      list.push(v)
    })
    car.push(car[i].map((q, d) => q + (car[j][d] - q) * f))
    return car.length - 1
  }
  for (const plane of planes) {
    const dist = (i) => { const v = plane.n[0] * car[i][0] + plane.n[1] * car[i][1] + plane.n[2] * car[i][2] - plane.d; return v === 0 ? 1e-9 : v }
    const edges = new Map()
    const cutEdge = (i, j) => { const key = i < j ? `${i},${j}` : `${j},${i}`; if (!edges.has(key)) { const di = dist(i), dj = dist(j); edges.set(key, addVertex(i, j, di / (di - dj))) } return edges.get(key) }
    const out = []
    for (const tri of tris) {
      const d = tri.map(dist)
      if (((d[0] > 0) === (d[1] > 0) && (d[1] > 0) === (d[2] > 0)) || !tri.some((i) => plane.keep(car[i]))) { out.push(tri); continue }
      const k = (d[0] > 0) !== (d[1] > 0) && (d[0] > 0) !== (d[2] > 0) ? 0 : (d[1] > 0) !== (d[0] > 0) && (d[1] > 0) !== (d[2] > 0) ? 1 : 2
      const a = tri[k], b = tri[(k + 1) % 3], c = tri[(k + 2) % 3]
      const m1 = cutEdge(a, b), m2 = cutEdge(a, c)
      out.push([a, m1, m2], [m1, b, c], [m1, c, m2])
    }
    tris = out
  }
  semantics.forEach((sem, k) => prim.setAttribute(sem, doc.createAccessor().setType(attrs[k].getType()).setArray(new Float32Array(data[k].flat())).setBuffer(buffer)))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(tris.flat())).setBuffer(buffer))
}
/** Planes along a polyline of [x, y] points (side view), each limited to its own segment's neighbourhood. */
function sideCuts(pts, keep) {
  const planes = []
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i]
    let nx = y2 - y1, ny = -(x2 - x1); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
    const lo = [Math.min(x1, x2) - 0.03, Math.min(y1, y2) - 0.03], hi = [Math.max(x1, x2) + 0.03, Math.max(y1, y2) + 0.03]
    planes.push({ n: [nx, ny, 0], d: nx * x1 + ny * y1, keep: (p) => p[0] > lo[0] && p[0] < hi[0] && p[1] > lo[1] && p[1] < hi[1] && keep(p) })
  }
  return planes
}
{
  const bodySideNode = byName('Object_35')
  const beltPts = Array.from({ length: 41 }, (_, i) => { const x = -1.4 + (2.4 * i) / 40; return [x, LINES.belt(x)] })
  const planes = ['l', 'r'].flatMap((s) => {
    const onSide = (p) => side(p[2]) === s && Math.abs(p[2]) > 0.4
    const below = (pts) => pts.filter(([x, y]) => y < LINES.belt(x) + 0.02)
    return [...sideCuts(below(EDGE[s].rear.pts), onSide), ...sideCuts(below(EDGE[s].front.pts), onSide), ...sideCuts(beltPts, onSide)]
  })
  planes.push({ n: [1, 0, 0], d: LINES.cPillar, keep: (p) => p[1] > LINES.belt(p[0]) - 0.02 })
  cutPrimitive(bodySideNode, primOf(bodySideNode), planes)
}
/** Whole pieces by their boxes; null for small bits (they join the nearest labelled piece). */
function pieceLabel(p, t) {
  const s = side(p.mid[2]), az = Math.abs(p.mid[2])
  if (p.tris < 300) return null
  if (p.min[1] > 0.93 && p.max[1] < 1.08 && az > 0.7 && p.size[0] < 0.2) return `mirror-${s}`
  if (p.max[1] < 0.37 && az > 0.8 && p.min[0] > -1 && p.max[0] < 1.2) return `sill-${s}`
  if (p.size[0] > 2 && p.max[1] > 1.2) return bodySide(t)
  if (p.min[1] > 0.25 && p.max[1] < 0.97 && az > 0.7 && p.size[0] < 1.3 && p.min[0] > -1.3 && p.max[0] < 0.95) return p.mid[0] > LINES.bPillar ? `door-front-${s}` : `door-rear-${s}`
  if (p.min[1] > 0.75 && p.max[1] < 0.9 && az > 0.8 && p.size[0] < 0.3 && p.max[0] < 0.2) return p.mid[0] > -0.5 ? `door-front-${s}` : `door-rear-${s}` // handles
  if (p.size[0] < 0.45 && p.size[1] < 0.16 && az > 0.84 && p.max[0] < -1.1 && p.min[0] > -1.6) return `quarter-${s}` // fuel flap
  if (p.min[0] > 0.85 && p.min[1] > 0.66 && p.size[2] < 1.7) return 'hood'
  if (p.max[0] < -1.6 && p.min[1] > 0.6) return 'trunk' // lid and its face down to the bumper
  if (p.max[0] < -1.4 && p.max[1] < 0.8) return 'bumper-rear'
  if (p.min[0] > 1.55 && p.max[1] < 0.75) return 'bumper-front'
  if (p.min[0] > 0.65 && p.max[0] < 2.1 && az > 0.65) return `fender-${s}`
  return null
}
const paintNodes = meshNodes().filter((n) => matOf(n) === 'body')
const all = [] // every paint triangle with its node and label
for (const node of paintNodes) {
  const tris = triangles(node, primOf(node)); const { ids, info } = pieces(tris)
  tris.forEach((t, k) => { t.node = node; t.label = pieceLabel(info.get(ids[k]), t); all.push(t) })
}
// Small bits nobody labelled: the label of the nearest labelled triangle (grid lookup).
{
  const G = 0.05, grid = new Map(), key = (c) => c.map((v) => Math.floor(v / G)).join(',')
  for (const t of all) if (t.label) { const k = key(t.c); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t) }
  for (const t of all) {
    if (t.label) continue
    const [gx, gy, gz] = t.c.map((v) => Math.floor(v / G))
    let best = null, bd = Infinity
    for (let r = 1; r <= 6 && !best; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (const o of grid.get(`${gx + dx},${gy + dy},${gz + dz}`) ?? []) {
      const d = Math.hypot(o.c[0] - t.c[0], o.c[1] - t.c[1], o.c[2] - t.c[2]); if (d < bd) { bd = d; best = o }
    }
    t.fill = best?.label ?? 'roof'
  }
}
const counts = {}
for (const node of paintNodes) {
  const prim = primOf(node), mine = all.filter((t) => t.node === node)
  const groups = new Map()
  for (const t of mine) { const l = t.label ?? t.fill; if (!groups.has(l)) groups.set(l, []); groups.get(l).push(t) }
  for (const [l, list] of groups) {
    const part = prim.clone(); setTriangles(part, list)
    group.addChild(doc.createNode(`panel-${l}`).setMesh(doc.createMesh(`panel-${l}`).addPrimitive(part)))
    counts[l] = (counts[l] ?? 0) + list.length
  }
  node.getMesh().dispose(); node.dispose()
}
console.log('panel triangles:', counts)

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], trunk: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], grille: [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-front-l': [0.2, 0.8, 0.3], 'door-front-r': [0.2, 0.8, 0.3], 'door-rear-l': [1, 0.4, 0.8], 'door-rear-r': [1, 0.4, 0.8], 'quarter-l': [0.55, 0.3, 0.1], 'quarter-r': [0.55, 0.3, 0.1], 'sill-l': [0.1, 0.5, 0.5], 'sill-r': [0.1, 0.5, 0.5], 'mirror-l': [1, 1, 1], 'mirror-r': [1, 1, 1] }
  const mats = {}
  for (const node of meshNodes()) {
    const name = node.getName(); if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5, 0.5, 0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
  const LC = { head: [1, 1, 1, 1], blinker: [1, 0.35, 0, 1], tail: [1, 0, 0.05, 1], lens: [0.7, 0.9, 1, 0.4], window: [0.05, 0.06, 0.08, 0.7] }
  for (const [k, m] of Object.entries(look)) { m.setBaseColorFactor(LC[k]); if (k === 'lens' || k === 'window') m.setAlphaMode('BLEND') }
  // Lighter file for the viewer.
  for (const node of meshNodes()) for (const p of node.getMesh().listPrimitives()) if (p.getIndices().getCount() > 3000) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0.25, error: 0.002, lockBorder: true })
  for (const t of root.listTextures()) t.dispose()
}

await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await io.write(output, doc)
