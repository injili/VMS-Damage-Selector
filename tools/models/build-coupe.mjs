// Builds public/models/coupe.glb from the original BMW 1 Coupé file:
//  1. drops the manufacturer logos (grille roundel, M badges, wheel caps, steering wheel)
//  2. cuts the one-piece body shell along its seams (the sills: the whole side skirt, under its crease) and names every painted part after
//     its panel ("panel-hood", "panel-door-l", ...)
//  3. simplifies the interior a little, resizes textures, compresses.
import fs from 'node:fs'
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
const triCount = () => root.listMeshes().reduce((t, m) => t + m.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
console.log('triangles in:', triCount())
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const matOf = (node) => node.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName() ?? ''

// ---- 1. logos, and the second (unbuckled) copy of the seat belts
// The hood skin has a hole under the roundel: keep the badge's shape there as a plain body-colour cap.
{
  const paint = root.listMaterials().find((m) => m.getName() === 'LIVREA')
  for (const node of meshNodes()) if (/^polymsh_detached114_SUB0_LOGHI/.test(node.getName())) {
    const prim = node.getMesh().listPrimitives()[0]
    prim.setMaterial(paint)
    for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
    node.setName('polymsh_detached114_SUB1_LIVREA_cap')
  }
}
let removed = 0
for (const node of meshNodes()) {
  if (/^LOGHI/.test(matOf(node)) || /^CINTURE_OFF/.test(node.getName())) { node.getMesh().dispose(); node.dispose(); removed++ }
}
console.log('logo and duplicate parts removed:', removed)

// Car axes: x forward (0 = middle), y up (0 = ground), z right, in metres (the file is in metres).
const sb = getBounds(scene)
const cx = (sb.max[0] + sb.min[0]) / 2
const cz = (sb.max[2] + sb.min[2]) / 2
const toCar = (w) => [w[2] - cz, w[1] - sb.min[1], -(w[0] - cx)]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])

await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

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

// ---- reference geometry
const boxOf = (nodes) => {
  const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }
  for (const n of nodes) for (const t of triangles(n, n.getMesh().listPrimitives()[0])) for (let d = 0; d < 3; d++) { b.min[d] = Math.min(b.min[d], t.c[d]); b.max[d] = Math.max(b.max[d], t.c[d]) }
  return b
}
const byName = (re) => meshNodes().filter((n) => re.test(n.getName()))
const tyres = byName(/^WHEEL_..?_RT_Battistrada/).map((n) => boxOf([n]))
const axle = (front) => { const xs = tyres.map((b) => (b.min[0] + b.max[0]) / 2).filter((x) => (front ? x > 0 : x < 0)); return xs.reduce((a, b) => a + b, 0) / xs.length }
const fx = axle(true), rx = axle(false)
const R = (tyres[0].max[1] - tyres[0].min[1]) / 2
const doorL = boxOf(byName(/^polymsh_detached29_SUB1_LIVREA/))
const SEAM = {
  doorFront: doorL.max[0] + 0.01,
  doorRear: doorL.min[0] - 0.01,
  belt: 0.95, // top of the door skin
  bumperTop: 0.71, // top of the rear bumper cover
  trunkFront: -1.5, // base of the rear window
  trunkHalf: 0.55, // trunk lid edges, inside the tail lamps
  roofEdge: 1.22, // roof rails above, pillars below
}
/** The side skirt (sill): everything under its crease line, between the wheel arches. The crease runs
 * straight from the rear arch (x -0.86, y 0.366) to the front arch (x 1.02, y 0.32); the door bottoms sit on it. */
const SKIRT = { rearX: -0.89, frontX: 1.03, x0: -0.86, y0: 0.366, x1: 1.02, y1: 0.32 }
const skirtTop = (x) => SKIRT.y0 + ((x - SKIRT.x0) * (SKIRT.y1 - SKIRT.y0)) / (SKIRT.x1 - SKIRT.x0)
const SKIRT_PLANE = (() => { const a = -(SKIRT.y1 - SKIRT.y0) / (SKIRT.x1 - SKIRT.x0), l = Math.hypot(a, 1); const n = [a / l, 1 / l, 0]; return { n, d: n[0] * SKIRT.x0 + n[1] * SKIRT.y0 } })()
console.log('refs', { fx: fx.toFixed(3), rx: rx.toFixed(3), R: R.toFixed(3), doorFront: SEAM.doorFront.toFixed(3), doorRear: SEAM.doorRear.toFixed(3) })

