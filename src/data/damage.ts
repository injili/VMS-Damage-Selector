export type DamageType = 'scuff' | 'dent' | 'scratch'

export type Damage = {
  id: string
  panel: number
  /** Marked spot on the car, in model coordinates. */
  point: [number, number, number]
  /** Surface normal at the marked spot, used to lay the X flat on the panel. */
  normal: [number, number, number]
  type: DamageType
  cost: string
  image: { url: string; name: string }
}

export const DAMAGE_TYPES: { id: DamageType; label: string; color: string }[] = [
  { id: 'scuff', label: 'Scuff', color: '#e5484d' },
  { id: 'dent', label: 'Dent', color: '#f2c200' },
  { id: 'scratch', label: 'Scratch', color: '#2f6fed' },
]

/** Marker colour before a damage type is chosen. */
export const UNSET_COLOR = '#4ade9a'

export function damageColor(type: DamageType | null | undefined) {
  return DAMAGE_TYPES.find((t) => t.id === type)?.color ?? UNSET_COLOR
}
