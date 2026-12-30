// Builds public/models/suv.glb from the original Dodge Durango 2005 file:
//  1. drops the badges (Dodge, Durango, 4x4, Magnum V8, ram's head)
//  2. cuts each one-piece body side along its panel seams (door outlines, roof line, sills) and names
//     every painted part after its panel
//  3. resizes textures, compresses. (The model is light already: no simplification.)
import fs from 'node:fs'
import { getBounds, NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const scene = root.listScenes()[0]
const buffer = root.listBuffers()[0]
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const matOf = (node) => node.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName() ?? ''

let removed = 0
for (const node of meshNodes()) if (matOf(node) === 'Badges1Mtl') { node.getMesh().dispose(); node.dispose(); removed++ }
console.log('badge parts removed:', removed)

await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

// Car axes (front is -z in this file), scaled to the real length (5.10 m) for the rules below.
const sb = getBounds(scene)
const S = 5.1 / (sb.max[2] - sb.min[2])
const cx = (sb.max[0] + sb.min[0]) / 2, cz = (sb.max[2] + sb.min[2]) / 2
const toCar = (w) => [-(w[2] - cz) * S, (w[1] - sb.min[1]) * S, (w[0] - cx) * S]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])

function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices()
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const keys = P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]); const e2 = P[2].map((x, d) => x - P[0][d])
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l)
    list.push({ v, c, n, keys })
  }
  return list
}
/** Connected pieces (joined by position, not vertex index): piece id per triangle, and each piece's box. */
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
  return { ids, info }
}
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}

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
      if (((d[0] > 0) === (d[1] > 0) && (d[1] > 0) === (d[2] > 0)) || (plane.keep && !tri.some((i) => plane.keep(car[i])))) { out.push(tri); continue }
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

if (process.env.DUMP) {
  const tris = meshNodes().filter((n) => matOf(n) === 'Paint1Mtl').flatMap((n) => triangles(n, n.getMesh().listPrimitives()[0]))
  const byEdge = new Map()
  for (const t of tris) for (let e = 0; e < 3; e++) { const a = t.keys[e], b = t.keys[(e + 1) % 3]; if (a === b) continue; const k = a < b ? a + '|' + b : b + '|' + a; if (!byEdge.has(k)) byEdge.set(k, []); byEdge.get(k).push(t) }
  const bound = [], folds = []
  const pts = (k) => k.split('|').flatMap((p) => p.split(',').map((v) => v / 1e4))
  for (const [k, ts] of byEdge) { if (ts.length === 1) bound.push(...pts(k)); else if (ts.length === 2) { const [p, q] = ts; if (Math.abs(p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2]) < Math.cos(Number(process.env.FOLD ?? 25) * Math.PI / 180)) folds.push(...pts(k)) } }
  fs.writeFileSync('seams-boundary.json', JSON.stringify(bound)); fs.writeFileSync('seams-folds.json', JSON.stringify(folds))
  console.log('dumped', tris.length, bound.length / 6, folds.length / 6); process.exit(0)
}
// ---- seams: the body sides' panel gaps are open seams in the mesh; these are their lines, read off
// the seam plots (car axes, metres; both sides are mirror images).
/** Piecewise-linear line through points [u, v]: v at u (held flat beyond the ends). */
const line = (pts) => (u) => {
  if (u <= pts[0][0]) return pts[0][1]
  if (u >= pts[pts.length - 1][0]) return pts[pts.length - 1][1]
  let i = 1; while (pts[i][0] < u) i++
  const [u0, v0] = pts[i - 1], [u1, v1] = pts[i]
  return v0 + ((v1 - v0) * (u - u0)) / (u1 - u0)
}
const LINES = {
  /** Rear door's trailing edge, [y, x]: down the C-pillar, then round the rear wheel arch. */
  rearDoorEdge: [[0.456, -0.9], [0.56, -0.91], [0.64, -0.93], [0.74, -0.96], [0.82, -1.0], [0.9, -1.06], [0.94, -1.12], [0.99, -1.156], [1.1, -1.16], [1.24, -1.136], [1.764, -0.96]],
  /** Front door's leading edge, [y, x]. */
  frontDoorEdge: [[0.44, 1.076], [0.58, 1.1], [0.7, 1.13], [0.8, 1.15], [0.94, 1.156], [1.08, 1.14], [1.14, 1.1], [1.19, 1.03]],
  /** Top of the body side, [x, y]: roof edge over the quarter and rear door, then the front door's frame up the A-pillar. */
  sideTop: [[-2.0, 1.775], [-0.96, 1.764], [-0.1, 1.73], [0.3, 1.696], [0.52, 1.63], [0.74, 1.48], [0.94, 1.29], [1.03, 1.19], [1.4, 1.15]],
  bPillar: -0.07,
  /** Sill strip under the doors, between the arches. */
  sillTop: 0.455,
}
const rearDoorX = line(LINES.rearDoorEdge), frontDoorX = line(LINES.frontDoorEdge), sideTopY = line(LINES.sideTop)
const isSide = (p) => p.size[0] > 4 && p.size[2] < 0.5 // a whole body side

