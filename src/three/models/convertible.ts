import * as THREE from 'three'
import { boxOf, materialName, NO_PANEL, PANEL, tagWhole, type VehicleDefinition } from '../vehicle'
import { MODEL_CREDITS } from '../../data/credits'

/*
 * Convertible: based on "Jaguar F-Type Convertible" (public/models/convertible.glb).
 * The file was rebuilt offline: SketchUp edge lines and doubled faces dropped,
 * badges and number plates removed, dense parts simplified, and the paint's
 * pieces named after their panels. The black soft top is its own panel.
 */

/** "panel-door-l" → panel id. Two doors: they use the front-door ids. */
const PANELS: Record<string, number> = {
  'bumper-front': PANEL.frontBumper,
  'bumper-rear': PANEL.rearBumper,
  hood: PANEL.hood,
  trunk: PANEL.trunk,
  roof: PANEL.roof,
  'windscreen-frame': PANEL.windscreenFrame,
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
}

const panelKey = (mesh: THREE.Mesh) => (mesh.name.startsWith('panel-') ? mesh.name.slice('panel-'.length).replace(/_\d+$/, '') : '')
const shortName = (m: THREE.Material) => m.name.replace('2021_Jaguar_F-Type_Convertible_R-Dynamic_', '')

export const convertible: VehicleDefinition = {
  id: 'convertible',
  url: `${import.meta.env.BASE_URL}models/convertible.glb`,
  credit: MODEL_CREDITS.convertible,
  /** Real length; the file is in inches and slightly over scale. */
  length: 4.47,
  panelNames: {
    [PANEL.roof]: 'Soft top',
    [PANEL.hood]: 'Bonnet (clamshell)',
    [PANEL.doorFL]: 'Left door',
    [PANEL.doorFR]: 'Right door',
  },
  doubleSided: true,

  ends: (meshes) => ({
    front: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-front')).getCenter(new THREE.Vector3()),
    rear: boxOf(meshes.filter((m) => panelKey(m) === 'bumper-rear')).getCenter(new THREE.Vector3()),
  }),

  assignPanels: (meshes) => {
    for (const mesh of meshes) tagWhole(mesh, PANELS[panelKey(mesh)] ?? NO_PANEL, materialName(mesh).endsWith('Sunset_Gold_Gloss'))
  },

  tyres: (meshes) => meshes.filter((m) => materialName(m).endsWith('_Tires')),

  tuneMaterials: (materials) => {
    for (const m of materials) {
      m.side = THREE.DoubleSide
      const mat = m as THREE.MeshStandardMaterial
      switch (shortName(m)) {
        case 'Soft_Top': // black fabric: matte, a little lighter than the black trims around it
          mat.color.set('#1b1c1e')
          mat.metalness = 0
          mat.roughness = 0.92
          break
      }
    }
  },
}
