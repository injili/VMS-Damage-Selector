import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { prepareVehicle, type PreparedVehicle, type VehicleDefinition } from './vehicle'

/** Loads and prepares a vehicle's model (suspends until it is ready). */
export function useVehicle(def: VehicleDefinition): PreparedVehicle {
  const gltf = useGLTF(def.url, false, true)
  return useMemo(() => prepareVehicle(gltf.scene, def), [gltf.scene, def])
}