/** Cut planes along a polyline drawn in the side view; pts are [x, y] in order. */
function sideCuts(pts, keep) {
  const planes = []
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i]
    let nx = y2 - y1, ny = -(x2 - x1); const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l
    const lo = [Math.min(x1, x2) - 0.04, Math.min(y1, y2) - 0.04], hi = [Math.max(x1, x2) + 0.04, Math.max(y1, y2) + 0.04]
    planes.push({ n: [nx, ny, 0], d: nx * x1 + ny * y1, keep: (p) => p[0] > lo[0] && p[0] < hi[0] && p[1] > lo[1] && p[1] < hi[1] && keep(p) })
  }
  return planes
}
const onSide = (p) => Math.abs(p[2]) > 0.6
const CUTS = [
  ...sideCuts(LINES.rearDoorEdge.map(([y, x]) => [x, y]), onSide),
  ...sideCuts(LINES.frontDoorEdge.map(([y, x]) => [x, y]), onSide),
  ...sideCuts(LINES.sideTop, onSide),
  { n: [1, 0, 0], d: LINES.bPillar, keep: onSide },
  { n: [0, 1, 0], d: LINES.sillTop, keep: (p) => onSide(p) && p[0] > -0.95 && p[0] < 1.1 },
]
for (const node of meshNodes()) {
  if (matOf(node) !== 'Paint1Mtl') continue
  cutPrimitive(node, node.getMesh().listPrimitives()[0], CUTS)
}

const side = (z) => (z < 0 ? 'l' : 'r')
function sideLabel(t) {
  const [x, y, z] = t.c, s = side(z)
  if (y > sideTopY(x)) return 'roof' // roof rails, A-pillars
  if (y < LINES.sillTop && x > rearDoorX(y) && x < frontDoorX(y)) return `sill-${s}`
  if (x > frontDoorX(y)) return `fender-${s}`
  if (x < rearDoorX(y)) return `quarter-${s}`
  // The doors carry their window frames up to the roof line.
  return x > LINES.bPillar ? `door-front-${s}` : `door-rear-${s}`
}
function paintLabel(t, p) {
  const z = t.c[2], s = side(z)
  if (isSide(p)) return sideLabel(t)
  if (p.min[0] > 1.9 && p.max[1] < 0.8) return 'bumper-front'
  if (p.max[0] < -1.7 && p.max[1] < 0.9) return 'bumper-rear'
  if (p.min[0] > 2.3 && Math.abs(p.mid[2]) < 0.6) return 'grille'
  if (p.min[0] > 0.9 && p.min[1] > 0.9) return 'hood'
  if (p.max[0] < -1.75 && p.min[1] > 0.75) return 'tailgate' // liftgate and its spoiler
  if (p.min[1] > 1.5) return 'roof'
  if (p.max[0] < -1.5 && Math.abs(z) > 0.85) return `quarter-${s}` // fuel flap
  return null
}
function plasticLabel(t, p) {
  const [x, , z] = t.c
  if (p.min[0] > 0.55 && p.max[0] < 0.95 && p.min[1] > 1.15 && Math.abs(p.mid[2]) > 0.8) return `mirror-${side(z)}`
  const y = t.c[1]
  if (p.tris > 1000) return x > 2.0 && y < 0.8 ? 'bumper-front' : x < -1.85 && y < 0.9 ? 'bumper-rear' : null // lower cladding: bumper ends only
  return null
}

const counts = {}
for (const node of meshNodes()) {
  const m = matOf(node)
  const rule = m === 'Paint1Mtl' ? paintLabel : m === 'Plastic1Mtl' ? plasticLabel : null
  if (!rule) continue
  const prim = node.getMesh().listPrimitives()[0]
  const tris = triangles(node, prim)
  const { ids, info } = pieces(tris)
  for (const p of info.values()) { p.mid = p.min.map((v, d) => (v + p.max[d]) / 2); p.size = p.max.map((v, d) => v - p.min[d]) }
  const labels = new Map()
  tris.forEach((t, k) => { const l = rule(t, info.get(ids[k])); if (!l) return; if (!labels.has(l)) labels.set(l, []); labels.get(l).push(t) })
  // Small paint pieces nobody claimed join the panel of the nearest labelled triangle.
  if (m === 'Paint1Mtl') {
    const labelled = [...labels.entries()].flatMap(([l, list]) => list.map((t) => [l, t.c]))
    tris.forEach((t) => {
      if ([...labels.values()].some((list) => list.includes(t))) return
      let best = null, bd = 1e9
      for (const [l, c] of labelled) { const d = Math.hypot(c[0] - t.c[0], c[1] - t.c[1], c[2] - t.c[2]); if (d < bd) { bd = d; best = l } }
      if (best) labels.get(best).push(t)
    })
  }
  const taken = new Set([...labels.values()].flat())
  const rest = tris.filter((t) => !taken.has(t))
  const parent = node.getParentNode()
  for (const [l, list] of labels) {
    const part = prim.clone(); setTriangles(part, list)
    const partNode = doc.createNode(`panel-${l}`).setMesh(doc.createMesh(`panel-${l}`).addPrimitive(part)).setMatrix(node.getMatrix())
    if (parent) parent.addChild(partNode); else scene.addChild(partNode)
    counts[l] = (counts[l] ?? 0) + list.length
  }
  if (rest.length) setTriangles(prim, rest); else { node.getMesh().dispose(); node.dispose() }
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

await doc.transform(prune({ keepLeaves: false }))
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
