import * as THREE from 'three'
import type { ModelCredit } from '../data/credits'

export type { ModelCredit }

/*
 * Shared machinery for the 3D vehicles. Each vehicle is a glTF file plus a
 * VehicleDefinition (see ./models) that says how its parts map to panels.
 * After preparation every car is oriented the same way:
 *   +X is the front, +Y is up, +Z is the car's right side, wheels on y = 0.
 */

/** Panel ids shared by all vehicles; names can differ per vehicle (see panelName). */
export const PANEL = {
  frontBumper: 0,
  hood: 1,
  fenderL: 2,
  fenderR: 3,
  doorFL: 4,
  doorFR: 5,
  doorRL: 6,
  doorRR: 7,
  quarterL: 8,
  quarterR: 9,
  trunk: 10,
  rearBumper: 11,
  roof: 12,
  sillL: 13,
  sillR: 14,
  grille: 15,
  mirrorL: 16,
  mirrorR: 17,
  rearPanel: 18,
  windscreenFrame: 19,
  /** A pickup's cargo bed: its floor and front wall (the bed sides use the quarter ids). */
  loadBed: 20,
} as const

const DEFAULT_PANEL_NAMES: Record<number, string> = {
  [PANEL.frontBumper]: 'Front bumper',
  [PANEL.hood]: 'Hood',
  [PANEL.fenderL]: 'Front left fender',
  [PANEL.fenderR]: 'Front right fender',
  [PANEL.doorFL]: 'Front left door',
  [PANEL.doorFR]: 'Front right door',
  [PANEL.doorRL]: 'Rear left door',
  [PANEL.doorRR]: 'Rear right door',
  [PANEL.quarterL]: 'Rear left quarter panel',
  [PANEL.quarterR]: 'Rear right quarter panel',
  [PANEL.trunk]: 'Trunk lid',
  [PANEL.rearBumper]: 'Rear bumper',
  [PANEL.roof]: 'Roof & pillars',
  [PANEL.sillL]: 'Left sill',
  [PANEL.sillR]: 'Right sill',
  [PANEL.grille]: 'Front grille',
  [PANEL.mirrorL]: 'Left mirror',
  [PANEL.mirrorR]: 'Right mirror',
  [PANEL.rearPanel]: 'Rear panel',
  [PANEL.windscreenFrame]: 'Windscreen frame',
  [PANEL.loadBed]: 'Load bed',
}

/** Marks parts that are not panels (glass, lamps, wheels, interior). */
export const NO_PANEL = 255

export type Side = 'L' | 'R'
export const sideOf = (z: number): Side => (z < 0 ? 'L' : 'R')
export const bySide = (side: Side, left: number, right: number) => (side === 'L' ? left : right)


export type VehicleDefinition = {
  id: string
  url: string
  credit: ModelCredit
  /** Real length in metres; the model is scaled to it (omit if the file is already in metres). */
  length?: number
  /** Camera distance on the inspect page relative to the default (default 1); larger vehicles use more. */
  viewScale?: number
  /** Panel names that differ from the defaults (e.g. "Tailgate" for a hatchback). */
  panelNames?: Partial<Record<number, string>>
  /** Optional geometry clean-up before anything else (e.g. rebuild normals). */
  prepareGeometry?: (meshes: THREE.Mesh[]) => void
  /** A point at the front and one at the rear of the car, in world space. */
  ends: (meshes: THREE.Mesh[]) => { front: THREE.Vector3; rear: THREE.Vector3 }
  /** Tags every mesh with its panels. Runs once the car is oriented, scaled and grounded. */
  assignPanels: (meshes: THREE.Mesh[], bounds: THREE.Box3) => void
  /** The tyre objects, for the ground shadow. */
  tyres: (meshes: THREE.Mesh[]) => THREE.Object3D[]
  /** Spare tyres carried on the vehicle: wheels drawn black like the others, but no ground contact. */
  spareTyres?: (meshes: THREE.Mesh[]) => THREE.Object3D[]
  /**
   * Draw both sides of every surface. For models whose stored normals point
   * inwards in places: with winding matched to the normals, both sides shade correctly.
   */
  doubleSided?: boolean
  /** Optional material tweaks (lamps glowing, etc.). */
  tuneMaterials?: (materials: THREE.Material[]) => void
}

export function panelName(def: VehicleDefinition, id: number) {
  return def.panelNames?.[id] ?? DEFAULT_PANEL_NAMES[id] ?? 'Panel'
}

