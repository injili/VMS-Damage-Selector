import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Coupe: based on "BMW 1 Coupé" (public/models/coupe.glb). The file was
 * rebuilt offline: logos removed, the one-piece body shell cut along its
 * seams, and every painted part named after its panel ("panel-hood", ...).
 */

/** "panel-door-l" → panel id. A coupe has one door a side: they use the front-door ids. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  grille: PANEL.grille,
  hood: PANEL.hood,
  trunk: PANEL.trunk,
  roof: PANEL.roof,
  'fender-l': PANEL.fenderL,
  'fender-r': PANEL.fenderR,
  'door-l': PANEL.doorFL,
  'door-r': PANEL.doorFR,
  'quarter-l': PANEL.quarterL,
  'quarter-r': PANEL.quarterR,
  'sill-l': PANEL.sillL,
  'sill-r': PANEL.sillR,
  'mirror-l': PANEL.mirrorL,
  'mirror-r': PANEL.mirrorR,
  'rear-panel': PANEL.rearPanel,
}

const panelKey = (mesh: THREE.Mesh) => (mesh.name.startsWith('panel-') ? mesh.name.slice('panel-'.length).replace(/_\d+$/, '') : '')

export const coupe: VehicleDefinition = {
  id: 'coupe',
  url: `${import.meta.env.BASE_URL}models/coupe.glb`,
  credit: MODEL_CREDITS.coupe,
  length: 4.36,
  panelNames: { [PANEL.doorFL]: 'Left door', [PANEL.doorFR]: 'Right door' },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh) === 'LIVREA')
  },

  tyres: (meshes) => meshes.filter((m) => materialName(m) === 'RT_Battistrada'),

  tuneMaterials: (materials) => {
    for (const m of materials) {
      m.side = THREE.DoubleSide
      const mat = m as THREE.MeshStandardMaterial
      switch (m.name) {
        case 'VETRI_defrost_interno': // rear-window heater lines: dark, not bright orange
          mat.color.set('#2a2420')
          break
        case 'GRIGLIA_NM': // lower intake mesh: black, not the file's rosy metal
          mat.color.set('#151515')
          mat.metalness = 0.3
          break
      }
    }
  },
}
