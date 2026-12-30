// Builds public/models/station-wagon.glb from the original Volvo V60 file:
//  1. drops the engine and other hidden parts
//  2. keeps black-finished paint areas (mirror caps, tailgate trim) black instead of body colour
//  3. names body parts after the panels they are ("panel-hood", "panel-door-front-l", ...)
//  4. simplifies hidden detail (interior, rims, grille mesh), resizes textures, compresses.
import { getBounds, NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, meshopt, prune, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG // flat colour per panel, to check the split
await MeshoptEncoder.ready
await MeshoptSimplifier.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const scene = root.listScenes()[0]
const buffer = root.listBuffers()[0]
const triCount = () => root.listMeshes().reduce((t, m) => t + m.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
console.log('triangles in:', triCount())

/** "V60:SK_Door_FR_101_001_SK_Door_FR_101_dummy_material_0_020_CarPaint_0_118" → "Door_FR" */
const groupOf = (node) => (node.getParentNode()?.getName() ?? '').match(/^V60:S[KM]_(.+?)_101/)?.[1] ?? (node.getParentNode()?.getName() ?? '')
const matOf = (node) => node.getMesh()?.listPrimitives()[0]?.getMaterial()?.getName() ?? ''
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())

// ---- 1. hidden parts
let removed = 0
for (const node of meshNodes()) {
  const g = groupOf(node), m = matOf(node)
  if (g === 'Engine' || (g === 'Hood' && m === 'material_10')) { node.getMesh().dispose(); node.dispose(); removed++ }
}
console.log('hidden parts removed:', removed)

// Car axes: x forward (0 = middle), y up (0 = ground), z right, in metres.
const sb = getBounds(scene)
const S = 4.761 / (sb.max[2] - sb.min[2])
const cx = (sb.max[0] + sb.min[0]) / 2
const cz = (sb.max[2] + sb.min[2]) / 2
const toCar = (w) => [(w[2] - cz) * S, (w[1] - sb.min[1]) * S, -(w[0] - cx) * S]
const worldPoint = (M, p) => [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r])

await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), weld())

function triangles(node, prim) {
  const M = node.getWorldMatrix()
  const pos = prim.getAttribute('POSITION'); const idx = prim.getIndices()
  const list = []
  for (let t = 0; t < idx.getCount(); t += 3) {
    const v = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)]
    const P = v.map((i) => toCar(worldPoint(M, pos.getElement(i, []))))
    const c = [0, 1, 2].map((d) => (P[0][d] + P[1][d] + P[2][d]) / 3)
    const e1 = P[1].map((x, d) => x - P[0][d]); const e2 = P[2].map((x, d) => x - P[0][d])
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l)
    list.push({ v, c, n, P })
  }
  return list
}
function setTriangles(prim, tris) {
  const arr = new Uint32Array(tris.length * 3); tris.forEach((t, k) => arr.set(t.v, k * 3))
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(arr).setBuffer(buffer))
}
const boxOfNodes = (nodes) => {
  const b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] }
  for (const n of nodes) for (const t of triangles(n, n.getMesh().listPrimitives()[0])) for (const p of t.P) for (let d = 0; d < 3; d++) { b.min[d] = Math.min(b.min[d], p[d]); b.max[d] = Math.max(b.max[d], p[d]) }
  return b
}

