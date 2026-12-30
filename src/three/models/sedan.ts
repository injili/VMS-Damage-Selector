import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Sedan: based on "BMW M3 Sedan 2013" (public/models/sedan.glb). The file was
 * rebuilt offline: badges, roundels and the number plate removed, lamps and
 * glass given the shared looks, the tyres gathered per wheel ("tyre-fl", ...),
 * every painted part named after its panel along its own panel gaps
 * ("panel-hood", ...; the body sides cut along the door outlines, the belt
 * line and the C-pillar; the dark glass roof made a body-colour roof panel),
 * the kidney grille named, and everything simplified (panel outlines kept).
 */

/** "panel-door-front-l" → panel id. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  grille: PANEL.grille,
  hood: PANEL.hood,
  trunk: PANEL.trunk,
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

export const sedan: VehicleDefinition = {
  id: 'sedan',
  url: `${import.meta.env.BASE_URL}models/sedan.glb`,
  credit: MODEL_CREDITS.sedan,
  length: 4.58,
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'body')
  },

  tyres: (meshes) => meshes.filter((m) => m.name.startsWith('tyre-')),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
