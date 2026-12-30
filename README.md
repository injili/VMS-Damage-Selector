# VMS Damage Selector

A web app for recording vehicle damage on a 3D model. The user picks a vehicle
type, clicks the damaged panel on an interactive 3D car, marks the exact spot,
and records the type of damage, the repair cost and a photo.

Built with React, TypeScript, Vite and Tailwind CSS. The 3D scenes use
Three.js, React Three Fiber and Drei.

## Features

- **Nine vehicle types:** sedan, hatchback, station wagon, coupe, convertible,
  SUV, crossover, MPV / minivan and pickup truck, each with its own 3D model.
- **Clickable panels.** Each model is split into the panels a body shop would
  name: bumpers, grille, hood, fenders, doors, quarter panels, sills, mirrors,
  roof, trunk or tailgate, plus vehicle-specific ones such as the pickup's load
  bed. The borders follow the panel gaps on the body.
- **Damage editor.** Clicking a panel opens it on its own, so you can mark the
  exact spot. Then choose the type of damage (scuff, dent or scratch), enter the
  repair cost and add a photo. Each damage appears as a coloured marker on the
  car, and existing damage can be edited or deleted.
- **Consistent look:** the same silver paint, headlamps, blinkers, tail lamps,
  tinted windows and black wheels on every vehicle.
- **Responsive.** Works on phones (upright or sideways), tablets and desktops.
  On narrow screens the camera backs off so the whole car stays in view.
- **Credits** for the 3D models, shown in the app (the Credits link on the home
  page) and below.

Damage is kept in memory only. Reloading the page clears it, and photos stay in
the browser as local object URLs. There is no back end yet.

## Getting started

Requires Node.js 20.19+ or 22.12+.

