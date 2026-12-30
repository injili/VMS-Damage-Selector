import type { ThreeEvent } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'

const Z_AXIS = new THREE.Vector3(0, 0, 1)
const barGeometry = new THREE.BoxGeometry(1, 1, 1)
const hitGeometry = new THREE.CircleGeometry(0.6, 16)
const outlineMaterial = new THREE.MeshBasicMaterial({ color: '#121212', toneMapped: false })
const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })

type DamageMarkerProps = {
  point: [number, number, number]
  normal: [number, number, number]
  color: string
  size?: number
  dimmed?: boolean
  onClick?: () => void
}

/** A flat X laid on the car surface at the marked spot. */
export function DamageMarker({ point, normal, color, size = 0.11, dimmed = false, onClick }: DamageMarkerProps) {
  const { position, quaternion } = useMemo(() => {
    const n = new THREE.Vector3(...normal).normalize()
    return {
      position: new THREE.Vector3(...point).addScaledVector(n, 0.012),
      quaternion: new THREE.Quaternion().setFromUnitVectors(Z_AXIS, n),
    }
  }, [point, normal])

  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        toneMapped: false,
        transparent: dimmed,
        opacity: dimmed ? 0.55 : 1,
      }),
    [color, dimmed],
  )

  const thickness = size * 0.2
  const handlers = onClick
    ? {
        onClick: (e: ThreeEvent<MouseEvent>) => {
          e.stopPropagation()
          if (e.delta <= 6) onClick()
        },
        onPointerOver: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation()
          document.body.style.cursor = 'pointer'
        },
        onPointerMove: (e: ThreeEvent<PointerEvent>) => e.stopPropagation(),
        onPointerOut: () => {
          document.body.style.cursor = 'auto'
        },
      }
    : {}

  return (
    <group position={position} quaternion={quaternion}>
      {[Math.PI / 4, -Math.PI / 4].map((angle) => (
        <group key={angle} rotation={[0, 0, angle]}>
          <mesh
            geometry={barGeometry}
            material={outlineMaterial}
            scale={[size + thickness * 0.6, thickness * 1.6, 0.002]}
            position={[0, 0, -0.001]}
          />
          <mesh geometry={barGeometry} material={material} scale={[size, thickness, 0.003]} position={[0, 0, 0.001]} />
        </group>
      ))}
      <mesh geometry={hitGeometry} material={hitMaterial} scale={size * 1.4} {...handlers} />
    </group>
  )
}
