import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Hatchback: based on "2022 Audi RS3 Hatchback" (public/models/hatchback.glb).
 * The file was rebuilt offline: badges, engine and number plate removed, the
 * authored smooth normals kept, and the body paint and end trims split into
 * parts named after their panels ("panel-hood", "panel-door-front-l", ...)
 * along the body's own lines: the modelled seams around the hood, tailgate,
 * door openings and sills, and the top edges of the two bumper covers.
 */

const has = (mesh: THREE.Mesh, text: string) => materialName(mesh).includes(text)
const panelKey = (mesh: THREE.Mesh) => (mesh.name.startsWith('panel-') ? mesh.name.slice('panel-'.length).replace(/_\d+$/, '') : '')

/** "panel-door-front-l" → panel id. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  grille: PANEL.grille,
  hood: PANEL.hood,
  tailgate: PANEL.trunk,
  roof: PANEL.roof,
  'fender-l': PANEL.fenderL,
  'fender-r': PANEL.fenderR,
  'door-front-l': PANEL.doorFL,
  'door-front-r': PANEL.doorFR,
  'door-rear-l': PANEL.doorRL,
  'door-rear-r': PANEL.doorRR,
  'quarter-l': PANEL.quarterL,
  'quarter-r': PANEL.quarterR,
  'rear-panel': PANEL.rearPanel,
  'sill-l': PANEL.sillL,
  'sill-r': PANEL.sillR,
}

export const hatchback: VehicleDefinition = {
  id: 'hatchback',
  url: `${import.meta.env.BASE_URL}models/hatchback.glb`,
  credit: MODEL_CREDITS.hatchback,
  /** Real length; the file uses arbitrary units. */
  length: 4.389,
  panelNames: { [PANEL.trunk]: 'Tailgate' },
  /** Some of the model's normals point inwards; draw both sides so no surface goes missing. */
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, has(mesh, 'Tango_Red'))
  },

  tyres: (meshes) => meshes.filter((m) => has(m, 'Tires')),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