// ---- badges: separate small pieces, found by inspection ([part group, piece centre in car axes])
const BADGES = [
  // grille: iron-mark ring and arrow, bar, VOLVO letters, diagonal slash, mount
  ['Bumper_F', [2.356, 0.597, -0.009]], ['Bumper_F', [2.339, 0.631, 0]], ['Bumper_F', [2.369, 0.566, 0]],
  ['Bumper_F', [2.357, 0.6, 0]], ['Bumper_F', [2.345, 0.665, -0.154]], ['Bumper_F', [2.347, 0.537, 0.139]],
  ['Bumper_F', [2.378, 0.598, -0.001]], ['Bumper_F', [2.378, 0.598, -0.02]], ['Bumper_F', [2.377, 0.598, 0.039]],
  ['Bumper_F', [2.378, 0.598, 0.018]], ['Bumper_F', [2.377, 0.598, -0.041]], ['Bumper_F', [2.246, 0.631, 0]],
  // tailgate: VOLVO letters, model badges left and right
  ['Trunk', [-2.306, 0.992, -0.124]], ['Trunk', [-2.293, 0.991, 0.256]], ['Trunk', [-2.31, 0.992, 0.002]],
  ['Trunk', [-2.305, 0.992, 0.127]], ['Trunk', [-2.292, 0.991, -0.253]],
  ['Trunk', [-2.257, 0.765, -0.498]], ['Trunk', [-2.246, 0.765, -0.535]], ['Trunk', [-2.234, 0.764, -0.575]],
  ['Trunk', [-2.246, 0.751, 0.544]], ['Trunk', [-2.242, 0.769, 0.561]], ['Trunk', [-2.241, 0.76, 0.552]],
]
{
  let removedTris = 0, found = 0
  for (const node of meshNodes()) {
    const g = groupOf(node); const wanted = BADGES.filter(([bg]) => bg === g).map(([, mid]) => mid)
    if (!wanted.length) continue
    const prim = node.getMesh().listPrimitives()[0]
    const tris = triangles(node, prim)
    const parent = new Map(); const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a) } return a }
    const keysOf = (t) => t.P.map((p) => p.map((x) => Math.round(x * 1e4)).join(','))
    for (const t of tris) { const ks = keysOf(t); ks.forEach((k) => { if (!parent.has(k)) parent.set(k, k) }); parent.set(find(ks[1]), find(ks[0])); parent.set(find(ks[2]), find(ks[0])) }
    const ids = tris.map((t) => find(keysOf(t)[0]))
    const box = new Map()
    tris.forEach((t, k) => { let b = box.get(ids[k]); if (!b) { b = { min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9], n: 0 }; box.set(ids[k], b) } b.n++; for (const p of t.P) for (let d = 0; d < 3; d++) { b.min[d] = Math.min(b.min[d], p[d]); b.max[d] = Math.max(b.max[d], p[d]) } })
    const drop = new Set()
    for (const mid of wanted) {
      const hit = [...box.entries()].filter(([, b]) => b.min.every((v, d) => Math.abs((v + b.max[d]) / 2 - mid[d]) < 0.006)).sort((a, b) => b[1].n - a[1].n)[0]
      if (hit) { drop.add(hit[0]); found++ }
    }
    if (!drop.size) continue
    const keep = tris.filter((_, k) => !drop.has(ids[k]))
    removedTris += tris.length - keep.length
    setTriangles(prim, keep)
  }
  console.log(`badges: ${found} of ${BADGES.length} pieces found, ${removedTris} triangles removed`)
}

// Lettering painted into the wheel-cap texture and the trim/wheel detail map.
for (const tex of root.listTextures()) {
  const users = root.listMaterials().filter((m) => m.getBaseColorTexture() === tex || m.getNormalTexture() === tex)
  const isCapColour = users.length === 1 && users[0].getName() === 'material_21' && users[0].getBaseColorTexture() === tex
  const isDetailNormal = users.some((m) => m.getName() === 'material' && m.getNormalTexture() === tex)
  if (!isCapColour && !isDetailNormal) continue
  const img = sharp(Buffer.from(tex.getImage()))
  const { width, height } = await img.metadata()
  // Cap colour: black below the swatch strip at the top; detail map: flat.
  const fill = isCapColour ? { r: 0, g: 0, b: 0 } : { r: 128, g: 128, b: 255 }
  const top = isCapColour ? Math.round(height * 0.12) : 0
  const patch = await sharp({ create: { width, height: height - top, channels: 3, background: fill } }).png().toBuffer()
  tex.setImage(await img.composite([{ input: patch, left: 0, top }]).png().toBuffer()).setMimeType('image/png')
  console.log('lettering cleared from texture used by', users.map((m) => m.getName()).join(','))
}

