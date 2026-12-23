# UI refresh evidence

Checked on 23 December 2026 on `feat/ui-cloth`, which starts from `6415b52`. The refresh changes the look, the layout and the interaction of the client. API calls, field names, routes, URL parameters and stored data are the same. `git diff 6415b52 -- server packages/contracts vercel.json render.yaml` is empty.

## Commands and results

Node 22.22.0, Windows 11, Microsoft Edge (`PLAYWRIGHT_CHANNEL=msedge`). The browser suites use disposable local databases and synthetic data. They ran one after another because they share ports.

| Command | Before | After |
| --- | --- | --- |
| `npm run lint` | passed | passed |
| `npm test` | 380 passed, 1 skipped | 393 passed, 1 skipped |
| `npm run test:contracts` | 17 passed | 17 passed |
| `npm run build` | passed | passed |
| `npm run test:e2e` | 10 passed | 12 passed |
| `npm run test:e2e:material` | 5 passed | 5 passed |
| `npm run test:e2e:scent-ai` | 2 passed | 2 passed |
| `npm run test:e2e:climate` | 6 passed | 6 passed |

The skipped unit test was already skipped before this work.

Main entry bundle, uncompressed:

| File | Before | After |
| --- | --- | --- |
| JavaScript | 402.62 kB | 395.64 kB |
| CSS | 25.93 kB | 19.33 kB |

The 3D code stays outside the entry bundle. It loads when the Maison, the Fabric Lab or the Runway shows hanging cloth or a garment.

## Screens

The Maison, the eight rooms, Travel Capsule, sign-in and register were opened at 1440 and 375 px, signed in where a room needs it. One script measured the first view of each page:

- no page scrolls sideways
- every visible text on a plain ground has a contrast of at least 4.5:1 (disabled controls are left out)
- no text is smaller than 14 px, and all text uses Archivo, or the system monospace font for machine data
- buttons, fields and links in the navigation are at least 44 px high, except the threads of the Digital Loom, which are 30 px with a mouse and 44 px on a touch screen
- no page holds more than one WebGL scene

The deeper states were opened by hand or by script at both widths: a finished blend, a scanned and scored roll, a filled note pyramid, the graph with one note in focus, a loaded forecast with two compared fabrics, and a generated capsule.

## Motion

Four things move, each once or in answer to the reader. Nothing loops, and nothing moves when the system asks for reduced motion.

- Maison: the cloth drops into place once, and its folds follow the mouse for a moment.
- Fabric Lab: a changed pattern, weave or color is woven over the old cloth in 0.7 s, flat and draped. While a slider moves, the cloth changes at once instead.
- Wardrobe: a hanger swings once when the mouse reaches it.
- Fabric Lab: saving without a name moves the focus to the name field, flashes its label red three times and keeps a red outline until a name is typed.

On the development laptop (RTX 5070) the Maison cloth ran at 60 frames a second, and it drew no frames once it had settled. Slower graphics were not measured.

## Account page

Signed-in readers find Account next to Sign out. The page shows the email, the role, the end of the session and how much of each kind is saved. It only reads what the API already offers: changing the email or the password has no endpoint, so the page does not offer it.

## Tests that changed with the design

- `motion.test.js`, `studio.browser.spec.js` and `berra.spec.js` cover the woven change, its end state, the swing and reduced motion.
- `foundation.spec.js` and `berra.spec.js` expect the new Maison heading. The first also checks the links to all eight rooms, and a new test opens every public page at 375 and 1440 px.
- `loomtrace.spec.js` follows the one-candidate review. A new test checks that a decision moves to the next candidate and that the shortcuts do nothing inside a text field.
- `scent-ai.browser.spec.js` also moves a note with the layer choice, removes it from its menu and checks where the focus lands.
- `climate.browser.spec.js` also checks the width of Climate Couture with a loaded forecast on a phone. `format.test.js` covers the forecast time.
- The material and Wardrobe tests cover the keyboard use of the segmented control and the selection on the rail.
- `studio.browser.spec.js` also checks that the open evidence table no longer widens the bench.

## One bug fixed on the way

`formatInstant` in the climate client combined two date options that browsers refuse together, so it always fell back to a raw timestamp such as `2026-12-23T09:59:35.201Z`. It now shows `23 Dec 2026, 12:59 GMT+3`.

## Open items

- No live service was called. Weather, catalogue and DOROTA were checked with synthetic data and with the AI switched off.
- Only Microsoft Edge was used. Firefox, Safari and a real phone were not tried.
- No screen reader was used. Labels, focus order and live regions are covered by the browser tests only.
- `docs/evidence/final/` still holds screenshots of the earlier design.