export type PanelInfo = { center: THREE.Vector3; normal: THREE.Vector3; radius: number }

/** Per-mesh data stored in userData.vehicle (it survives clone()). */
export type PartData = { panels: number[]; paint: boolean }

export type PreparedVehicle = {
  def: VehicleDefinition
  /** Oriented model; clone it per canvas (geometry is shared). */
  template: THREE.Group
  panels: Map<number, PanelInfo>
  size: THREE.Vector3
  /** Tyre contact points, for the ground shadow. */
  wheels: THREE.Vector3[]
}

// ---------------------------------------------------------------- helpers

export function meshesOf(root: THREE.Object3D) {
  const out: THREE.Mesh[] = []
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh)
  })
  return out
}

export const materialName = (mesh: THREE.Mesh) => (Array.isArray(mesh.material) ? '' : mesh.material.name)

export function boxOf(list: THREE.Object3D[]) {
  const box = new THREE.Box3()
  for (const o of list) box.expandByObject(o)
  return box
}

/** Calls back with each triangle's world-space corners, centroid, normal and vertex indices. */
export function forEachTriangle(
  mesh: THREE.Mesh,
  cb: (centroid: THREE.Vector3, normal: THREE.Vector3, area: number, indices: [number, number, number]) => void,
) {
  const pos = mesh.geometry.getAttribute('position')
  const index = mesh.geometry.getIndex()
  const count = index ? index.count : pos.count
  const tri = new THREE.Triangle()
  const centroid = new THREE.Vector3()
  const normal = new THREE.Vector3()
  for (let t = 0; t < count; t += 3) {
    const ia = index ? index.getX(t) : t
    const ib = index ? index.getX(t + 1) : t + 1
    const ic = index ? index.getX(t + 2) : t + 2
    tri.a.fromBufferAttribute(pos, ia).applyMatrix4(mesh.matrixWorld)
    tri.b.fromBufferAttribute(pos, ib).applyMatrix4(mesh.matrixWorld)
    tri.c.fromBufferAttribute(pos, ic).applyMatrix4(mesh.matrixWorld)
    tri.getMidpoint(centroid)
    tri.getNormal(normal)
    cb(centroid, normal, tri.getArea(), [ia, ib, ic])
  }
}

function setPartData(mesh: THREE.Mesh, data: PartData) {
  mesh.userData.vehicle = data
}

/** The whole mesh is one panel (or none). */
export function tagWhole(mesh: THREE.Mesh, panel: number, paint: boolean) {
  const ids = new Float32Array(mesh.geometry.getAttribute('position').count).fill(panel)
  mesh.geometry.setAttribute('aPanel', new THREE.BufferAttribute(ids, 1))
  setPartData(mesh, { panels: panel === NO_PANEL ? [] : [panel], paint })
}

/** Each triangle gets its own panel; vertices are unshared first if needed. */
export function tagTriangles(
  mesh: THREE.Mesh,
  paint: boolean,
  classify: (centroid: THREE.Vector3, normal: THREE.Vector3) => number,
) {
  if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed()
  const ids = new Float32Array(mesh.geometry.getAttribute('position').count)
  const found = new Set<number>()
  forEachTriangle(mesh, (c, n, _area, [ia, ib, ic]) => {
    const id = classify(c, n)
    ids[ia] = ids[ib] = ids[ic] = id
    if (id !== NO_PANEL) found.add(id)
  })
  mesh.geometry.setAttribute('aPanel', new THREE.BufferAttribute(ids, 1))
  setPartData(mesh, { panels: [...found], paint })
}

// ------------------------------------------------------------ preparation

const cache = new WeakMap<THREE.Object3D, PreparedVehicle>()

