import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Station wagon: based on "2020 Volvo V60 T8 Polestar Engineered"
 * (public/models/station-wagon.glb). The file was rebuilt offline: engine and
 * badges removed, hidden detail simplified, black-finished areas kept black,
 * and the body parts named after their panels ("panel-hood", ...).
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

export const stationWagon: VehicleDefinition = {
  id: 'station-wagon',
  url: `${import.meta.env.BASE_URL}models/station-wagon.glb`,
  credit: MODEL_CREDITS['station-wagon'],
  /** Real length; the file uses arbitrary units. */
  length: 4.761,
  panelNames: { [PANEL.trunk]: 'Tailgate' },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'tailgate')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'CarPaint')
  },

  tyres: (meshes) => meshes.filter((m) => materialName(m) === 'tire'),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
