# three.js: the jump from 0.124 to current (plan, not done)

Today `three` is **0.124** (December 2020). The current release is 0.188, and the audit lists one advisory for it (a denial of
service in parsing colour strings, affecting versions before 0.125; `npm audit fix --force` would install 0.188). It is not reachable here:
the only colour strings the code gives to `new Color` are built from numbers (`hsl(${...}, 90%, ...%)` in `FootwearSimulator.js`, `#e2e2e2`), never
from a file or from text a person types. It stays at 0.124 for now because the jump changes how light and colour come out of the renderer,
and a person must look at the result. This is what to do, in the order to do it, and what each step costs.

## What the code uses (2026-12-27)
Imports are by name (`import { Mesh, ... } from "three"`) in 32 files of `src/core`;
`OrbitControls` from `three/examples/jsm/controls/OrbitControls.js` (`NavigationControls.js`, `assets/gallery.js`). Materials:
53 `MeshLambertMaterial`, 28 `MeshBasicMaterial`, 15 `MeshStandardMaterial`, 4 `MeshPhongMaterial`, 4 `ShaderMaterial`; 28
`CanvasTexture`, 20 `InstancedMesh`, 4 `Sprite`. Lights: one `HemisphereLight` and two `DirectionalLight` (intensities 0.64 to
0.88 and 0.22 to 0.28), a procedural environment through `PMREMGenerator`, `ACESFilmicToneMapping` at exposure 1.06, soft shadows
(`PCFSoftShadowMap`, updated only when the scene changes). Not used: `Geometry`, `Face3`, `BufferGeometryUtils`, loaders,
`encoding`/`outputEncoding`, `physicallyCorrectLights`. So the removals of r125 to r150 do not touch us; the changes that do are
about colour and light.

## What changes the picture (from the three.js migration guides; to be read again against the version chosen)
1. **Colour management (r152).** From r152 `ColorManagement` is on and the renderer writes sRGB. In 0.124 the renderer writes
   linear values as they are, so every hex colour of the page is shown as written. After the jump a hex colour is read as sRGB,
   lit in linear light and encoded back: mid-tones come out lighter, shadows and saturated colours change. Every `0x...` in the
   scene moves. `new Color(hex).multiplyScalar(k).getHex()` (`human.js`: the darker pants, boots, skin and cap) multiplies in
   linear light after the jump and gives another colour than now. `CanvasTexture` (labels, numbers) is read as linear until its
   `colorSpace` says `SRGBColorSpace`; without it the text turns pale.
2. **Light units (r155, r165).** The old light model (`useLegacyLights`) was removed; directional, hemisphere and ambient light
   come out 1/π as strong with the same number. To keep the brightness: multiply the intensities above by π.
3. **Tone mapping and shadows** are the same calls, but the shader code behind `ACESFilmicToneMapping`, `PCFSoftShadowMap` and
   PMREM filtering was rewritten more than once; expect small differences in the sheen of the floor and the soft edge of shadows.
4. **Build.** The package is ESM first; webpack 5 takes it. The bundle changes size (it is 1.3 MiB now, minified); `three.cjs` is
   not needed. `three/examples/jsm/...` still works (also as `three/addons/...`).

## Steps
1. **Branch, change nothing but the version** (`npm i three@<newest 0.18x>`), build, run the headless gates (the sim does not
   import three: goldens stay byte-identical, `test:golden`) and the browser jobs (`npm run test:e2e` in CI). Fix compile errors
   and deprecation warnings in the console first.
2. **Keep the old look first** instead of judging a new one: `ColorManagement.enabled = false`, `renderer.outputColorSpace =
   LinearSRGBColorSpace`, light intensities times π, `CanvasTexture.colorSpace` left as it is. This is the three.js-documented way
   to stay on the 0.124 pipeline. It should give a picture close to today's.
3. **Measure it, then look.** The CI job `appearance` (`scripts/e2e/appearance.js`) saves screenshots of the list and of the opened
   warehouse at fixed moments, and its own runs agree pixel for pixel except the build stamp (the 3D view renders the same twice).
   So `node scripts/e2e/appearance_diff.js <before> <after>` gives a number for the jump: how many pixels moved and where. The
   numbers say where to look; they do not say whether it is right. **A person looks at the three screenshots** (floor, racks,
   people, the dock yard, the overlays of congestion) and decides.
4. **Only then, optional:** switch to the new pipeline (`ColorManagement` on, sRGB output) and correct colours that now look wrong
   (the darkened colours of `human.js`, the label textures, the ramp of the congestion map). That is a design decision about how
   the warehouse looks, not a version bump, and it takes the largest part of the work (the roughly 100 materials).

## What it costs, what it gives
About a day for steps 1 to 3 (compile, the π, one round of looking), several days for step 4. It gives the advisory closed, a
renderer that is maintained, and later things this project may want (instancing and batching improvements, `WebGPURenderer`, the
current `OrbitControls`). It does not make anything faster by itself: the frame time is the simulation and the draw calls.
