// Builds public/models/crossover.glb from "Cadillac XT6 Luxury 2023 (free)" by 3dShowroom:
//  1. removes the badges (grille and liftgate crests, fender crests, XT6 / 400 lettering, script decals)
//  2. splits the four tyres out (for the ground shadow) and the grille (a selectable panel)
//  3. cuts the one-piece paint shell along its seams and names every painted part after its panel
//  4. simplifies the dense interior and wheels a little, resizes textures, compresses
// Car axes used by every rule below: X forward, Y up, Z to the car's right. The file has the
// nose along +z, so car = [z, y, -x]. Lengths are metres (the file is already to scale).
import { NodeIO, PropertyType } from '@gltf-transform/core'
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
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const primOf = (node) => node.getMesh().listPrimitives()[0]
const matOf = (node) => primOf(node).getMaterial()?.getName() ?? ''
const triCount = () => meshNodes().reduce((s, n) => s + n.getMesh().listPrimitives().reduce((a, p) => a + p.getIndices().getCount() / 3, 0), 0)
console.log('triangles in:', triCount())

await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

const toCar = (w) => [w[2], w[1], -w[0]]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])
/** Atlas grid of each material: Index_0_1 is 5x5 tiles, the glass atlas 4x4. */
const gridOf = (mat) => (mat === 'Index_0_1' ? 5 : mat.startsWith('Index_0_2') ? 4 : 1)

function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'), uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices()
  const G = gridOf(prim.getMaterial()?.getName() ?? '')
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    let tile = ''
    if (uv) {
      let u = 0, w = 0
      for (const i of v) { const q = uv.getElement(i, []); u += q[0] / 3; w += q[1] / 3 }
      tile = `${Math.floor((((u % 1) + 1) % 1) * G)},${Math.floor((((w % 1) + 1) % 1) * G)}`
    }
    list.push({ v, c, P, keys, tile })
  }
  return list
}
/** Connected pieces (joined by position, not vertex index): piece id per triangle, and each piece's box and tiles. */
function pieces(tris) {
  const parent = new Map()
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a) } return a }
  for (const t of tris) for (const k of t.keys) if (!parent.has(k)) parent.set(k, k)
  for (const t of tris) { const a = find(t.keys[0]); parent.set(find(t.keys[1]), a); parent.set(find(t.keys[2]), a) }
  const ids = tris.map((t) => find(t.keys[0]))
  const info = new Map()
  tris.forEach((t, k) => {
    let p = info.get(ids[k])
    if (!p) { p = { tris: 0, tiles: new Set(), min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }; info.set(ids[k], p) }
    p.tris++; p.tiles.add(t.tile)
    for (const q of t.P) for (let d = 0; d < 3; d++) { p.min[d] = Math.min(p.min[d], q[d]); p.max[d] = Math.max(p.max[d], q[d]) }
  })
  for (const p of info.values()) p.mid = p.min.map((v, d) => (v + p.max[d]) / 2)
  return { ids, info }
}
const within = (p, [lo, hi]) => [0, 1, 2].every((d) => p.min[d] >= lo[d] && p.max[d] <= hi[d])
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}
/** Moves the given triangles of a node into a new sibling node with the same material. */
function extract(node, tris, name) {
  const prim = primOf(node)
  const part = prim.clone(); setTriangles(part, tris)
  const partNode = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(part)).setMatrix(node.getMatrix())
  const parent = node.getParentNode()
  if (parent) parent.addChild(partNode); else scene.addChild(partNode)
  return partNode
}
/** Keeps only the given triangles in a node (drops the node when none are left). */
function keep(node, tris) {
  if (tris.length) setTriangles(primOf(node), tris); else { node.getMesh().dispose(); node.dispose() }
}