const SHELL = /^polymsh65_SUB3_LIVREA/
const shellNode = byName(SHELL)[0]
if (process.env.DUMP) {
  const tris = triangles(shellNode, shellNode.getMesh().listPrimitives()[0])
  const byEdge = new Map()
  for (const t of tris) for (let e = 0; e < 3; e++) { const a = t.keys[e], b = t.keys[(e + 1) % 3]; if (a === b) continue; const k = a < b ? a + '|' + b : b + '|' + a; if (!byEdge.has(k)) byEdge.set(k, []); byEdge.get(k).push(t) }
  const bound = [], folds = []
  const pts = (k) => k.split('|').flatMap((p) => p.split(',').map((v) => v / 1e4))
  for (const [k, ts] of byEdge) { if (ts.length === 1) bound.push(...pts(k)); else if (ts.length === 2) { const [p, q] = ts; if (Math.abs(p.n[0] * q.n[0] + p.n[1] * q.n[1] + p.n[2] * q.n[2]) < Math.cos(Number(process.env.FOLD ?? 25) * Math.PI / 180)) folds.push(...pts(k)) } }
  fs.writeFileSync('seams-boundary.json', JSON.stringify(bound)); fs.writeFileSync('seams-folds.json', JSON.stringify(folds))
  console.log('dumped', bound.length / 6, folds.length / 6); process.exit(0)
}
cutPrimitive(shellNode, shellNode.getMesh().listPrimitives()[0], [
  { n: [0, 1, 0], d: SEAM.belt },
  SKIRT_PLANE,
  { n: [0, 1, 0], d: SEAM.bumperTop },
  { n: [0, 1, 0], d: SEAM.roofEdge },
  { n: [1, 0, 0], d: SEAM.doorFront },
  { n: [1, 0, 0], d: SEAM.doorRear },
  { n: [1, 0, 0], d: SEAM.trunkFront },
  { n: [0, 0, 1], d: SEAM.trunkHalf },
  { n: [0, 0, 1], d: -SEAM.trunkHalf },
])

// ---- 2. panels
const side = (z) => (z < 0 ? 'l' : 'r')
function shellLabel(t, piece) {
  const [x, y, z] = t.c
  const s = side(z)
  // Separate small pieces of the shell.
  if (piece.max[0] < -1.8 && piece.min[1] > 0.9) return 'trunk' // spoiler lip
  if (piece.min[1] > 1.25) return 'roof' // roof panel, antenna
  if (piece.tris < 100 && piece.min[0] > 0.7) return `fender-${s}` // side markers
  if (Math.abs(z) > 0.5 && x > SKIRT.rearX && x < SKIRT.frontX && y < skirtTop(x)) return `sill-${s}`
  if (x > SEAM.doorFront) return y > SEAM.belt ? 'roof' : `fender-${s}` // A-pillar above the fender
  if (x < SEAM.doorRear) {
    if (y > SEAM.roofEdge) return 'roof'
    if (x < SEAM.trunkFront && Math.abs(z) < SEAM.trunkHalf) return y > SEAM.bumperTop ? 'trunk' : 'rear-panel'
    return `quarter-${s}`
  }
  if (y > SEAM.belt) return 'roof'
  // Door shut faces: front one belongs to the fender, rear one to the quarter.
  return x > 0.15 ? `fender-${s}` : `quarter-${s}`
}
function paintLabel(node, t, piece) {
  const name = node.getName()
  const s = side(t.c[2])
  if (SHELL.test(name)) return shellLabel(t, piece)
  if (/^(polymsh_detached29|polymsh62)_SUB1_LIVREA/.test(name)) return piece.min[1] > 0.9 && piece.tris > 200 ? `mirror-${s}` : `door-${s}`
  if (/^polymsh_detached114_SUB1_LIVREA/.test(name)) return 'hood'
  if (/^polymsh66_SUB1_LIVREA/.test(name)) return 'bumper-front'
  if (/^polymsh33_SUB0_LIVREA/.test(name)) return 'bumper-rear'
  return null // inner door panels and cabin trims in body colour
}
function trimLabel(node, t) {
  const name = node.getName()
  const [x, y, z] = t.c
  if (/^polymsh66_/.test(name)) return t.n[0] > 0.3 && Math.abs(z) < 0.4 && y > 0.42 ? 'grille' : 'bumper-front'
  if (/^polymsh33_/.test(name)) return 'bumper-rear'
  // Kidney grille: black inserts and chrome surround, part of the body's trim meshes.
  if (/^polymsh65_SUB[26]_/.test(name) && x > 1.85 && y > 0.5 && y < 0.72 && Math.abs(z) < 0.3) return 'grille'
  return null
}

