import * as THREE from 'three'

/** Uniforms shared by every material of one car instance. */
export type SharedUniforms = {
  uHover: { value: number }
  uIsolate: { value: number }
  uAccent: { value: THREE.Color }
}

export function createSharedUniforms(accent: string): SharedUniforms {
  return {
    uHover: { value: -1 },
    uIsolate: { value: -1 },
    uAccent: { value: new THREE.Color(accent) },
  }
}

/** Updates which panel is hovered / isolated (three.js uniforms are mutable). */
export function setPanelState(shared: SharedUniforms, hover: number | null, isolate: number | null) {
  shared.uHover.value = hover ?? -1
  shared.uIsolate.value = isolate ?? -1
}

export const RENDER_MODE = {
  /** Draw everything. */
  all: 0,
  /** Draw only the isolated panel. */
  isolatedOnly: 1,
  /** Draw everything except the isolated panel. */
  othersOnly: 2,
}

/**
 * Patches a built-in three.js material so it understands the per-vertex
 * `aPanel` attribute: a mint tint on the hovered panel, and isolation
 * (drawing only one panel, or everything but it).
 */
export function patchPanelMaterial<T extends THREE.Material>(material: T, shared: SharedUniforms, mode = RENDER_MODE.all): T {
  const own = { uMode: { value: mode } }

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own)

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aPanel;
        varying float vPanel;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vPanel = aPanel;`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uHover;
        uniform float uIsolate;
        uniform int uMode;
        uniform vec3 uAccent;
        varying float vPanel;`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        bool isIsolated = abs(vPanel - uIsolate) < 0.5;
        if (uMode == 1 && !isIsolated) discard;
        if (uMode == 2 && isIsolated) discard;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float hovered = abs(vPanel - uHover) < 0.5 ? 1.0 : 0.0;
        diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, hovered * 0.55);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += uAccent * hovered * 0.22;`,
      )
  }
  return material
}
