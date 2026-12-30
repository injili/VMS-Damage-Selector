import { useThree, type ThreeEvent } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { UNSET_COLOR } from '../data/damage'
import { GroundShadow } from './GroundShadow'
import { createSharedUniforms, patchPanelMaterial, RENDER_MODE, setPanelState } from './panelMaterial'
import { makeGhost, makePaint } from './vehicleMaterials'
import { useVehicle } from './useVehicle'
import { NO_PANEL, type PartData, type PreparedVehicle, type VehicleDefinition } from './vehicle'

export type PanelHit = { panel: number; point: THREE.Vector3; normal: THREE.Vector3 }

type VehicleModelProps = {
  def: VehicleDefinition
  /** Panel to show alone; the rest of the car is drawn as a ghost. */
  isolate?: number | null
  /** Highlight a panel (mint tint). */
  hover?: number | null
  onPanelHover?: (panel: number | null) => void
  onPanelClick?: (hit: PanelHit) => void
  /** Called once the model has loaded and is on screen. */
  onReady?: () => void
}

const CLICK_TOLERANCE_PX = 6

/**
 * One copy of the car for one canvas. Geometry is shared with the template;
 * materials are this instance's own so hover and isolation stay independent.
 */
function buildInstance(vehicle: PreparedVehicle, isolate: number | null) {
  const isolating = isolate !== null
  const shared = createSharedUniforms(UNSET_COLOR)
  const root = vehicle.template.clone(true)
  const owned: THREE.Material[] = []
  const own = <T extends THREE.Material>(m: T) => {
    owned.push(m)
    return m
  }
  const solidMode = isolating ? RENDER_MODE.isolatedOnly : RENDER_MODE.all
  const paint = own(patchPanelMaterial(makePaint(), shared, solidMode))
  if (vehicle.def.doubleSided) paint.side = THREE.DoubleSide
  const ghost = own(makeGhost())
  const ghostPanels = own(patchPanelMaterial(makeGhost(), shared, RENDER_MODE.othersOnly))
  const patched = new Map<THREE.Material, THREE.Material>()
  const solidFor = (original: THREE.Material) => {
    let m = patched.get(original)
    if (!m) {
      m = own(patchPanelMaterial(original.clone(), shared, solidMode))
      patched.set(original, m)
    }
    return m
  }

  /** Meshes the pointer can hit. Non-panel parts (glass, lamps, wheels) block clicks. */
  const pickable: THREE.Mesh[] = []

  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const data = mesh.userData.vehicle as PartData
    const original = mesh.material as THREE.Material
    const solid = data.paint ? paint : solidFor(original)

    if (!isolating) {
      if (data.panels.length) mesh.material = solid
      pickable.push(mesh)
      return
    }
    if (isolate === null || !data.panels.includes(isolate)) {
      mesh.material = ghost
      return
    }
    mesh.material = solid
    pickable.push(mesh)
    if (data.panels.length > 1) {
      // The body shell holds several panels: draw the others see-through.
      const copy = new THREE.Mesh(mesh.geometry, ghostPanels)
      copy.renderOrder = 1
      mesh.add(copy)
    }
  })

  return { root, shared, pickable, owned }
}

export function VehicleModel({ def, isolate = null, hover = null, onPanelHover, onPanelClick, onReady }: VehicleModelProps) {
  const vehicle = useVehicle(def)
  const instance = useMemo(() => buildInstance(vehicle, isolate), [vehicle, isolate])
  const invalidate = useThree((s) => s.invalidate)
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const isolating = isolate !== null

  useEffect(() => () => instance.owned.forEach((m) => m.dispose()), [instance])

  useEffect(() => {
    setPanelState(instance.shared, hover, isolate)
    invalidate()
  }, [instance, hover, isolate, invalidate])

  /** First selectable panel under the pointer, or null if something else is in front. */
  const pick = (e: ThreeEvent<PointerEvent | MouseEvent>): PanelHit | null => {
    raycaster.set(e.ray.origin, e.ray.direction)
    for (const hit of raycaster.intersectObjects(instance.pickable, false)) {
      if (!hit.face) continue
      const mesh = hit.object as THREE.Mesh
      const panel = mesh.geometry.getAttribute('aPanel').getX(hit.face.a)
      if (panel === NO_PANEL) {
        if (isolating) continue
        return null // glass, lamps, wheels: not selectable, and they block what is behind
      }
      if (isolating && panel !== isolate) continue
      const normal = hit.face.normal.clone().transformDirection(mesh.matrixWorld)
      if (normal.dot(e.ray.direction) > 0) normal.negate()
      return { panel, point: hit.point.clone(), normal }
    }
    return null
  }

  const setCursor = (value: string) => {
    document.body.style.cursor = value
  }

  const handleMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    const hit = pick(e)
    setCursor(hit ? (isolating ? 'crosshair' : 'pointer') : 'auto')
    onPanelHover?.(hit ? hit.panel : null)
  }

  const handleOut = () => {
    setCursor('auto')
    onPanelHover?.(null)
  }

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > CLICK_TOLERANCE_PX) return // it was a drag to rotate
    const hit = pick(e)
    if (hit) onPanelClick?.(hit)
  }

  useEffect(() => () => setCursor('auto'), [])

  // Runs once the model has loaded (this component suspends until then).
  useEffect(() => {
    onReady?.()
  }, [onReady])

  return (
    <group>
      <primitive object={instance.root} onPointerMove={handleMove} onPointerOut={handleOut} onClick={handleClick} />
      {!isolating && <GroundShadow length={vehicle.size.x} width={vehicle.size.z} wheels={vehicle.wheels} />}
    </group>
  )
}
