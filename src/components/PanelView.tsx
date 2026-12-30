import { OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { damageColor, type Damage, type DamageType } from '../data/damage'
import { DamageMarker } from '../three/DamageMarker'
import { VehicleModel, type PanelHit } from '../three/VehicleModel'
import { Stage } from '../three/Stage'
import { useVehicle } from '../three/useVehicle'
import type { VehicleDefinition } from '../three/vehicle'

const FOV = 30

type PanelViewProps = {
  def: VehicleDefinition
  panel: number
  spot: PanelHit | null
  type: DamageType | null
  /** Other damage already recorded on this panel, shown dimmed. */
  others: Damage[]
  onSpot: (hit: PanelHit) => void
}

/** Camera and car for the isolated view; needs the model, so it lives inside Suspense. */
function IsolatedScene({ def, panel, spot, type, others, onSpot }: PanelViewProps) {
  const vehicle = useVehicle(def)
  const view = useMemo(() => {
    const info = vehicle.panels.get(panel)
    const target = info?.center.clone() ?? new THREE.Vector3(0, 0.6, 0)
    const dir = info?.normal.clone() ?? new THREE.Vector3(1, 0.4, 1)
    // Panels facing straight up (roof, hood): tilt the view for perspective.
    if (dir.y > 0.85) dir.add(new THREE.Vector3(0.25, 0, 0.45))
    dir.normalize()
    const radius = info?.radius ?? 1
    const distance = Math.max(1.4, (radius / Math.tan(THREE.MathUtils.degToRad(FOV / 2))) * 1.05)
    const position = target.clone().addScaledVector(dir, distance)
    if (position.y < 0.3) position.y = 0.3
    return { target, position, distance }
  }, [vehicle, panel])

  return (
    <>
      <PerspectiveCamera makeDefault fov={FOV} near={0.05} far={50} position={view.position} />
      <VehicleModel def={def} isolate={panel} onPanelClick={onSpot} />
      {others.map((d) => (
        <DamageMarker key={d.id} point={d.point} normal={d.normal} color={damageColor(d.type)} size={0.08} dimmed />
      ))}
      {spot && (
        <DamageMarker
          point={spot.point.toArray() as [number, number, number]}
          normal={spot.normal.toArray() as [number, number, number]}
          color={damageColor(type)}
          size={0.1}
        />
      )}
      <OrbitControls
        target={view.target}
        enablePan={false}
        minDistance={view.distance * 0.45}
        maxDistance={view.distance * 1.6}
        maxPolarAngle={Math.PI / 2 - 0.06}
      />
    </>
  )
}

/** The isolated panel, solid, inside a see-through car for perspective. */
export function PanelView(props: PanelViewProps) {
  return (
    <Canvas
      key={props.panel}
      className="absolute! inset-0"
      frameloop="demand"
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
    >
      <Stage />
      <Suspense fallback={null}>
        <IsolatedScene {...props} />
      </Suspense>
    </Canvas>
  )
}
