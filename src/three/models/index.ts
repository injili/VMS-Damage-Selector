import type { VehicleDefinition } from '../vehicle'
import { convertible } from './convertible'
import { coupe } from './coupe'
import { crossover } from './crossover'
import { hatchback } from './hatchback'
import { mpv } from './mpv'
import { pickup } from './pickup'
import { sedan } from './sedan'
import { stationWagon } from './stationWagon'
import { suv } from './suv'

/** Vehicle types that have a 3D model, keyed by the ids in src/data/vehicles.ts. */
export const VEHICLE_MODELS: Partial<Record<string, VehicleDefinition>> = {
  sedan,
  hatchback,
  'station-wagon': stationWagon,
  coupe,
  convertible,
  suv,
  crossover,
  mpv,
  pickup,
}
