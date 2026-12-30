import * as THREE from 'three'

/*
 * Material factories for the vehicles. Kept apart from the components so the
 * component files only export components (fast refresh).
 */

export function makePaint() {
  return new THREE.MeshPhysicalMaterial({
    // Smoke-silver metallic under a glossy clear coat.
    color: '#9a9ea4',
    metalness: 0.65,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.2,
  })
}

/** See-through material for the rest of the car while a panel is isolated. */
export function makeGhost() {
  return new THREE.MeshStandardMaterial({
    color: '#7d828a',
    roughness: 0.6,
    transparent: true,
    opacity: 0.12,
    depthWrite: false,
  })
}
