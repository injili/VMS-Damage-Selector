import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Crossover: based on "Cadillac XT6 Luxury 2023 (free)" (public/models/crossover.glb).
 * The file was rebuilt offline: badges removed, the one-piece paint shell split
 * along the panel gaps modelled in it (so each panel follows the lines on the
 * body), every painted part named after its panel ("panel-hood", ...),
 * the grille split out as a panel and the four tyres split out ("tyre-fl", ...).
 */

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
  'sill-l': PANEL.sillL,
  'sill-r': PANEL.sillR,
  'mirror-l': PANEL.mirrorL,
  'mirror-r': PANEL.mirrorR,
}

const panelKey = (mesh: THREE.Mesh) => (mesh.name.startsWith('panel-') ? mesh.name.slice('panel-'.length).replace(/_\d+$/, '') : '')

export const crossover: VehicleDefinition = {
  id: 'crossover',
  url: `${import.meta.env.BASE_URL}models/crossover.glb`,
  credit: MODEL_CREDITS.crossover,
  length: 5.05,
  panelNames: { [PANEL.trunk]: 'Liftgate' },

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'Paint_Color')
  },

  tyres: (meshes) => meshes.filter((m) => m.name.startsWith('tyre-')),
}
