import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * MPV / minivan: based on "2006 Toyota Alphard" (public/models/mpv.glb). The
 * file models each body panel as its own part, so the panels follow the panel
 * gaps. It was rebuilt offline: badges, number plates and stickers removed,
 * every painted part named after its panel ("panel-hood", ...), the grille's
 * pieces gathered into one panel, the tyres named ("tyre-fl", ...) and the
 * remaining small parts merged per material.
 */

/** "panel-door-front-l" → panel id. The rear doors are sliding doors. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  grille: PANEL.grille,
  hood: PANEL.hood,
  tailgate: PANEL.trunk,
  roof: PANEL.roof,
  'rear-panel': PANEL.rearPanel,
  'fender-l': PANEL.fenderL,
  'fender-r': PANEL.fenderR,
  'door-front-l': PANEL.doorFL,
  'door-front-r': PANEL.doorFR,
  'door-rear-l': PANEL.doorRL,
  'door-rear-r': PANEL.doorRR,
  'quarter-l': PANEL.quarterL,
  'quarter-r': PANEL.quarterR,
  'mirror-l': PANEL.mirrorL,
  'mirror-r': PANEL.mirrorR,
}

const panelKey = (mesh: THREE.Mesh) => (mesh.name.startsWith('panel-') ? mesh.name.slice('panel-'.length).replace(/_\d+$/, '') : '')

export const mpv: VehicleDefinition = {
  id: 'mpv',
  url: `${import.meta.env.BASE_URL}models/mpv.glb`,
  credit: MODEL_CREDITS.mpv,
  length: 4.8,
  panelNames: {
    [PANEL.trunk]: 'Liftgate',
    [PANEL.doorRL]: 'Left sliding door',
    [PANEL.doorRR]: 'Right sliding door',
    [PANEL.rearPanel]: 'Rear corner panels',
  },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'Metallic')
  },

  tyres: (meshes) => meshes.filter((m) => m.name.startsWith('tyre-')),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