// ---- lamps: one lamp material shared by every light; split it so each can glow its own colour.
{
  const lamp = root.listMaterials().find((m) => m.getName() === 'Light_Map')
  const glow = lamp.getEmissiveTexture()
  // Front: the daytime light graphic is drawn orange in the glow map; a parked car shows it white.
  const grey = await sharp(Buffer.from(glow.getImage())).greyscale().linear(1.6, 0).toColourspace('srgb').png().toBuffer()
  const front = lamp.clone().setName('Lamp_Front').setEmissiveTexture(doc.createTexture('lamp-glow-white').setImage(grey).setMimeType('image/png'))
  const rear = lamp.clone().setName('Lamp_Rear')
  for (const node of meshNodes()) {
    const prim = node.getMesh().listPrimitives()[0]
    if (prim.getMaterial() !== lamp) continue
    const g = groupOf(node)
    if (g === 'Light_F') prim.setMaterial(front)
    else if (g === 'Light_B' || g === 'Trunk' || g === 'Bumper_B') prim.setMaterial(rear)
  }
}

// ---- reference points
const tyreNodes = meshNodes().filter((n) => matOf(n) === 'tire')
const tyreBoxes = tyreNodes.map((n) => boxOfNodes([n]))
const axle = (front) => { const xs = tyreBoxes.map((b) => (b.min[0] + b.max[0]) / 2).filter((x) => (front ? x > 0 : x < 0)); return xs.reduce((a, b) => a + b, 0) / xs.length }
const fx = axle(true), rx = axle(false)
const R = (tyreBoxes[0].max[1] - tyreBoxes[0].min[1]) / 2
const headLamp = boxOfNodes(meshNodes().filter((n) => groupOf(n) === 'Light_F'))
console.log('refs', { fx: fx.toFixed(3), rx: rx.toFixed(3), R: R.toFixed(3), headLamp: headLamp.min.map((v) => v.toFixed(2)) + ' .. ' + headLamp.max.map((v) => v.toFixed(2)) })

// ---- 2. black-finished paint: triangles whose texture lookup is dark become gloss black
const paintMaterial = root.listMaterials().find((m) => m.getName() === 'CarPaint')
const paintTexture = paintMaterial.getBaseColorTexture()
const { data: texData, info: texInfo } = await sharp(Buffer.from(paintTexture.getImage())).raw().toBuffer({ resolveWithObject: true })
const texel = (u, v) => {
  u = ((u % 1) + 1) % 1; v = ((v % 1) + 1) % 1
  const x = Math.min(texInfo.width - 1, Math.floor(u * texInfo.width)), y = Math.min(texInfo.height - 1, Math.floor(v * texInfo.height))
  const i = (y * texInfo.width + x) * texInfo.channels
  return (texData[i] + texData[i + 1] + texData[i + 2]) / 3
}
const glossBlack = doc.createMaterial('Gloss_Black').setBaseColorFactor([0.012, 0.012, 0.014, 1]).setMetallicFactor(0).setRoughnessFactor(0.12).setDoubleSided(true)

// ---- 3. panels
const side = (z) => (z < 0 ? 'l' : 'r')
const DOORS = { Door_FL: 'door-front-l', Door_FR: 'door-front-r', Door_BL: 'door-rear-l', Door_BR: 'door-rear-r' }
/** Panel label for one triangle of a body part, or null when it is no panel. */
function label(group, paint, t) {
  const [x, y, z] = t.c
  if (DOORS[group]) return DOORS[group]
  switch (group) {
    case 'Hood': return 'hood'
    case 'Trunk': return 'tailgate'
    case 'Roof': return 'roof'
    case 'SideSkirts': return `sill-${side(z)}`
    case 'SideMirror_L': return 'mirror-l'
    case 'SideMirror_R': return 'mirror-r'
    case 'Fender_F': return `fender-${side(z)}`
    case 'Fender_B': return `quarter-${side(z)}`
    case 'Diffuser_B':
    case 'Bumper_B': return 'bumper-rear'
    case 'Bumper_F': {
      if (paint) return 'bumper-front'
      const grille = t.n[0] > 0.3 && Math.abs(z) < 0.55 && y > 0.47 && y < headLamp.max[1] + 0.02 && x > fx + R
      return grille ? 'grille' : 'bumper-front'
    }
    case 'Body': return paint ? 'roof' : null
    default: return null
  }
}

