// Per-model settings for slim.mjs. Material names are the models' own.
// kinds: whole materials → look; rules: material → ({ c: centroid in the file's world coordinates, uv }) → look | null.
const frac = (x) => ((x % 1) + 1) % 1
const tile = (uv, grid) => `${Math.floor(frac(uv[0]) * grid)},${Math.floor(frac(uv[1]) * grid)}`
// Errors are fractions of the vehicle's length (absolute): 0.0005 ≈ 2.3 mm on a 4.5 m car.
const DEFAULTS = { ratio: 0.05, error: 0.0005, paintRatio: 0.3, paintError: 0.0001, texture: 512, join: true }

export const CONFIG = {
  sedan: {
    // BMW M3 Sedan 2013 (build-m3.mjs): lamps and glass already carry look-* materials, tyres are named.
    ...DEFAULTS,
    paint: /^body$/,
    paintRatio: 0.15, // the paint is very dense; the outlines stay
    paintError: 0.00015,
    kinds: {},
  },
  hatchback: {
    ...DEFAULTS,
    paint: /Tango_Red$/,
    tyre: /Tires$/,
    kinds: {
      M_2022_Audi_RS3_Hatchback_vehiclelights128__FR: 'head',
      M_2022_Audi_RS3_Hatchback_rs322_white__spec: 'head',
      M_2022_Audi_RS3_Hatchback_vehiclelights128__RR: 'tail',
      M_2022_Audi_RS3_Hatchback_rs322_red__spec: 'tail',
      M_2022_Audi_RS3_Hatchback_shader_brake_0: 'tail',
      Color_A05: 'tail',
      M_2022_Audi_RS3_Hatchback_shader_turn_left_0: 'blinker',
      M_2022_Audi_RS3_Hatchback_shader_turn_right_0: 'blinker',
      M_2022_Audi_RS3_Hatchback_fara_zad__trans: 'lens',
      M_2022_Audi_RS3_Hatchback_lob_steklo__trans: 'window',
      M_2022_Audi_RS3_Hatchback_pered_steklo__trans: 'window',
      M_2022_Audi_RS3_Hatchback_zad_steklo__trans: 'window',
    },
    rules: {
      // The nose is at z ≈ 0, the tail at z ≈ -197 (inches).
      M_2022_Audi_RS3_Hatchback_rs322_lights__spec: ({ c }) => (c[2] > -100 ? 'head' : 'tail'),
      M_2022_Audi_RS3_Hatchback_Glass: ({ c }) => (c[2] > -30 ? 'lens' : 'window'),
    },
  },
  'station-wagon': {
    ...DEFAULTS,
    paint: /^CarPaint$/,
    tyre: /^tire$/,
    kinds: { Lamp_Front: 'head', Lamp_Rear: 'tail', Light_Map: 'blinker', Glass_Light: 'lens', Windoes: 'window', D_glass: 'window' },
  },
  coupe: {
    ...DEFAULTS,
    paint: /^LIVREA$/,
    tyre: /^RT_Battistrada$/,
    kinds: {
      Dettaglio_Faro: 'head',
      FANALI_Anteriori: 'lens',
      Fanali_POSTERIORI_OS: 'tail',
      Fanali_POSTERIORI_TS: 'tail',
      FARI_Poseriori_EXTRA2: 'tail',
      VETRI_Nero: 'window',
    },
  },
  convertible: {
    ...DEFAULTS,
    paint: /Sunset_Gold_Gloss$/,
    tyre: /_Tires$/,
    kinds: Object.fromEntries(
      Object.entries({
        DRLs: 'head',
        HeadLightsGlass: 'lens',
        BrakeLightsGlass: 'lens',
        RedMain: 'tail',
        Red1: 'tail',
        DarkRed: 'tail',
        Reflectors: 'tail',
        Misc1: 'tail',
        Windows1: 'window',
      }).map(([k, v]) => [`2021_Jaguar_F-Type_Convertible_R-Dynamic_${k}`, v]),
    ),
  },
  suv: {
    ...DEFAULTS,
    paint: /^Paint1Mtl$/,
    tyre: /^Tire1Mtl/,
    kinds: {
      'Headlight.008': 'head',
      'HeadlightGlass1Mtl.002': 'lens',
      'Blinker.001': 'blinker',
      TaillightGlass1Mtl: 'tail',
      Tail_light: 'tail',
      'Windows1Mtl.004': 'window',
    },
  },
  crossover: {
    ...DEFAULTS,
    paint: /^Paint_Color$/,
    rules: {
      // Atlases of flat colour tiles: the tile says what a triangle is.
      Index_0_2: ({ c, uv }) => ({ '0,0': 'tail', '1,0': 'window', '2,0': c[1] > 0.95 ? 'window' : 'lens', '3,2': 'window' })[tile(uv, 4)] ?? null,
      Index_0_2_SS: ({ uv }) =>
        ({ '3,1': 'tail', '1,1': 'tail', '2,3': 'tail', '2,1': 'head', '0,2': 'blinker', '1,2': 'blinker', '2,2': 'blinker', '3,3': 'blinker' })[tile(uv, 4)] ?? null,
      Index_0_1: ({ uv }) => ({ '3,4': 'head', '1,4': 'head' })[tile(uv, 5)] ?? null,
    },
  },
  mpv: {
    ...DEFAULTS,
    paintRatio: 1, // low-poly paint already: simplifying it saves little and dents the doors
    paint: /^Metallic$/,
    kinds: {
      material_9: 'head',
      material_10: 'head',
      Lights_Orange1: 'blinker',
      plt4: 'tail',
      Color_A08: 'tail',
      Metallic_8: 'lens',
      Translucent_Glass_Gray: 'lens',
      Metallic_7: 'window',
      Metallic_4: 'window',
      glass7: 'window',
      Glass: 'window',
      Metallic_0_26: 'window',
    },
  },
  pickup: {
    // Ford F-150 Raptor (build-raptor.mjs): lamps and glass already carry look-* materials, tyres are named.
    ...DEFAULTS,
    paint: /^PANT_HUH$/,
    texture: 256, // the textures left are interior and tyre-wall details
    kinds: {},
  },
}