```sh
npm install
npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173).

## Scripts

| Command           | What it does                                    |
| ----------------- | ----------------------------------------------- |
| `npm run dev`     | Starts the development server.                  |
| `npm run build`   | Type-checks and builds the app into `dist/`.    |
| `npm run preview` | Serves the production build locally.            |
| `npm run lint`    | Runs Oxlint.                                    |

## Project structure

```
public/
  favicon.svg            browser icon (mint cube)
  models/*.glb           the nine vehicle models (0.2–2.1 MB each, meshopt-compressed)
src/
  App.tsx                hash routing: #/ (home) and #/inspect/<vehicle-id>
  pages/
    Home.tsx             step 1: vehicle type grid, Credits link
    Inspect.tsx          step 2: the 3D car, damage legend and count
  components/
    DamageEditor.tsx     dialog: isolated panel, damage type, cost, photo
    PanelView.tsx        the isolated panel's 3D view inside the dialog
    CreditsDialog.tsx    the 3D model credits
  data/
    vehicles.ts          the vehicle types shown on the home page
    damage.ts            damage types, colours and the Damage record
    credits.ts           credits for the 3D models
  three/
    vehicle.ts           shared vehicle logic: panels, preparation, looks, wheels
    models/*.ts          one definition per vehicle; index.ts registers them
    VehicleModel.tsx     renders a prepared vehicle; hover, picking, isolation
    panelMaterial.ts     shader patch for panel hover and isolation
    vehicleMaterials.ts  paint and ghost materials
    DamageMarker.tsx     the X marker laid on the panel surface
    GroundShadow.tsx     soft shadow under the car and its wheels
    Stage.tsx            lights and environment
tools/models/            offline scripts that build public/models (see its README)
```

The 3D page is lazy-loaded, so three.js only downloads once a vehicle is
chosen. Credits live in `src/data/credits.ts` rather than in the model
definitions, so the home page can show them without loading the 3D code.

## How the vehicles work

Each model file names its painted parts after their panels (`panel-hood`,
`panel-door-front-l`, and so on) and its tyres `tyre-fl`, `tyre-fr`, `tyre-rl`
and `tyre-rr`. A definition in `src/three/models/` maps those names to panel
ids (`PANEL` in `src/three/vehicle.ts`). It also gives the car's real length,
any panel names that differ from the defaults (such as "Tailgate" or "Left bed
side"), and how to find the tyres.

When a model loads, `prepareVehicle` in `src/three/vehicle.ts`:

1. **Places the car:** turns it nose-first, scales it to its real length, and
   puts its wheels on the ground. It measures the actual vertices, so rotated
   parts can't lift it off the ground.
2. **Tags the panels.** Every mesh is tagged with its panel id; panels drive
   hover, picking and the isolated view.
3. **Applies the shared looks.** Materials named `look-head`, `look-blinker`,
   `look-tail`, `look-lens` and `look-window` get the same style on every
   vehicle.
4. **Turns the wheels black.** Rims, hubs and brakes inside each tyre move to a
   shared gloss-black material, and the tyres become matte black.

The model files are produced offline from the source downloads. See
[tools/models/README.md](tools/models/README.md) to rebuild one or add a new
vehicle.

## Licence

This is proprietary software. All rights reserved. It may not be copied,
distributed or used without the owner's permission.

The 3D models are not covered by that notice: they are third-party works under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (see Credits). CC BY
4.0 requires crediting the authors, linking the licence and saying the models
were changed. The app's Credits dialog and this README do all three; keep them
when the app ships.

The vehicles are recognisable production cars. The models' licence covers the
modellers' work, not the carmakers' trademarks, which is why the badges and
lettering were removed. This app is not affiliated with or endorsed by any
vehicle manufacturer.

The open-source libraries the app depends on (React, Three.js, React Three
Fiber, Drei, Vite, Tailwind CSS and others) keep their own licences, mostly
MIT. The fonts, Space Grotesk and IBM Plex Mono, load from Google Fonts under
the SIL Open Font License.

## Credits

3D models, all licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and changed for this
app. In every model, hidden parts were removed, the geometry was simplified and
compressed, and the paint, lamps, windows and wheels are given a shared look.
The other changes are listed per model:

- Sedan: [“BMW M3 Sedan 2013”](https://sketchfab.com/3d-models/bmw-m3-sedan-2013-3be9ac82a47e4639b7d0698e1697feb9)
  by David_Holiday (`public/models/sedan.glb`). The manufacturer badges, roundels
  and number plate were removed, the paint was split into named panels along its
  panel gaps (the dark glass roof became a body-colour roof panel), and the
  geometry was simplified from 1.35 million triangles.
- Hatchback: [“2022 Audi RS3 Hatchback”](https://sketchfab.com/3d-models/2022-audi-rs3-hatchback-279fe0ed0a8741f1aa55b57ca0aff4ce)
  by tonielpro520 (`public/models/hatchback.glb`). The engine, number plate and
  manufacturer badges were removed, and the body was split into named panels
  along its seams.
- Station wagon: [“2020 Volvo V60 T8 Polestar Engineered”](https://sketchfab.com/3d-models/2020-volvo-v60-t8-polestar-engineered-efdbd9a5a0284e6f8e64c93609c18f74)
  by 007 (`public/models/station-wagon.glb`). The engine and manufacturer badges
  were removed (including lettering in the wheel textures), and the body parts
  were named after their panels.
- Coupe: [“BMW 1 Coupé”](https://sketchfab.com/3d-models/bmw-1-coupe-e04ed60a96884d39a52c9708c97bda0d)
  by CloudHub (`public/models/coupe.glb`). The manufacturer logos were removed
  (the hood roundel is replaced by a plain body-colour cap), and the one-piece
  body was cut into named panels.
- Convertible: [“Jaguar F-Type Convertible”](https://sketchfab.com/3d-models/jaguar-f-type-convertible-b2e428dddc764fd0aaf7aec3093cab12)
  by Car2022 (`public/models/convertible.glb`). SketchUp edge lines and doubled
  faces, manufacturer badges and number plates were removed, logos blanked in
  the interior textures, and the paint split into named panels; the soft top is
  shown in black fabric.
- SUV: [“Dodge Durango 2005”](https://sketchfab.com/3d-models/dodge-durango-2005-8a0d9649a5d24a5c9586ad838ce5dc5d)
  by Doz3 (`public/models/suv.glb`). The badges were removed and the one-piece
  body sides were cut into named panels along their seams.
- Crossover: [“Cadillac XT6 Luxury 2023 (free)”](https://sketchfab.com/3d-models/cadillac-xt6-luxury-2023-free-b6a0be0c32e343b4812ec47660142824)
  by 3dShowroom (`public/models/crossover.glb`). The manufacturer badges and
  lettering were removed (including the crests on the wheel centre caps), and the
  one-piece paint shell was split into named panels along its panel gaps.
- MPV / minivan: [“2006 Toyota Alphard”](https://sketchfab.com/3d-models/2006-toyota-alphard-6eec19100cdc4a2b8903d42d98910d91)
  by Jean-llace cars (`public/models/mpv.glb`). The manufacturer badges and
  lettering, number plates and stickers were removed, the painted parts were
  named after their panels, and the small parts were merged.
- Pickup truck: [“Ford F-150 Raptor”](https://sketchfab.com/3d-models/ford-f-150-raptor-1a7eae85629f4749b494fb1709682f0e)
  by Vehsource | VHS Mods (`public/models/pickup.glb`). The engine, the police
  equipment and the manufacturer badges and lettering were removed (a plain bar
  covers the grille lettering), the painted parts and trims were split into named
  panels along the body's seams, and the geometry was simplified from 640,000
  triangles.
