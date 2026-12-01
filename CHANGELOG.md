# Changelog

## 1.4.2

- Horizon fireplace sheet: the dial's status line is shortened ("Burning · 22m · Fan on") and set a step smaller
  on the fireplace sheet, so it no longer runs under the temperature knob or clips at the dial edge.

## 1.4.1

- Horizon fireplace sheet: a row is drawn only when it has chips, so an unconfigured or unavailable flame, fan or
  timer no longer leaves an empty label on the sheet.
- Horizon fireplace sheet: the Fire, Cold and Timer chips are disabled while their entities are missing or
  unavailable, instead of sending a call that cannot succeed.
- Horizon fireplace sheet: "Thermostat" no longer touches the chip edges in the three-cell controls row.

## 1.4.0

- Horizon: an optional `fireplace` sheet, opened from a fourth tab in the room thermostat sheet and never drawn on
  the wall. The dial and the Thermostat chip drive the climate entity; Fire, Cold climate, Flame, Fan and Timer are
  their own rows, built from the entities' own options and ranges. Each request shows as pending until the
  appliance's own state agrees (10 s), then reverts with a toast. Starting the fire is one tap, like every other
  control. Every entity but `entity` is optional, and a control without one is not drawn.
- Horizon: `rooms[].hot_when` draws a room's icon warm while the named entity is on, so the wall shows a burning
  fireplace without adding a tile. A colour change only; a missing, unavailable or off entity leaves the icon as
  it was.

## 1.3.2

- Horizon: the cached last-known temperatures now render at full brightness instead of dimmed, so a room, the
  outside temperature or the forecast never reads as a dash and still looks like a live value. The screen-reader
  label still says "last known"; only the visual dimming is gone.

## 1.3.1

- Horizon: a room thermostat, the outside temperature or the daily forecast that goes unavailable no longer leaves
  "—" / "Forecast unavailable" on the wall. The last known temperatures are kept in `localStorage`
  (`wall-horizon:last-known`), the last daily forecast is reused for up to 24 h, and the stale values are shown
  dimmed (with a "last known" aria-label) until live data returns. Nothing changes while the entities are healthy.

## 1.3.0

- Horizon: `music_takeover: true` makes the music sheet take the wall by itself while `music` is playing: album art,
  title, artist, progress, transport and the receiver's volume, full screen. It closes when playback stops or pauses,
  and the ✕ keeps it closed until playback stops.
- New option `music_when` (a `media_player`, for example the Denon AVR the music comes out of). While that receiver is
  off, in standby or unreachable, the now-playing pill stays hidden and the sheet is not taken over, so listening
  privately on a phone or headphones leaves the wall alone.

## 1.2.10

Four changes from Greg Parsons (gregorskii), with follow-up fixes.

