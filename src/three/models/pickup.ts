import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Pickup truck: based on "Ford F-150 Raptor" (public/models/pickup.glb). The
 * file was rebuilt offline: engine, police equipment and badges removed (a
 * plain bar covers the grille lettering), lamps and glass given the shared
 * looks by the colour of their texture tiles, every painted part and trim
 * named after its panel along the body's own seams ("panel-hood", ...), the
 * tyres named ("tyre-fl", ..., the two spares in the bed "tyre-spare-1/2"),
 * and everything simplified (panel outlines kept).
 */

/** "panel-door-front-l" → panel id. The bed sides use the quarter-panel ids. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  grille: PANEL.grille,
  hood: PANEL.hood,
  tailgate: PANEL.trunk,
  roof: PANEL.roof,
  'rear-panel': PANEL.rearPanel,
  'load-bed': PANEL.loadBed,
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

export const pickup: VehicleDefinition = {
  id: 'pickup',
  url: `${import.meta.env.BASE_URL}models/pickup.glb`,
  credit: MODEL_CREDITS.pickup,
  /** Real length, tow hitch included. */
  length: 5.99,
  viewScale: 1.2,
  panelNames: {
    [PANEL.trunk]: 'Tailgate',
    [PANEL.quarterL]: 'Left bed side',
    [PANEL.quarterR]: 'Right bed side',
    [PANEL.rearPanel]: 'Cab back panel',
  },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'PANT_HUH')
  },

  tyres: (meshes) => meshes.filter((m) => m.name.startsWith('tyre-') && !m.name.startsWith('tyre-spare')),
  spareTyres: (meshes) => meshes.filter((m) => m.name.startsWith('tyre-spare')),

  tuneMaterials: (materials) => {
    for (const m of materials) m.side = THREE.DoubleSide
  },
}