const counts = {}
for (const node of meshNodes()) {
  const prim = node.getMesh().listPrimitives()[0]
  const m = matOf(node)
  const paint = m === 'LIVREA'
  const trim = /^(PLASTICA_Nera_lucida|Chassis|Chassis_METAL|GRIGLIA_NM|GAS_CAP_NM)$/.test(m)
  if (!paint && !trim) continue
  const tris = triangles(node, prim)
  const { ids, info } = paint ? pieces(tris) : { ids: [], info: new Map() }
  const labels = new Map()
  tris.forEach((t, k) => {
    const l = paint ? paintLabel(node, t, info.get(ids[k])) : trimLabel(node, t)
    if (!l) return
    if (!labels.has(l)) labels.set(l, []); labels.get(l).push(t)
  })
  if (!labels.size) continue
  const taken = new Set([...labels.values()].flat())
  const rest = tris.filter((t) => !taken.has(t))
  const parent = node.getParentNode()
  for (const [l, list] of labels) {
    const part = prim.clone()
    setTriangles(part, list)
    const partNode = doc.createNode(`panel-${l}`).setMesh(doc.createMesh(`panel-${l}`).addPrimitive(part)).setMatrix(node.getMatrix())
    if (parent) parent.addChild(partNode); else scene.addChild(partNode)
    counts[l] = (counts[l] ?? 0) + list.length
  }
  if (rest.length) setTriangles(prim, rest)
  else { node.getMesh().dispose(); node.dispose() }
}
console.log('panel triangles:', counts)

if (DEBUG) {
  const PAL = { hood: [1, 0.3, 0.3], roof: [0.3, 0.3, 1], trunk: [1, 0.6, 0], 'bumper-front': [1, 1, 0.2], 'bumper-rear': [0.6, 1, 0.2], grille: [0, 0.9, 0.9], 'fender-l': [0.6, 0.2, 1], 'fender-r': [0.6, 0.2, 1], 'door-l': [0.2, 0.8, 0.3], 'door-r': [0.2, 0.8, 0.3], 'quarter-l': [0.5, 0.3, 0.1], 'quarter-r': [0.5, 0.3, 0.1], 'sill-l': [0.1, 0.1, 0.5], 'sill-r': [0.1, 0.1, 0.5], 'mirror-l': [1, 1, 1], 'mirror-r': [1, 1, 1], 'rear-panel': [1, 0, 0.5] }
  const mats = {}
  for (const node of meshNodes()) {
    const name = node.getMesh().getName(); if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    mats[l] ??= doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5, 0.5, 0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(mats[l])
  }
}

// ---- 3. simplify the dense interior a little; body, glass and lamps keep their shape
const RATIOS = { INT_Plaastica_NERA: 0.4, INT_Skin: 0.4 }
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const ratio = RATIOS[prim.getMaterial()?.getName() ?? '']
  if (ratio && prim.getIndices().getCount() / 3 > 1000) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: 0.002, lockBorder: true })
}
await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