- Radar: the loop no longer shows the same moment twice. A poll that lands while the first frames are still loading
  no longer fetches the finished ones again, and a frame is dropped as a duplicate only against the list it joins, so
  a hybrid loop a, b, c, d that falls back to composite and returns with b, c, d, e becomes b, c, d, e, not just e. The
  forecast sync also counts staged frames (Greg Parsons, #10).
- Docs: keeping memory down on big, high-resolution screens. The canvas figures apply on a 2x (HiDPI) screen; at 1x,
  `detail: 1` is four times the tiles but the same canvas memory and no sharper (Greg Parsons, #11).
- Radar: the card fires `wall-radar-map` (`detail: { map, L }`) when it builds its map, so a page can add its own
  Leaflet layers, and has a read-only `map` property (`null` before the map is built and after teardown)
  (Greg Parsons, #12).
- Radar: `interactive` (default `false`). `true` adds + / − buttons and drag, pinch, wheel and double-tap zoom
  (4 to 11); `buttons` adds only the buttons. Warning outlines are redrawn for the new view. Echo tiles are now kept
  per zoom level, so numbers do not mix tiles of two zooms; while `interactive` is on, `data-home-dbz` and the other
  echo numbers are approximate (not recomputed when the view changes). Horizon ignores `radar.interactive`
  (Greg Parsons, #13).

## 1.2.9

- Horizon: tap the now-playing pill to open a music sheet, in the style of the thermostat sheet: album art, title,
  artist, album, a progress bar, previous / play-pause / next, and a volume control for your receiver (a slider with
  - and + buttons, mute, and the level). It closes after 30 s without a touch, with the ✕, or when playback stops.
- New options `music_volume` (a `media_player`, for example a Denon receiver) and `music_volume_max` (the loudest the
  slider may set, 0 to 1, default 1). Without `music_volume` the sheet has no volume section.

## 1.2.8

- Radar: `neon` is the default palette. `palette: smooth` brings back the previous colours.

## 1.2.7

- Radar: new `palette: neon`, from plum through magenta, pink, orange and yellow to white; brighter means heavier.

## 1.2.6

- Thermostat (Horizon sheet and `wall-thermostat-card`): the − and + are drawn as lines, centred exactly in their
  circles (the font's glyphs sat a little low).
- Horizon sheet: the big number no longer drops 8px in Off, Dry and Fan. Its dimmed state reused the room tiles' class,
  and with it their padding.
- Thermostat: no "Ultra" fan chip, even when the unit lists `ultra high`.

## 1.2.5

- Horizon: the Xbox button sits centered over the projector screen's down arrow, instead of against the right edge.

## 1.2.4

- Horizon: the current condition (top right) is off by default; `show_condition: true` brings it back.
- Horizon: room names are larger (18px, from 14px) and split onto two lines at the space nearest the middle
  ("Great Room" reads Great / Room), filling the space under the room temperatures.

## 1.2.3

- Horizon: the weather bubble beside your location is off by default. `show_callout: true` brings it back; the
  `callout.*` thresholds still apply, and calm mode behaves as before either way.
- Horizon: today's high and low after the current condition (top right) are off by default; `show_high_low: true`
  brings them back. The condition line is larger (28px text, 36px icon, from 22px and 28px).

## 1.2.2

- Horizon: the Xbox control is now just the Xbox logo (the `mdi:microsoft-xbox` path), drawn as glass with a lit
  edge: gray when off, neon green with a floor glow when on. No tile, "Xbox" label or status line.
  `xbox.now_playing` is no longer drawn; it is still read out by screen readers.
- Horizon: the projector-screen buttons are arrow-only (up, then down) beside a two-line "Projector Screen" label.
  Their text stays in `aria-label`.

## 1.2.1

- Horizon: the Xbox toggle is now a round button with the Xbox logo, gray when off and green when on (breathing
  while it starts or stops), in place of the leading icon and the sliding switch. The whole tile still taps.

## 1.2.0

- One resource loads all three cards. `wall-radar-card.js` (the file HACS registers) now loads
  `wall-horizon-card.js` and `wall-thermostat-card.js` from its own folder with its own query string, and they load
  their library, Leaflet and fonts the same way. Every HACS update (a new `?hacstag=`) therefore reaches every file,
  so screens no longer keep an old Horizon, thermostat or library for weeks, and there is no resource order to get
  wrong. The radar card never waits for the other two: if one fails to load, the radar card still works and the
  browser console gets one line. Each file still works when registered on its own.
- Upgrading from 1.1.x: remove the `wall-horizon-card.js` and `wall-thermostat-card.js` resource entries; keep the
  `wall-radar-card.js` one. While a leftover entry exists, an old copy of a card can load first; the radar card then
  names it in the browser console. README, "Upgrading from 1.1.x".
- The upgrade can leave two `wall-radar-card.js` entries (HACS rewrites a 1.1.x extra entry listed above the radar
  one into a second radar entry). The cards still load all three even if the old entry's cached copy defines the
  radar card first; README and `AGENTS.md` say to delete the later entry, and `inspect` and `verify` name it.
- `tools/lovelace-ws.mjs`: `inspect` and `verify` warn about each leftover entry (they remove nothing); `verify`
  accepts the radar resource alone for any of the three cards and fetches the files with that resource's query;
  `add-resource` refuses the other two cards once the radar file is registered.
- Manual install: one resource, `/local/radar-dash/wall-radar-card.js?v=<version>`.
- No change to how any card draws (checked pixel for pixel against 1.1.1 with the same recorded data).

## 1.1.1

- `wall-thermostat-card` honours the precision of the entity's `target_temp_step`: a 0.25 step shows and sends
  21.25, not 21.3, and every value it sends lands on the step grid. Steps of 1 and 0.5 behave exactly as before.
- HACS resource order: HACS rewrites the first `/hacsfiles/radar-dash/` resource to the radar card on every update,
  so the Horizon and thermostat resources must be added after the HACS download. README and `AGENTS.md` say so and
  explain how to check and fix an existing install; `tools/lovelace-ws.mjs` `inspect` reports it under `warnings`
  and `verify` prints a `WARN:` line.
- `tools/lovelace-ws.mjs inspect` lists a `wall-thermostat-card` resource wherever it is registered.
- README: the "United States only" note applies to the radar and Horizon cards; the thermostat card works anywhere.
- Tests: `npm test` (Node 22+, no dependencies) runs the card and tool tests against `dist/`.

## 1.1.0

- New card: `custom:wall-thermostat-card`, a thermostat dial for one `climate` entity that works on any dashboard.
  Drag, tap or step the target temperature; change the hvac mode and the fan mode. It shares its dial and send
  logic with the Horizon card's thermostat sheet (`wall-horizon-lib.js`). It needs its own resource entry:
  `wall-thermostat-card.js`.
- `tools/lovelace-ws.mjs` knows the third card: `add-resource`, `remove-resource`, `verify` and the by-type lookup
  accept it, and `verify` no longer asks for the radar card's resource on a dashboard that holds only the
  thermostat card.
- `AGENTS.md`: a thermostat-only install path.
- No change to `wall-radar-card` or `wall-horizon-card`.

## 1.0.0 (2026-10-01)

- First public release: `custom:wall-radar-card` (NEXRAD radar loop, US only) and `custom:wall-horizon-card`
  (the full-screen wall layout, as-is), the agent install procedure and `tools/lovelace-ws.mjs`.
