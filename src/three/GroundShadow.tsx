import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

type GroundShadowProps = {
  /** Car length (x) and width (z) in metres. */
  length: number
  width: number
  /** Tyre contact points. */
  wheels: THREE.Vector3[]
}

/** A soft shadow drawn once into a small texture: no per-frame shadow pass. */
export function GroundShadow({ length, width, wheels }: GroundShadowProps) {
  const size = useMemo<[number, number]>(() => [length * 1.75, width * 2.2], [length, width])

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    const blob = (x: number, z: number, rx: number, rz: number, alpha: number) => {
      const cx = (x / size[0] + 0.5) * canvas.width
      const cy = (z / size[1] + 0.5) * canvas.height
      const sx = (rx / size[0]) * canvas.width
      const sy = (rz / size[1]) * canvas.height
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(1, sy / sx)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, sx)
      g.addColorStop(0, `rgba(0,0,0,${alpha})`)
      g.addColorStop(0.55, `rgba(0,0,0,${alpha * 0.55})`)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(0, 0, sx, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
    blob(0, 0, length * 0.62, width * 0.72, 0.32) // overall footprint
    blob(0, 0, length * 0.48, width * 0.46, 0.3) // under the floor
    for (const w of wheels) blob(w.x, w.z, 0.38, 0.18, 0.55) // tyre contact
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [length, width, wheels, size])

  useEffect(() => () => texture.dispose(), [texture])

  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]} renderOrder={-1}>
      <planeGeometry args={size} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </mesh>
  )
}
