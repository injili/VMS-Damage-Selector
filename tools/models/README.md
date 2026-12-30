# Model tools

Offline scripts that turn the downloaded source models into the files the app
loads from `public/models/`. You only need them to rebuild a model or add a new
one; the app itself never runs them.

## Setup

```sh
cd tools/models
npm install
```

The source models are not kept in the repository (they are 6–65 MB each).
Download them from the links in the main README's credits.

## Rebuilding a model

Each vehicle takes two steps: its build script, then the shared slim pass.

```sh
node build-<vehicle>.mjs <source.glb> build/<vehicle>.glb
node slim.mjs <vehicle-id> build/<vehicle>.glb ../../public/models/<vehicle-id>.glb
```

`build/` holds the intermediate files; any folder works. `build/` is
git-ignored.

| Vehicle id      | Build script               | Source file (Sketchfab download)              |
| --------------- | -------------------------- | --------------------------------------------- |
| `sedan`         | `build-sedan.mjs`          | `bmw_m3_sedan_2013.glb`                       |
| `hatchback`     | `build-hatchback.mjs`      | `2022_audi_rs3_hatchback.glb`                 |
| `station-wagon` | `build-station-wagon.mjs`  | `2020_volvo_v60_t8_polestar_engineered.glb`   |
| `coupe`         | `build-coupe.mjs`          | `bmw_1_coupe.glb`                             |
| `convertible`   | `build-convertible.mjs`    | `jaguar_f-type_convertible.glb`               |
| `suv`           | `build-suv.mjs`            | `dodge_durango_2005.glb`                      |
| `crossover`     | `build-crossover.mjs`      | `cadillac_xt6_luxury_2023_free.glb`           |
| `mpv`           | `build-mpv.mjs`            | `2006_toyota_alphard.glb`                     |
| `pickup`        | `build-pickup.mjs`         | `ford_f-150_raptor.glb`                       |

For example:

```sh
node build-pickup.mjs ~/Downloads/ford_f-150_raptor.glb build/pickup.glb
node slim.mjs pickup build/pickup.glb ../../public/models/pickup.glb
```

## What the scripts do

### Build scripts (one per vehicle)

Each one is written for its source file. The header comment at the top of each
script lists exactly what it does. The common steps:

- **Removes what the app should not show:** manufacturer badges and lettering,
  number plates, and hidden parts such as engines.
- **Splits the paint into panels.** Every painted part becomes a node named
  `panel-<key>`, for example `panel-hood`, `panel-door-front-l` or
  `panel-quarter-r`. The vehicle's definition in `src/three/models/` maps
  those keys to the app's panel ids.
  - Borders follow the panel gaps modelled in the source, wherever it has them:
    separate pieces, open seams or sharp folds.
  - Where a gap is not modelled, the border follows a line measured off the
    model, such as a bumper's top edge. The mesh is cut exactly along it, so
    borders are straight, not jagged.
- **Names the tyres** `tyre-fl`, `tyre-fr`, `tyre-rl` and `tyre-rr`. The app
  uses them for the ground shadow and the black wheels. Spare tyres are named
  `tyre-spare-<n>`.
- **Lamps and glass (newer scripts only).** These give lamps and glass the
  shared look materials described below themselves; on the older ones, the
  slim pass does it.

Useful options (environment variables):

- `DEBUG=1` colours every panel in its own colour, for checking the partition
  in any glTF viewer.
- `DUMP=1` (coupe and SUV) writes the shell's seam and fold lines to
  `seams-boundary.json` and `seams-folds.json`.

### `slim.mjs` (all vehicles)

Shared final pass, configured per vehicle in `slim-config.mjs`:

- **Shared looks.** Lamp and window materials are renamed `look-head`,
  `look-blinker`, `look-tail`, `look-lens` and `look-window`. The app styles
  these names the same way on every vehicle (`applyLook` in
  `src/three/vehicle.ts`).
- **Simplification.** Paint keeps its smooth shading and panel outlines; other
  parts are simplified within a small error.
- **Merging.** Unnamed parts are merged per material, for fewer draw calls.
  `panel-*` and `tyre-*` parts stay separate.
- **Compression.** Textures become WebP (at most 512 px, or 256 px for the
  pickup), and the geometry is meshopt-compressed.

Materials are never merged: the app finds paint and tyres by material name.

## Adding a new vehicle

1. Write `build-<vehicle>.mjs`, starting from the closest existing script.
   - Files that already have one part per panel (like the MPV) need little
     more than renaming.
   - One-piece shells need splitting: see the hatchback, sedan or pickup
     scripts.
2. Add an entry to `slim-config.mjs`, with the paint material's name and any
   lamp and glass materials the build script didn't already name.
3. Add the definition in `src/three/models/` and register it in `index.ts`.
4. Add the credit to `src/data/credits.ts` and to the README.
