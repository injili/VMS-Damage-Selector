export type VehicleType = {
  id: string
  name: string
  alias?: string
  description: string
}

export const VEHICLE_TYPES: VehicleType[] = [
  { id: 'sedan', name: 'Sedan', alias: 'Saloon', description: '4 doors with a separate boot.' },
  { id: 'hatchback', name: 'Hatchback', description: 'The rear door lifts up and the boot opens into the cabin.' },
  { id: 'station-wagon', name: 'Station wagon', alias: 'Estate', description: 'A longer roof over a large cargo area.' },
  { id: 'coupe', name: 'Coupe', description: '2 doors and a sporty look.' },
  { id: 'convertible', name: 'Convertible', alias: 'Cabriolet', description: 'The roof folds down.' },
  { id: 'suv', name: 'SUV', description: 'Tall and rugged, often 4x4.' },
  { id: 'crossover', name: 'Crossover', description: 'Looks like an SUV but is built on a car platform.' },
  { id: 'mpv', name: 'MPV / Minivan', description: '6 to 8 seats, a family people carrier.' },
  { id: 'pickup', name: 'Pickup truck', description: 'An open cargo bed at the back.' },
]
