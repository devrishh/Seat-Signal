# Stop Street View on Request Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the always-on Street View banner in trip cards with a "See the stop" button (bus legs only) that opens an interactive Street View in a pop-up.

**Architecture:** All in the vanilla JS frontend. The free metadata check (existing `svSeen` cache) decides whether the button shows. The pop-up is a `<dialog>` styled like the outside-Delhi card (`.away`), holding a Maps JS `StreetViewPanorama` loaded through `Basemap.google(await mapConfig())`.

**Tech Stack:** Vanilla JS (`frontend/app.js`), CSS (`frontend/styles.css`), Hindi strings (`frontend/i18n.js`), Google Maps JS API (`importLibrary("streetView")`).

**Spec:** `docs/superpowers/specs/2026-12-05-stop-street-view-design.md`

## Global Constraints
- Metro and feeder legs: no picture and no button.
- No Street View imagery loads before a tap. Only the free metadata call may run earlier.
- Every new English string has Hindi in `i18n.js`. Light and dark themes via existing tokens.
- Never print or commit API keys. Don't commit: the user commits and pushes.
- Test locally on `uvicorn backend.app:app --port 8000`. In browser tests, stub geolocation (never the real location).

## Review Focus
- A stop with no panorama within 60 m: the button never appears (no dead button).
- The metadata call fails (offline, key refused): no button, no console error.
- Pop-up opened, closed and opened again (same or another stop): one panorama at a time, and the old one is dropped.
- Esc and a tap on the backdrop close it the same way ✕ does.
- Narrow phone screen (390 px): the pop-up fits, with ✕ reachable.

---

### Task 1: Remove the banner and add the button and pop-up

**Files:**
- Modify: `frontend/app.js:309-332` (Street View block), `:2096` (trip card), `:2128` (after `wirePlanSwitch`)
- Modify: `frontend/styles.css:1569-1573` (`.stop-photo*`, `.sp-date`)
- Modify: `frontend/i18n.js` (strings)

**Interfaces:**
- Consumes: `svSeen: Map<"lat,lon", metadata>`, `bearing(a, b) -> degrees`, `mapConfig()`, `Basemap.google(cfg)`, `takeMe(...)`, `IC.*`, `esc()`.
- Produces:
  - `stopView(p: [lat, lon] | null, name: string) -> html`: a hidden button `<button type="button" class="btn secondary see-stop" data-at="lat,lon" data-name hidden>`.
  - `watchStops(root)`: observes `.see-stop[hidden]`. When one is in view, it runs `svMeta(at)` and un-hides the button if the status is OK.
  - `svMeta(at) -> Promise<metadata | null>`: cached in `svSeen`; null on failure.
  - `openStreetView(at, name)`: builds the `<dialog id="sv">`, creates the panorama, wires the close actions.

- [ ] **Step 1:** Delete `stopPhoto`, `loadStopPhoto`, `watchPhotos`, the `.stop-photo*` and `.sp-date` styles, and the `stopPhoto(...)` line in the trip card. Keep `svSeen`, `bearing`, `svWatch` (now observing `.see-stop`) and the i18n entry "Photo from YYYY".
- [ ] **Step 2:** Bus legs only (`!isM(o.legs[0]) && !o.legs[0].route.feeder`): put `stopView(o.legs[0].shape?.stops?.[0], o.legs[0].board)` beside `takeMe(...)` in one flex row (`.stop-acts`). Call `watchStops(res)` where `watchPhotos(res)` was.
- [ ] **Step 3:** `openStreetView`:
  - Markup: `<dialog class="away sv card">` with:
    - an `<h2>` reading "Street view near ${name}"
    - a ✕ `<button aria-label="Close">`
    - a `<div class="sv-pano">`
    - `<span class="sv-date">Photo from YYYY</span>`, only when `meta.date` starts with 4 digits
  - Panorama: `new StreetViewPanorama(el, { pano: meta.pano_id, pov: { heading: bearing([meta.location.lat, meta.location.lng], at), pitch: 0 }, zoom: 0, addressControl: false, fullscreenControl: false, linksControl: false, motionTracking: false, motionTrackingControl: false })`.
  - Closing (✕, Esc via the `cancel` event, or a click on the dialog itself outside the inner box): `d.close(); d.remove();`. Removing the dialog drops the panorama.
  - Only one at a time: remove any existing `#sv` first.
  - Wire the click with one delegated listener on `document` for `.see-stop`.
- [ ] **Step 4:** CSS.
  - `.sv`: `width: min(720px, calc(100vw - 24px))` and `padding: var(--lg)`, overriding `.away`'s width and padding.
  - `.sv-pano`: `height: min(60vh, 480px)`, `border-radius: var(--r-control)`, `overflow: hidden`.
  - `.sv-date`: the old `.sp-date` look, placed top-left over the pano.
  - Head row: title on the left, ✕ on the right.
  - `.stop-acts`: `display: flex; gap: var(--sm); flex-wrap: wrap`.
- [ ] **Step 5:** Hindi in `i18n.js`:
  - "See the stop" → "स्टॉप देखें"
  - "Close" → "बंद करें"
  - a regex `/^Street view near (.+)$/` → `${m[1]} के पास स्ट्रीट व्यू`
- [ ] **Step 6: Verify.**
  - Run `node -e "new Function(require('fs').readFileSync('frontend/app.js','utf8'))"`, and the same for `i18n.js`. Expected: no error.
  - Browser, plan India Gate → CP:
    - Bus card: `.see-stop:not([hidden])` exists.
    - Metro card (`&mode=metro`): no `.see-stop`.
    - No element with `.stop-photo`, and no request to `/maps/api/streetview?` before the tap.
  - Click the button: `#sv[open]` exists, `.sv-pano` has a canvas or child elements within 5 s, and "Photo from" shows.
  - Esc → no `#sv`. Open again and click the backdrop → no `#sv`. Open twice in a row → exactly one `#sv`.
  - At 390 px width: the dialog's right edge is ≤ 390 and ✕ is visible.
- [ ] **Step 7:** Add one line about the change to `HANDOFF.md`. No commit (the user commits).