/** Orients, scales and grounds the loaded model, then tags every mesh. Runs once per model. */
export function prepareVehicle(scene: THREE.Object3D, def: VehicleDefinition): PreparedVehicle {
  const cached = cache.get(scene)
  if (cached) return cached

  const template = new THREE.Group()
  template.add(scene)
  template.updateMatrixWorld(true)
  def.prepareGeometry?.(meshesOf(template))

  // Nose along +X, real size, wheels on the ground, centred.
  const { front, rear } = def.ends(meshesOf(template))
  template.rotation.y = Math.atan2(front.z - rear.z, front.x - rear.x)
  template.updateMatrixWorld(true)
  // Precise bounds (from the vertices): a rotated part's box reaches past the part itself, which
  // would lift the car off the ground (a tilted wheel's box corners sit below its tyre).
  const bounds = new THREE.Box3().setFromObject(template, true)
  if (def.length) template.scale.setScalar(def.length / bounds.getSize(new THREE.Vector3()).x)
  template.updateMatrixWorld(true)
  bounds.setFromObject(template, true)
  const center = bounds.getCenter(new THREE.Vector3())
  template.position.set(-center.x, -bounds.min.y, -center.z)
  template.updateMatrixWorld(true)
  bounds.setFromObject(template, true)

  const all = meshesOf(template)
  def.assignPanels(all, bounds)
  for (const mesh of all) if (!mesh.userData.vehicle) tagWhole(mesh, NO_PANEL, false)

  // Panel centre, facing and size: frames the isolated view of each panel.
  const acc = new Map<number, { center: THREE.Vector3; normal: THREE.Vector3; area: number; box: THREE.Box3 }>()
  const outward = new THREE.Vector3()
  for (const mesh of all) {
    const data = mesh.userData.vehicle as PartData
    if (!data.panels.length) continue
    const ids = mesh.geometry.getAttribute('aPanel')
    forEachTriangle(mesh, (c, n, area, [ia]) => {
      const id = ids.getX(ia)
      if (id === NO_PANEL || area < 1e-9) return
      let e = acc.get(id)
      if (!e) {
        e = { center: new THREE.Vector3(), normal: new THREE.Vector3(), area: 0, box: new THREE.Box3() }
        acc.set(id, e)
      }
      e.center.addScaledVector(c, area)
      // Only outward-facing triangles describe where to look from.
      outward.copy(c).setY(0)
      if (n.dot(outward) > 0 || n.y > 0.5) e.normal.addScaledVector(n, area)
      e.area += area
      e.box.expandByPoint(c)
    })
  }
  const panels = new Map<number, PanelInfo>()
  for (const [id, e] of acc) {
    panels.set(id, {
      center: e.center.divideScalar(e.area),
      normal: e.normal.lengthSq() > 0 ? e.normal.normalize() : new THREE.Vector3(0, 1, 0),
      radius: Math.max(0.25, e.box.getSize(new THREE.Vector3()).length() / 2),
    })
  }

  const tyres = def.tyres(all)
  const wheels = tyres.map((o) => new THREE.Box3().setFromObject(o, true).getCenter(new THREE.Vector3()).setY(0))
  blackenRims(all, [...tyres, ...(def.spareTyres?.(all) ?? [])], bounds)

  const materials = new Set<THREE.Material>()
  for (const mesh of all) if (!Array.isArray(mesh.material)) materials.add(mesh.material)
  def.tuneMaterials?.([...materials])
  for (const m of materials) applyLook(m)

  const result: PreparedVehicle = { def, template, panels, size: bounds.getSize(new THREE.Vector3()), wheels }
  cache.set(scene, result)
  return result
}

/*
 * Shared looks for lamps and glass, so every vehicle matches. The model files
 * name those materials "look-<kind>" (see each model's offline build).
 * Lamps glow past the tone mapper so they read as lit.
 */
type Look = { color: string; emissive?: string; intensity?: number; opacity?: number }
const LOOKS: Record<string, Look> = {
  'look-head': { color: '#fff6e8', emissive: '#fff1d6', intensity: 1.3 },
  'look-blinker': { color: '#2a0c00', emissive: '#ff4d00', intensity: 1.1 },
  'look-tail': { color: '#260003', emissive: '#ff0718', intensity: 0.95 },
  /** Clear covers over the lamps. */
  'look-lens': { color: '#ffffff', opacity: 0.12 },
  /** Tinted windows. */
  'look-window': { color: '#0b0e12', opacity: 0.6 },
}

/** Gloss black for every vehicle's rims. */
const RIM = new THREE.MeshStandardMaterial({ name: 'look-rim', color: '#0c0d0e', metalness: 0.35, roughness: 0.42, side: THREE.DoubleSide })

/**
 * Tyres in plain matte black: their colour textures carry light sidewall marks and lettering.
 * The tread's surface detail (normal and roughness maps) stays.
 */
