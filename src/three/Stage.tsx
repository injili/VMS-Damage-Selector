import { Environment, Lightformer } from '@react-three/drei'

/**
 * Studio lighting. The environment map is rendered once from a few
 * light panels (no HDR download), which gives the paint its reflections.
 */
export function Stage() {
  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[4, 6, 3]} intensity={1.6} />
      <directionalLight position={[-5, 3, -4]} intensity={0.5} />

      <Environment resolution={256} frames={1}>
        <color attach="background" args={['#b9b8b3']} />
        <Lightformer form="rect" intensity={2.4} position={[0, 6, 0]} rotation-x={Math.PI / 2} scale={[12, 5, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[-6, 1.6, 0]} rotation-y={Math.PI / 2} scale={[12, 1.1, 1]} />
        <Lightformer form="rect" intensity={1.6} position={[6, 1.6, 0]} rotation-y={-Math.PI / 2} scale={[12, 1.1, 1]} />
        <Lightformer form="rect" intensity={1.1} position={[0, 2.2, 7]} rotation-y={Math.PI} scale={[12, 1, 1]} />
        <Lightformer form="rect" intensity={1.1} position={[0, 2.2, -7]} scale={[12, 1, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#2a2a2a" position={[0, -3, 0]} rotation-x={-Math.PI / 2} scale={[14, 14, 1]} />
      </Environment>
    </>
  )
}
