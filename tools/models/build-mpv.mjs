// Builds public/models/mpv.glb from "2006 Toyota Alphard" by Jean-llace cars:
//  1. removes the badges (Toyota emblems front and rear, wheel-cap logos, ALPHARD / V / V6 lettering),
//     the number plates and the stickers
//  2. names every painted part after its panel. The file models each body panel as its own part,
//     so the panels follow the panel gaps without any cutting.
//  3. names the tyres (for the ground shadow) and gathers the grille's pieces into one panel
//  4. merges the hundreds of small unnamed parts per material, resizes textures, compresses
// Car axes for the boxes below: X forward, Y up, Z to the car's right (the file has the nose along +z).
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, flatten, join, meshopt, prune, textureCompress, weld } from '@gltf-transform/functions'
import { MeshoptEncoder } from 'meshoptimizer'
import sharp from 'sharp'

const [input, output] = process.argv.slice(2)
const DEBUG = !!process.env.DEBUG
await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
const doc = await io.read(input)
const root = doc.getRoot()
const meshNodes = () => root.listNodes().filter((n) => n.getMesh())
const byName = new Map(meshNodes().map((n) => [n.getName(), n]))
const node = (name) => {
  const n = byName.get(name)
  if (!n) throw new Error(`no node ${name}`)
  return n
}
const triCount = () => meshNodes().reduce((s, n) => s + n.getMesh().listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0)
console.log('triangles in:', triCount(), 'mesh nodes:', meshNodes().length)

/** World box of a node in car axes. */
function boxOf(n) {
  const M = n.getWorldMatrix()
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (const p of n.getMesh().listPrimitives()) {
    const pos = p.getAttribute('POSITION')
    for (let i = 0; i < pos.getCount(); i++) {
      const v = pos.getElement(i, [])
      const w = [0, 1, 2].map((r) => M[r] * v[0] + M[4 + r] * v[1] + M[8 + r] * v[2] + M[12 + r])
      const c = [w[2], w[1], -w[0]]
      for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], c[d]); hi[d] = Math.max(hi[d], c[d]) }
    }
  }
  return { lo, hi }
}
const matOf = (n) => n.getMesh().listPrimitives()[0]?.getMaterial()?.getName() ?? ''

// ---- 1. badges, plates, stickers
const REMOVE = {
  'front emblem': ['Object_638', 'Object_642', 'Object_644', 'Object_726'],
  'rear emblem': ['Object_196'],
  'ALPHARD and V lettering': ['Object_110', 'Object_84', 'Object_106'],
  'V6 lettering': ['Object_114'],
  'wheel-cap logos': ['Object_764', 'Object_1088', 'Object_1092', 'Object_1102'],
  'front plate': ['Object_408', 'Object_410', 'Object_414'],
  'rear plate': ['Object_226', 'Object_228', 'Object_234', 'Object_236'],
  'stickers (rear window, bumper)': ['Object_214', 'Object_218', 'Object_220', 'Object_212'],
}
for (const [what, names] of Object.entries(REMOVE)) {
  let tris = 0
  for (const name of names) {
    const n = node(name)
    for (const p of n.getMesh().listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3
    n.dispose()
  }
  console.log(`removed ${what}: ${tris} triangles`)
}

// ---- 2. paint parts → panels (names from the file; l/r is the car's left/right)
const PAINT = {
  Object_396: 'bumper-front',
  Object_596: 'hood',
  Object_656: 'grille', // painted grille panel behind the bars
  Object_598: 'fender-l', Object_134: 'fender-r',
  Object_604: 'fender-l', Object_16: 'fender-r', // arch lips behind the front wheels
  Object_194: 'door-front-l', Object_750: 'door-front-r',
  Object_760: 'door-front-l', Object_740: 'door-front-r', // door-mounted side skirts
  Object_608: 'door-rear-l', Object_328: 'door-rear-r', // sliding doors
  Object_126: 'door-rear-l', Object_320: 'door-rear-r', // their side skirts
  Object_620: 'quarter-l', Object_628: 'quarter-r',
  Object_622: 'quarter-l', Object_630: 'quarter-r', // arch lips ahead of the rear wheels
  Object_326: 'rear-panel', // the corners under the tail lamps
  Object_316: 'bumper-rear',
  Object_210: 'tailgate', Object_200: 'tailgate', // liftgate and its spoiler
  Object_290: 'roof',
  Object_618: 'roof', Object_626: 'roof', // windscreen pillars and roof rails over the front doors
  Object_500: 'roof', Object_502: 'roof', // aerial base on the left windscreen pillar
  Object_198: 'mirror-l', Object_746: 'mirror-r',
}
for (const [name, label] of Object.entries(PAINT)) {
  const n = node(name)
  if (matOf(n) !== 'Metallic') throw new Error(`${name} is not paint`)
  n.setName(`panel-${label}`); n.getMesh().setName(`panel-${label}`)
}
const unnamedPaint = meshNodes().filter((n) => matOf(n) === 'Metallic' && !n.getName().startsWith('panel-'))
if (unnamedPaint.length) throw new Error(`paint parts without a panel: ${unnamedPaint.map((n) => n.getName())}`)

// ---- 3. tyres and grille
for (const n of meshNodes().filter((n) => matOf(n) === 'tyre1')) {
  const { lo, hi } = boxOf(n)
  const name = `tyre-${(lo[0] + hi[0]) / 2 > 0 ? 'f' : 'r'}${(lo[2] + hi[2]) / 2 < 0 ? 'l' : 'r'}`
  n.setName(name); n.getMesh().setName(name)
}
// The grille's bars and frame: every trim part wholly inside the grille opening.
const GRILLE = [[1.38, 0.44, -0.345], [1.52, 0.67, 0.345]]
let grilleParts = 0
for (const n of meshNodes()) {
  if (n.getName().startsWith('panel-')) continue
  const { lo, hi } = boxOf(n)
  if ([0, 1, 2].every((d) => lo[d] >= GRILLE[0][d] && hi[d] <= GRILLE[1][d])) { n.setName('panel-grille'); n.getMesh().setName('panel-grille'); grilleParts++ }
}
console.log('grille trim parts:', grilleParts)

if (DEBUG) {
  const rnd = (s) => { const x = Math.sin(s * 99.13) * 43758.5; return x - Math.floor(x) }
  const mats = {}
  for (const n of meshNodes()) {
    const name = n.getName()
    if (!name.startsWith('panel-') || matOf(n) !== 'Metallic') continue
    const k = Object.keys(mats).length + 1
    mats[name] ??= doc.createMaterial(`DBG_${name}`).setBaseColorFactor([0.25 + 0.75 * rnd(k), 0.25 + 0.75 * rnd(k + 5), 0.25 + 0.75 * rnd(k + 11), 1]).setRoughnessFactor(0.6).setMetallicFactor(0).setDoubleSided(true)
    for (const p of n.getMesh().listPrimitives()) p.setMaterial(mats[name])
  }
}

// ---- 4. merge the rest: keep panel and tyre parts separate (named), join everything else per material
await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MATERIAL, PropertyType.TEXTURE] }), flatten())
const keep = (name) => name.startsWith('panel-') || name.startsWith('tyre-')
for (const n of meshNodes()) if (!keep(n.getName())) { n.setName(''); n.getMesh().setName('') }
await doc.transform(join({ keepNamed: true }), weld(), prune({ keepLeaves: false }))
console.log('triangles out:', triCount(), 'mesh nodes:', meshNodes().length)
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
)
doc.createExtension(EXTMeshoptCompression).setRequired(true)
await io.write(output, doc)
