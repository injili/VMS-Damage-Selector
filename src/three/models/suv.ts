import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * SUV: based on "Dodge Durango 2005" (public/models/suv.glb). The file was
 * rebuilt offline: badges removed, each one-piece body side cut along its
 * modelled seams (door outlines, with the frames up to the roof line; the
 * rear doors round the wheel arch; the sills), and every painted part named
 * after its panel ("panel-hood", ...).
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

export const suv: VehicleDefinition = {
  id: 'suv',
  url: `${import.meta.env.BASE_URL}models/suv.glb`,
  credit: MODEL_CREDITS.suv,
  length: 5.1,
  panelNames: { [PANEL.trunk]: 'Liftgate' },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'Paint1Mtl')
  },

  tyres: (meshes) => meshes.filter((m) => materialName(m).startsWith('Tire1Mtl')),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
