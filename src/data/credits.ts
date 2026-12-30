/*
 * Credits for the 3D models, keyed by the vehicle ids in vehicles.ts. Kept apart from the
 * model definitions (src/three/models), which pull in three.js, so the home page can show
 * them without loading the 3D code.
 */

export type ModelCredit = { title: string; author: string; url: string; license: string; licenseUrl: string }

const CC_BY_4 = { license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' }

export const MODEL_CREDITS = {
  sedan: {
    title: 'BMW M3 Sedan 2013',
    author: 'David_Holiday',
    url: 'https://sketchfab.com/3d-models/bmw-m3-sedan-2013-3be9ac82a47e4639b7d0698e1697feb9',
    ...CC_BY_4,
  },
  hatchback: {
    title: '2022 Audi RS3 Hatchback',
    author: 'tonielpro520',
    url: 'https://sketchfab.com/3d-models/2022-audi-rs3-hatchback-279fe0ed0a8741f1aa55b57ca0aff4ce',
    ...CC_BY_4,
  },
  'station-wagon': {
    title: '2020 Volvo V60 T8 Polestar Engineered',
    author: '007',
    url: 'https://sketchfab.com/3d-models/2020-volvo-v60-t8-polestar-engineered-efdbd9a5a0284e6f8e64c93609c18f74',
    ...CC_BY_4,
  },
  coupe: {
    title: 'BMW 1 Coupé',
    author: 'CloudHub',
    url: 'https://sketchfab.com/3d-models/bmw-1-coupe-e04ed60a96884d39a52c9708c97bda0d',
    ...CC_BY_4,
  },
  convertible: {
    title: 'Jaguar F-Type Convertible',
    author: 'Car2022',
    url: 'https://sketchfab.com/3d-models/jaguar-f-type-convertible-b2e428dddc764fd0aaf7aec3093cab12',
    ...CC_BY_4,
  },
  suv: {
    title: 'Dodge Durango 2005',
    author: 'Doz3',
    url: 'https://sketchfab.com/3d-models/dodge-durango-2005-8a0d9649a5d24a5c9586ad838ce5dc5d',
    ...CC_BY_4,
  },
  crossover: {
    title: 'Cadillac XT6 Luxury 2023 (free)',
    author: '3dShowroom',
    url: 'https://sketchfab.com/3d-models/cadillac-xt6-luxury-2023-free-b6a0be0c32e343b4812ec47660142824',
    ...CC_BY_4,
  },
  mpv: {
    title: '2006 Toyota Alphard',
    author: 'Jean-llace cars',
    url: 'https://sketchfab.com/3d-models/2006-toyota-alphard-6eec19100cdc4a2b8903d42d98910d91',
    ...CC_BY_4,
  },
  pickup: {
    title: 'Ford F-150 Raptor',
    author: 'Vehsource | VHS Mods',
    url: 'https://sketchfab.com/3d-models/ford-f-150-raptor-1a7eae85629f4749b494fb1709682f0e',
    ...CC_BY_4,
  },
} satisfies Record<string, ModelCredit>
