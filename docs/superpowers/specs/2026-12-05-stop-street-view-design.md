# Stop Street View on request (design, 5 Dec 2026)

## Why
The Street View banner in trip cards costs more than it gives: poor quality, odd angles, and a large area of the card.
Metro stations are easy to find, so they need no picture at all. A bus stop is worth seeing, but only when the rider asks.

## Goals
- Metro trips: no picture.
- Bus trips: no banner. A "See the stop" button next to "Take me to the stop" opens an interactive Street View in a pop-up.
- The rider can turn and zoom, which fixes the odd angles. Google's full panorama fixes the quality.

## Non-goals / anti-goals
- No picture loads until the rider taps. A fixed photo coming back in any form would be a failure.
- The rider is never sent out of the app for this.

## Approaches
- A. Still photo in a pop-up: cheapest, but keeps the bad angles and quality.
- **B. Interactive Street View in a pop-up (picked by the user):** fixes both complaints. $14 per 1,000 after 5,000 free a month, paid only when someone taps.
- C. Link out to Google Maps Street View: free, but takes the rider out of the app.

## Design
- Remove the `stopPhoto` banner, its loader (`loadStopPhoto`, `watchPhotos`, the IntersectionObserver) and its `.stop-photo` styles.
- Bus legs only (not metro, not feeder): add a "See the stop" button beside "Take me to the stop".
  - It stays hidden until the free Street View metadata check (radius 60 m, outdoor) finds a panorama.
  - The check runs when the card is in view. It reuses the existing `svSeen` cache.
- Tap: a `<dialog>` with a title ("Street view near <stop>"), a Maps JS `StreetViewPanorama` (pano id from the metadata check), a "Photo from YYYY" label and a Close button.
  - The view opens facing the stop (`bearing(pano, stop)`, pitch 0).
  - Controls: zoom and move. No address box, full-screen button or road links.
  - Esc, Close or a tap on the backdrop closes it. Closing drops the panorama.
- Uses the map key already on the page; no new API needs enabling in the key's settings.
- Light and dark themes via the existing tokens. Phones: nearly full width, about 60% of the screen tall.
- Hindi for "See the stop", "Street view near …" and "Close" ("Photo from YYYY" already has it).

## Left to the builder
Exact spacing and button style (match `take-me`), and the dialog's look (match the outside-Delhi card).