// ---- 1. badges: remove every trim piece lying wholly inside these boxes (car axes)
const BADGE_BOXES = [
  [[2.43, 0.8, -0.106], [2.49, 0.912, 0.106]], // grille crest, its chrome frame and backing
  [[-2.495, 1.18, -0.066], [-2.47, 1.236, 0.066]], // liftgate crest
  [[-2.39, 1.07, 0.59], [-2.33, 1.1, 0.68]], // "XT6" on the liftgate
  [[-2.39, 1.07, -0.69], [-2.33, 1.1, -0.57]], // "400" on the liftgate
  [[1.06, 0.95, 0.938], [1.155, 0.99, 0.96]], // fender crests
  [[1.06, 0.95, -0.96], [1.155, 0.99, -0.938]],
  // embossed crests on the four wheel centre caps (wheel centres at X 1.487 and -1.376)
  ...[1.487, -1.376].flatMap((x) => [[[x - 0.035, 0.37, -0.99], [x + 0.035, 0.405, -0.9]], [[x - 0.035, 0.37, 0.9], [x + 0.035, 0.405, 0.99]]]),
]
/** Pieces the boxes catch that are not badges: the front camera under the crest. */
const KEEP_BOXES = [[[2.46, 0.8, -0.015], [2.49, 0.83, 0.015]]]
/** Glass-atlas tiles holding "Cadillac" / "XT6" script (sill trims, headlamps). */
const SCRIPT_TILES = new Set(['0,3', '1,3'])
let badgeTris = 0
for (const node of meshNodes()) {
  const m = matOf(node)
  if (m === 'Paint_Color') continue
  const tris = triangles(node, primOf(node))
  let drop
  if (m === 'Index_0_2_SS') drop = tris.map((t) => SCRIPT_TILES.has(t.tile))
  else {
    const { ids, info } = pieces(tris)
    const badge = new Set([...info].filter(([, p]) => p.tiles.size === 1 && BADGE_BOXES.some((b) => within(p, b)) && !KEEP_BOXES.some((b) => within(p, b))).map(([id]) => id))
    drop = ids.map((id) => badge.has(id))
  }
  const rest = tris.filter((_, k) => !drop[k])
  badgeTris += tris.length - rest.length
  if (rest.length !== tris.length) keep(node, rest)
}
console.log('badge triangles removed:', badgeTris)

// ---- 2. tyres (sidewall and tread tiles), one node per wheel; the grille's pieces
const TYRE_TILES = new Set(['0,2', '1,2'])
const GRILLE_BOX = [[2.25, 0.6, -0.56], [2.56, 0.97, 0.56]]
for (const node of meshNodes()) {
  if (matOf(node) !== 'Index_0_1') continue
  const tris = triangles(node, primOf(node))
  const tyres = { fl: [], fr: [], rl: [], rr: [] }
  const { ids, info } = pieces(tris)
  const grille = []
  const rest = []
  tris.forEach((t, k) => {
    if (TYRE_TILES.has(t.tile) && t.c[1] < 0.8) { tyres[(t.c[0] > 0 ? 'f' : 'r') + (t.c[2] < 0 ? 'l' : 'r')].push(t); return }
    const p = info.get(ids[k])
    // Grille: the mesh of diamonds and its black backing, not the headlamps, camera or bumper trim around it.
    if (within(p, GRILLE_BOX) && p.max[1] > 0.83 && p.min[1] < 0.95 && Math.abs(p.mid[2]) < 0.5 && !(p.max[2] - p.min[2] < 0.03 && p.max[1] < 0.83)) { grille.push(t); return }
    rest.push(t)
  })
  for (const [k, list] of Object.entries(tyres)) if (list.length) extract(node, list, `tyre-${k}`)
  if (grille.length) extract(node, grille, 'panel-grille')
  keep(node, rest)
}