const counts = {}
for (const node of meshNodes()) {
  const group = groupOf(node)
  const prim = node.getMesh().listPrimitives()[0]
  const m = matOf(node)
  const paint = m === 'CarPaint' || m === 'CarPaint_2'
  const trim = m === 'material' // black plastic / chrome trims
  if (!paint && !trim) continue
  const tris = triangles(node, prim)
  const uv = prim.getAttribute('TEXCOORD_0')
  const parts = new Map() // key "label|black" → triangles
  const rest = []
  for (const t of tris) {
    const l = label(group, paint, t)
    if (!l) { rest.push(t); continue }
    let black = false
    if (paint && uv) {
      const c = t.v.map((i) => uv.getElement(i, [])).reduce((s, e) => [s[0] + e[0] / 3, s[1] + e[1] / 3], [0, 0])
      black = texel(c[0], c[1]) < 80
    }
    const key = `${l}|${black ? 'black' : ''}`
    if (!parts.has(key)) parts.set(key, []); parts.get(key).push(t)
  }
  const parent = node.getParentNode()
  for (const [key, list] of parts) {
    const [l, black] = key.split('|')
    const part = prim.clone()
    setTriangles(part, list)
    if (black) part.setMaterial(glossBlack)
    else if (paint) part.setMaterial(paintMaterial) // CarPaint_2 (mirrors) becomes plain paint
    const partMesh = doc.createMesh(`panel-${l}`).addPrimitive(part)
    const partNode = doc.createNode(`panel-${l}`).setMesh(partMesh).setMatrix(node.getMatrix())
    if (parent) parent.addChild(partNode); else scene.addChild(partNode)
    counts[l] = (counts[l] ?? 0) + list.length
  }
  if (rest.length) setTriangles(prim, rest)
  else { node.getMesh().dispose(); node.dispose() }
}
console.log('panel triangles:', counts)

// The app paints the body itself: the paint texture (and its coordinates) are not needed.
paintMaterial.setBaseColorTexture(null).setBaseColorFactor([0.8, 0.8, 0.8, 1])
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const mm = prim.getMaterial()
  if (mm === paintMaterial || mm === glossBlack) for (const s of prim.listSemantics()) if (s.startsWith('TEXCOORD')) prim.setAttribute(s, null)
}

if (DEBUG) {
  const colours = {}
  for (const node of meshNodes()) {
    const name = node.getMesh().getName()
    if (!name.startsWith('panel-')) continue
    const l = name.slice(6)
    if (!colours[l]) { const PAL = { hood: [1,0.3,0.3], roof: [0.3,0.3,1], tailgate: [1,0.6,0], 'bumper-front': [1,1,0.2], 'bumper-rear': [0.6,1,0.2], grille: [0,0.9,0.9], 'fender-l': [0.6,0.2,1], 'fender-r': [0.6,0.2,1], 'door-front-l': [0.2,0.8,0.3], 'door-front-r': [0.2,0.8,0.3], 'door-rear-l': [1,0.4,0.8], 'door-rear-r': [1,0.4,0.8], 'quarter-l': [0.5,0.3,0.1], 'quarter-r': [0.5,0.3,0.1], 'sill-l': [0.1,0.1,0.5], 'sill-r': [0.1,0.1,0.5], 'mirror-l': [1,1,1], 'mirror-r': [1,1,1] }; colours[l] = doc.createMaterial(`DBG_${l}`).setBaseColorFactor([...(PAL[l] ?? [0.5,0.5,0.5]), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true) }
    for (const p of node.getMesh().listPrimitives()) p.setMaterial(colours[l])
  }
}

// ---- 4. simplify hidden detail; paint, glass and lamps keep their shape
const RATIOS = { Int_Cab: 0.15, INT_L: 0.2, INT_SH: 0.3, INT_N: 0.35, Int_L2: 0.3, A_Cab: 0.4, material_21: 0.35, Breaks: 0.4, tire: 0.5, material: 0.5, Light_Map: 0.6, Lamp_Front: 0.6, Lamp_Rear: 0.6 }
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  const name = prim.getMaterial()?.getName() ?? ''
  const ratio = RATIOS[name]
  if (ratio && prim.getIndices().getCount() / 3 > 300) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error: name === 'material' || name.startsWith('L') ? 0.0005 : 0.002, lockBorder: true })
}
await doc.transform(prune({ keepLeaves: false }))
console.log('triangles out:', triCount())
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