function blackenTyres(tyres: THREE.Object3D[]) {
  const done = new Map<THREE.Material, THREE.Material>()
  for (const tyre of tyres) {
    tyre.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh || Array.isArray(mesh.material)) return
      let black = done.get(mesh.material)
      if (!black) {
        const m = mesh.material.clone() as THREE.MeshStandardMaterial
        if (m.color) {
          m.map = null
          m.emissiveMap = null
          m.color.set('#141516')
          m.metalness = 0
          m.roughness = 0.85
        }
        black = m
        done.set(mesh.material, black)
      }
      mesh.material = black
    })
  }
}

/** Smallest distance of the tyre's vertices from its axle (the hole the rim sits in). */
function innerRadius(tyre: THREE.Object3D, center: THREE.Vector3) {
  let inner = Infinity
  const v = new THREE.Vector3()
  tyre.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const pos = mesh.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      inner = Math.min(inner, Math.hypot(v.x - center.x, v.y - center.y))
    }
  })
  return inner
}

/**
 * Black wheels on every vehicle. The model files keep rims in meshes shared with other parts
 * of the same material, so the rims are found by place: every triangle of a non-panel,
 * non-tyre part that lies inside a tyre (out to the tyre's inner edge, across its width) moves
 * into a child mesh drawn in RIM. That takes the whole rim, lip included, and the brake discs,
 * calipers and hub behind the spokes.
 */
function blackenRims(meshes: THREE.Mesh[], tyres: THREE.Object3D[], bounds: THREE.Box3) {
  const wheels = tyres
    .map((o) => ({ o, b: new THREE.Box3().setFromObject(o, true) }))
    // A tyre part spanning several wheels cannot describe one of them.
    .filter(({ b }) => b.max.x - b.min.x < (bounds.max.x - bounds.min.x) / 3)
    .map(({ o, b }) => {
      const center = b.getCenter(new THREE.Vector3())
      const outer = (b.max.y - b.min.y) / 2
      // Out past the tyre's inner edge (rim lips run up to ~10% of the radius under the bead);
      // never less than 80% of the tyre's radius, never past the tyre itself.
      const radius = Math.min(outer * 0.98, Math.max(outer * 0.8, innerRadius(o, center) + outer * 0.1))
      // Outboard of the tyre part only the rim face lies within its radius (some tyre parts are just
      // the tread band), so the range reaches past the tyre's outer side.
      const out = Math.max(0.06, (b.max.z - b.min.z) * 0.6)
      return {
        center,
        radius,
        z0: center.z < 0 ? b.min.z - out : b.min.z,
        z1: center.z < 0 ? b.max.z : b.max.z + out,
      }
    })
  if (!wheels.length) return
  const tyreSet = new Set(tyres)
  blackenTyres(tyres)
  const inRim = (c: THREE.Vector3) =>
    wheels.some((w) => c.z > w.z0 && c.z < w.z1 && Math.hypot(c.x - w.center.x, c.y - w.center.y) < w.radius)

  for (const mesh of meshes) {
    const data = mesh.userData.vehicle as PartData
    if (data.paint || data.panels.length || tyreSet.has(mesh) || Array.isArray(mesh.material) || mesh.material.name.startsWith('look-')) continue
    const rim: number[] = []
    const rest: number[] = []
    forEachTriangle(mesh, (c, _n, _area, tri) => (inRim(c) ? rim : rest).push(...tri))
    if (!rim.length) continue
    // New geometries over the same vertex data, with their own triangle lists (the original
    // geometry may be shared with other wheels, so it is left alone).
    const withTriangles = (list: number[]) => {
      const g = new THREE.BufferGeometry()
      for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) g.setAttribute(name, attribute)
      g.setIndex(list)
      return g
    }
    mesh.geometry = withTriangles(rest)
    const child = new THREE.Mesh(withTriangles(rim), RIM)
    child.name = `${mesh.name}-rim`
    tagWhole(child, NO_PANEL, false)
    mesh.add(child)
  }
}

function applyLook(material: THREE.Material) {
  const look = LOOKS[material.name]
  const m = material as THREE.MeshStandardMaterial
  if (!look || !m.color) return
  m.map = null
  m.emissiveMap = null
  m.alphaMap = null
  m.color.set(look.color)
  m.metalness = 0
  m.roughness = 0.05
  m.side = THREE.DoubleSide
  if (look.emissive) {
    m.emissive.set(look.emissive)
    m.emissiveIntensity = look.intensity ?? 1
    m.toneMapped = false
    m.transparent = false
    m.opacity = 1
  } else {
    m.emissive.set('#000000')
    m.transparent = true
    m.opacity = look.opacity ?? 1
    m.depthWrite = false
  }
  m.needsUpdate = true
}