// ---- 3. paint: cut along the straight seams, then label every triangle
/** Splits triangles exactly along each plane so panel borders are straight lines. */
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
      let v = a.map((x, d) => x + (b[d] - x) * t)
      if (semantics[k] === 'NORMAL') { const l = Math.hypot(...v) || 1; v = v.map((x) => x / l) }
      if (semantics[k] === 'TANGENT') { const l = Math.hypot(v[0], v[1], v[2]) || 1; v = [v[0] / l, v[1] / l, v[2] / l, a[3]] }
      list.push(v)
    })
    car.push(car[i].map((x, d) => x + (car[j][d] - x) * t))
    return car.length - 1
  }
  for (const plane of planes) {
    const dist = (i) => { const v = plane.n[0] * car[i][0] + plane.n[1] * car[i][1] + plane.n[2] * car[i][2] - plane.d; return v === 0 ? 1e-9 : v }
    const edges = new Map()
    const cutEdge = (i, j) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`
      if (!edges.has(key)) { const di = dist(i), dj = dist(j); edges.set(key, addVertex(i, j, di / (di - dj))) }
      return edges.get(key)
    }
    const out = []
    for (const tri of tris) {
      const d = tri.map(dist)
      if ((d[0] > 0) === (d[1] > 0) && (d[1] > 0) === (d[2] > 0)) { out.push(tri); continue }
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

// The panel gaps are modelled as sharp folds in the shell. Edges folding more than GAP_ANGLE split the
// shell into regions bounded by those gaps; each large region is one panel (or a pressing holding several).
// Small regions between them (tight curves, arch lips) join the panel nearest along the surface.
const GAP_ANGLE = 30 // degrees
const MIN_REGION = 150 // triangles
/** The body side (A-pillar, roof rail, D-pillar, rear quarter) is one pressing with no gap: split it where the rear door's back edge meets the roof rail. */
const QUARTER_FRONT = -1.2
const X = (d) => ({ n: [1, 0, 0], d })
for (const node of meshNodes()) if (matOf(node) === 'Paint_Color') cutPrimitive(node, primOf(node), [X(QUARTER_FRONT)])

const side = (z) => (z < 0 ? 'l' : 'r')
/** Label of a whole region from its box (lo, hi) and centre c; null leaves it to the fill. */
function regionLabel({ lo, hi, c }) {
  const s = side(c[2]), az = Math.abs(c[2]), len = hi[0] - lo[0], width = hi[2] - lo[2]
  if (lo[1] > 1.05 && hi[1] < 1.35 && lo[0] > 0.55 && hi[0] < 0.9 && az > 0.9) return `mirror-${s}`
  if (lo[1] > 1.66) return 'roof' // roof rails, aerial
  if (len < 0.3 && lo[1] > 1.05 && hi[1] < 1.2 && az > 0.85) return c[0] > -0.13 ? `door-front-${s}` : `door-rear-${s}` // door handles
  if (lo[0] > 1.1 && lo[1] > 0.9 && width > 1 && width < 1.75) return 'hood'
  if (lo[0] > 1.7 && hi[1] < 1.0 && width > 1) return 'bumper-front'
  if (hi[1] < 0.46 && lo[0] > -0.3 && hi[0] < 1.0 && az > 0.8) return `sill-${s}`
  if (lo[0] > -0.2 && hi[0] < 1.0 && hi[1] < 1.25 && lo[1] < 0.6 && az > 0.75) return `door-front-${s}`
  if (lo[0] > -1.25 && hi[0] < -0.1 && hi[1] < 1.25 && lo[1] < 0.6 && az > 0.75) return `door-rear-${s}`
  if (lo[0] > 0.85 && hi[0] < 2.2 && hi[1] < 1.2 && az > 0.7) return `fender-${s}`
  if (hi[0] < -1.7 && hi[1] < 0.95 && lo[1] < 0.6 && width > 1) return 'bumper-rear'
  if (hi[0] < -1.85 && lo[1] > 0.7 && width < 1.5 && az < 0.2) return 'tailgate'
  if (az > 0.85 && lo[1] < 0.4 && hi[1] < 0.95 && lo[0] > -1.95 && hi[0] < -0.85) return 'rear-arch' // arch lip: split per triangle below
  if (len > 2 && az > 0.5 && hi[1] > 1.6) return 'body-side' // split per triangle below
  if (hi[0] < -1.1 && az > 0.6 && len < 1.5) return `quarter-${s}`
  if (lo[1] > 1.55 && width > 0.9) return 'roof'
  return null
}

const counts = {}
for (const node of meshNodes()) {
  if (matOf(node) !== 'Paint_Color') continue
  const tris = triangles(node, primOf(node))
  const T = tris.length
  const normal = tris.map(({ P }) => {
    const e1 = P[1].map((x, d) => x - P[0][d]), e2 = P[2].map((x, d) => x - P[0][d])
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1
    return n.map((x) => x / l)
  })
  const edges = new Map()
  tris.forEach((t, i) => {
    for (let e = 0; e < 3; e++) {
      const a = t.keys[e], b = t.keys[(e + 1) % 3]
      if (a === b) continue
      const k = a < b ? `${a}|${b}` : `${b}|${a}`
      if (!edges.has(k)) edges.set(k, [])
      edges.get(k).push(i)
    }
  })
  // Regions: neighbours join across smooth edges only.
  const COS = Math.cos((GAP_ANGLE * Math.PI) / 180)
  const parent = Int32Array.from({ length: T }, (_, i) => i)
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a] } return a }
  const neighbours = Array.from({ length: T }, () => [])
  for (const list of edges.values()) for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]
    neighbours[a].push(b); neighbours[b].push(a)
    const dot = normal[a][0] * normal[b][0] + normal[a][1] * normal[b][1] + normal[a][2] * normal[b][2]
    if (Math.abs(dot) >= COS) parent[find(a)] = find(b)
  }
  const regions = new Map()
  for (let i = 0; i < T; i++) { const r = find(i); if (!regions.has(r)) regions.set(r, []); regions.get(r).push(i) }
  const label = new Array(T).fill(null)
  for (const list of regions.values()) {
    if (list.length < MIN_REGION) continue
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], c = [0, 0, 0]
    for (const i of list) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], tris[i].c[d]); hi[d] = Math.max(hi[d], tris[i].c[d]); c[d] += tris[i].c[d] / list.length }
    const l = regionLabel({ lo, hi, c })
    if (DEBUG) console.log(String(list.length).padStart(6), 'X', lo[0].toFixed(2), hi[0].toFixed(2), 'Y', lo[1].toFixed(2), hi[1].toFixed(2), 'Z', lo[2].toFixed(2), hi[2].toFixed(2), '→', l)
    for (const i of list) {
      const [x, , z] = tris[i].c
      label[i] = l === 'body-side' ? (x < QUARTER_FRONT ? `quarter-${side(z)}` : 'roof') : l === 'rear-arch' ? (x < QUARTER_FRONT ? `quarter-${side(z)}` : `door-rear-${side(z)}`) : l
    }
  }
  // Fill: every unlabelled triangle takes the label of the nearest labelled one along the surface.
  const dist = new Float64Array(T).fill(Infinity)
  const heap = [] // binary heap of [distance, triangle]
  const push = (d, i) => {
    heap.push([d, i])
    let k = heap.length - 1
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p }
  }
  const pop = () => {
    const top = heap[0], last = heap.pop()
    if (heap.length) {
      heap[0] = last
      for (let k = 0; ;) {
        const a = 2 * k + 1, b = a + 1
        let m = k
        if (a < heap.length && heap[a][0] < heap[m][0]) m = a
        if (b < heap.length && heap[b][0] < heap[m][0]) m = b
        if (m === k) break
        ;[heap[m], heap[k]] = [heap[k], heap[m]]; k = m
      }
    }
    return top
  }
  for (let i = 0; i < T; i++) if (label[i]) { dist[i] = 0; push(0, i) }
  while (heap.length) {
    const [d, i] = pop()
    if (d > dist[i]) continue
    for (const j of neighbours[i]) {
      const nd = d + Math.hypot(tris[i].c[0] - tris[j].c[0], tris[i].c[1] - tris[j].c[1], tris[i].c[2] - tris[j].c[2])
      if (nd < dist[j]) { dist[j] = nd; label[j] = label[i]; push(nd, j) }
    }
  }
  // Separate small pieces (the fuel flap) take the label of the nearest labelled triangle in space.
  const labelled = tris.map((_, i) => i).filter((i) => label[i])
  for (let i = 0; i < T; i++) {
    if (label[i]) continue
    let best = labelled[0], bd = Infinity
    for (const j of labelled) { const d = Math.hypot(tris[i].c[0] - tris[j].c[0], tris[i].c[1] - tris[j].c[1], tris[i].c[2] - tris[j].c[2]); if (d < bd) { bd = d; best = j } }
    label[i] = label[best]
  }
  const groups = new Map()
  tris.forEach((t, i) => { if (!groups.has(label[i])) groups.set(label[i], []); groups.get(label[i]).push(t) })
  for (const [l, list] of groups) { extract(node, list, `panel-${l}`); counts[l] = list.length }
  node.getMesh().dispose(); node.dispose()
}
console.log('panel triangles:', counts)

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], tailgate: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], grille: [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-front-l': [0.2, 0.8, 0.3], 'door-front-r': [0.2, 0.8, 0.3], 'door-rear-l': [1, 0.4, 0.8], 'door-rear-r': [1, 0.4, 0.8], 'quarter-l': [0.5, 0.3, 0.1], 'quarter-r': [0.5, 0.3, 0.1], 'mirror-l': [1, 1, 1], 'mirror-r': [1, 1, 1], 'sill-l': [0.1, 0.5, 0.5], 'sill-r': [0.1, 0.5, 0.5] }
  const mats = {}
  for (const node of meshNodes()) {
    const name = node.getMesh().getName(); if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5, 0.5, 0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
}

// ---- 4. simplify the dense interior and wheels; paint, glass and the grille keep their shape
for (const node of meshNodes()) {
  const name = node.getName()
  if (matOf(node) !== 'Index_0_1' || name.startsWith('panel-')) continue
  const prim = primOf(node)
  simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: name.startsWith('tyre-') ? 0.4 : 0.5, error: 0.001, lockBorder: true })
}

await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
