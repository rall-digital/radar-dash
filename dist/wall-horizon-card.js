// wall-horizon-card: a wall display. A full-bleed wall-radar-card with the time, date, outside temperature,
// forecast, room temperatures and TV controls around its edges. Plain JS, no build step.
// Drawn for one 1280 x 800 tablet and scaled to fit; every entity is optional. Pure logic: wall-horizon-lib.js.

const VERSION = new URL(import.meta.url).search;
// The lib and the fonts are fetched with this module's own ?v=, so one deploy busts every cache.
const {
  CALLOUT_DEFAULTS, XBOX_TIMEOUT_MS, callout, calloutGeometry, calloutIcon, conditionIcon, conditionLabel, dateLine,
  designFit, esc, fcScale, fitClock, fitNumber, fontMetrics, forecastRows, hhmm, homePoint, isCalm,
  musicView, musicTakesOver, newestObservedEchoes, num, strongScrim, parseRainWindow, popText, radarConfig, radarFallback, readRadar, roomView,
  scalePct, screenLabel, screenStep, tcol, tempText, toDate, twoLines, volumeToast, xboxInit, xboxStep, xboxView,
  CLIMATE_DEBOUNCE_MS, DIAL, FAN_CHIPS, MODE_CHIPS, MODE_COLORS, SHEET_IDLE_MS, arcPath, chipsFor, climateDue,
  climateInit, climateStep, climateToast, dialAngle, dialCentre, dialDrag, dialLive, dialPoint, dialRange, dialStatus, dialTap,
  fillPath, modeColor, tickPath, STEP_MINUS, STEP_PLUS, clockText, playerView, progressAt, volumeSet, volumeView,
  fireplaceStatus, optionChips, pendingHolds, PENDING_MS, roomHot, sheetZones, shortOptionLabel, timerChips,
} = await import(new URL(`wall-horizon-lib.js${VERSION}`, import.meta.url).href);

// No entity has a default: a block with nothing set renders nothing and its taps do nothing.
const DEFAULTS = {
  height: '100vh',
  temperature_entity: '',
  weather_entity: '',
  rain_window: '',
  sun_entity: 'sun.sun',
  rooms: [],
  // A fireplace's own sheet, after the rooms: only ever entered from the room sheet's tabs. Unset: no tab.
  fireplace: null,
  xbox: { switch: '', now_playing: '' },
  screen: { down: '', up: '', seconds: 45 },
  volume: { down: '', up: '', targets: [], labels: [] },
  select: { remote: '', command: 'select', num_repeats: 1, delay_secs: 0.4, label: 'Apple TV' },
  music: '',
  // A receiver (a media_player) that must be on for the pill and the music sheet, so listening privately on a phone
  // or headphones leaves the wall alone. Unset: only the player's own state matters.
  music_when: '',
  // Open the music sheet by itself while the player is playing, and close it when playback stops or pauses.
  music_takeover: false,
  // The receiver (a media_player) whose volume the music sheet sets, and the loudest level it may set (0 to 1).
  music_volume: '',
  music_volume_max: 1,
  // The data-source credit line along the bottom edge. The tile providers' terms ask for it.
  show_attribution: true,
  calm_drift: true,
  // The weather bubble beside the home dot, and its lead line. Off by default; the callout still drives calm mode.
  show_callout: false,
  // Today's high and low after the condition, top right. Off by default.
  show_high_low: false,
  // The current condition (icon and words), top right. Off by default.
  show_condition: false,
  // Echo pixels at or under this count as none in view (the drawn field is not reliably 0 on a dry day).
  calm_echo_floor: 50,
  callout: { heavy_dbz: CALLOUT_DEFAULTS.heavy_dbz, moderate_dbz: CALLOUT_DEFAULTS.moderate_dbz, hourly_pop: CALLOUT_DEFAULTS.hourly_pop, daily_pop: CALLOUT_DEFAULTS.daily_pop },
  radar: {},
};

// The radar card's interface: data-* attributes (absent or '' means unknown).
const RADAR_ATTRS = ['data-credits', 'data-basemap', 'data-frame', 'data-frames', 'data-forecast-frames', 'data-frame-kind', 'data-echoes', 'data-home-dbz', 'data-now-dbz', 'data-rain-at', 'data-rain-peak-dbz', 'data-home-warnings'];
// Home Assistant may restart under the page: a failed forecast subscription retries, and data this old counts as failed.
const FORECAST_RETRY_MS = 60000;
const FORECAST_STALE_MS = 2 * 3600000;
// Show the last reading instead of "—" when an entity is unavailable, and keep the last good forecast for a day.
const LAST_KNOWN_KEY = 'wall-horizon:last-known';
const FORECAST_CACHE_MS = 24 * 3600000;
function loadLastKnown() {
  try {
    const data = JSON.parse(localStorage.getItem(LAST_KNOWN_KEY) || '{}');
    return { temps: (data && typeof data.temps === 'object' && data.temps) || {}, forecast: (data && data.forecast) || null };
  } catch {
    return { temps: {}, forecast: null };
  }
}
function saveLastKnown(cache) {
  try {
    localStorage.setItem(LAST_KNOWN_KEY, JSON.stringify(cache));
  } catch {
    /* storage unavailable; the next good reading tries again */
  }
}
// The "N° now" label's horizontal limits in dial units: design x 8 (clear of the screen edge) to 690 (10 px short of
// the right column at 700). The dial box starts at design x 70 and draws DIAL.size units in 560 px.
const NOW_X = [((8 - 70) * 460) / 560, ((690 - 70) * 460) / 560];

// The thermostat's three fields per room, and the service each one calls.
const FIELDS = ['temp', 'mode', 'fan'];
const SERVICES = { temp: ['set_temperature', 'temperature'], mode: ['set_hvac_mode', 'hvac_mode'], fan: ['set_fan_mode', 'fan_mode'] };
// The music sheet's volume: a tap on - or + moves it this far, a drag sends at most this often, and a level just set
// is shown for this long while the receiver catches up.
const VOL_STEP = 0.02;
const VOL_SEND_MS = 150;
const VOL_HOLD_MS = 3000;
const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const icon = (name) => `<ha-icon icon="${esc(name)}"></ha-icon>`;
const setHTML = (el, html) => {
  if (el.__html !== html) {
    el.__html = html;
    el.innerHTML = html;
  }
};
const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};

// ---- fonts ------------------------------------------------------------------------------------

const DF = `'Wall Fredoka', Fredoka, system-ui, sans-serif`;
const TF = `'Wall Figtree', Figtree, system-ui, sans-serif`;
const fontUrl = (file) => new URL(`fonts/${file}${VERSION}`, import.meta.url).href;
let fontsReady;

/** @font-face inside a shadow root is ignored, so the rules go into document.head, once. */
function loadFonts() {
  if (!fontsReady) {
    if (!document.head.querySelector('style[data-wall-horizon-fonts]')) {
      const style = document.createElement('style');
      style.dataset.wallHorizonFonts = '';
      style.textContent = `
@font-face { font-family: 'Wall Fredoka'; src: url('${fontUrl('fredoka-latin-wght-normal.woff2')}') format('woff2'); font-weight: 300 700; font-style: normal; font-display: block; }
@font-face { font-family: 'Wall Figtree'; src: url('${fontUrl('figtree-latin-wght-normal.woff2')}') format('woff2'); font-weight: 300 900; font-style: normal; font-display: block; }`;
      document.head.appendChild(style);
    }
    fontsReady = Promise.allSettled([
      document.fonts.load(`650 100px 'Wall Fredoka'`),
      document.fonts.load(`400 42px 'Wall Fredoka'`),
      document.fonts.load(`600 22px 'Wall Figtree'`),
    ]).then((results) => {
      if (results.some((r) => r.status === 'rejected' || !r.value.length)) console.warn('wall-horizon-card: a self-hosted font did not load; falling back to system-ui');
      return document.fonts.ready;
    });
  }
  return fontsReady;
}

let measureCtx;
/** The clock and temperature font's digit metrics, measured on a canvas at 100 px. */
function measureDigits() {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  measureCtx.font = `650 100px ${DF}`;
  const all = measureCtx.measureText('0123456789');
  return fontMetrics({
    digitWidths: [...'0123456789'].map((d) => measureCtx.measureText(d).width),
    colonWidth: measureCtx.measureText(':').width,
    ascent: all.actualBoundingBoxAscent,
    fontAscent: all.fontBoundingBoxAscent,
    fontDescent: all.fontBoundingBoxDescent,
  });
}

// ---- styles -----------------------------------------------------------------------------------
// Everything below #root is drawn in a 1280 x 800 design space (.stage), scaled by min(W/1280, H/800).

const BASE_CSS = `
  :host { display: block; height: var(--wall-horizon-height, 100vh); }
  #root { position: relative; isolation: isolate; width: 100%; height: 100%; overflow: hidden; background: #03060d; color: #f3f6fb;
    font-family: ${TF}; -webkit-font-smoothing: antialiased; user-select: none; -webkit-user-select: none; line-height: 1.2;
    --icon-primary-color: currentColor; }
  .stage { position: absolute; left: 0; top: 0; width: 1280px; height: 800px; transform-origin: 0 0;
    transform: translate(var(--ox, 0px), var(--oy, 0px)) scale(var(--s, 1)); pointer-events: none; }
  .stage button { pointer-events: auto; }
  .abs { position: absolute; }
  .drift { position: absolute; inset: 0; transform-origin: 0 0; }
  /* Leaflet's panes carry z-index 200-1000: the map layer must be its own stacking context, under the overlay. */
  #mapWrap { z-index: 0; }
  #scrims { z-index: 1; }
  #geoWrap { z-index: 2; }
  #ui { z-index: 3; }
  #sheet { position: absolute; inset: 0; z-index: 4; }
  #sheet[hidden] { display: none; }
  /* While the sheet is open only the map runs underneath: the wall's own text would show through the dim. */
  #root.sheet-open #ui, #root.sheet-open #geoWrap { visibility: hidden; }
  #over { z-index: 5; }
  wall-radar-card { position: absolute; inset: 0; display: block;
    --ha-card-border-radius: 0; --ha-card-border-width: 0; --ha-card-box-shadow: none; }
  button { appearance: none; border: 0; background: none; color: inherit; font: inherit; padding: 0; margin: 0;
    cursor: pointer; text-align: inherit; -webkit-tap-highlight-color: transparent; }
  button:focus-visible { outline: 4px solid #9cc2ff; outline-offset: 3px; }
  button:disabled { cursor: default; }
  ha-icon { display: inline-flex; flex: none; width: 1em; height: 1em; --mdc-icon-size: 1em; }
  .vig { left: 0; top: 0; width: 1280px; height: 800px; background: radial-gradient(120% 95% at 56% 45%, rgb(3 6 13 / 0) 42%, rgb(3 6 13 / .42) 72%, rgb(3 6 13 / .78) 100%); }
  .sc-tl { left: 0; top: 0; width: 1000px; height: 470px; background: radial-gradient(85% 100% at 0 0, rgb(3 6 13 / .88) 0, rgb(3 6 13 / .68) 46%, rgb(3 6 13 / .28) 74%, rgb(3 6 13 / 0) 100%); }
  .sc-tr { left: 720px; top: 0; width: 560px; height: 300px; background: radial-gradient(95% 100% at 100% 0, rgb(3 6 13 / .8), rgb(3 6 13 / 0) 80%); }
  /* Over the satellite basemap (bright, busy terrain) the top right gets a larger, darker scrim. */
  #scrims.sat .sc-tr { left: 640px; width: 640px; height: 360px; background: radial-gradient(100% 100% at 100% 0, rgb(3 6 13 / .92), rgb(3 6 13 / .72) 45%, rgb(3 6 13 / 0) 88%); }
  .sc-b { left: 0; top: 500px; width: 1280px; height: 300px; background: linear-gradient(180deg, rgb(3 6 13 / 0) 0, rgb(3 6 13 / .78) 40%, rgb(3 6 13 / .93) 100%); }
  .credit { left: 36px; right: 36px; bottom: 3px; text-align: right; font: 500 10px/12px ${TF}; color: rgb(255 255 255 / .62);
    text-shadow: 0 1px 2px rgb(0 0 0 / .8); pointer-events: none; }
  .credit:empty { display: none; }
  .toast { position: absolute; left: 640px; bottom: 34px; transform: translateX(-50%); background: rgb(8 11 20 / .95);
    border: 1px solid rgb(255 255 255 / .14); color: #fff; font: 600 22px/1.2 ${TF}; padding: 16px 22px; border-radius: 16px;
    box-shadow: 0 12px 34px rgb(0 0 0 / .45); white-space: nowrap; pointer-events: none; }
`;

const TOP_CSS = `
  .num { line-height: 1; white-space: nowrap; font-kerning: none; font-family: ${DF}; font-weight: 650; overflow: visible; }
  .num .dig { display: block; }
  #root:not(.fitted) .num, #root:not(.fitted) .date { visibility: hidden; }
  .clock { left: 36px; top: 34px; text-shadow: 0 4px 40px rgb(0 0 0 / .4); }
  .clock .d { display: inline-block; width: var(--dw, .6em); text-align: center; }
  .clock .c { display: inline-block; width: var(--cw, .3em); text-align: center; }
  .temp { right: 44px; top: 34px; text-shadow: 0 4px 40px rgb(0 0 0 / .4); }
  .date { left: 40px; top: 243px; display: flex; align-items: baseline; gap: 20px; color: #eef3fb; white-space: nowrap;
    font-family: ${DF}; text-shadow: 0 2px 16px rgb(0 0 0 / .6); }
  .date .wd { font-weight: 650; font-size: 66px; line-height: 1; }
  .date .md { font-weight: 400; font-size: 42px; line-height: 1; color: #c3cee0; }
  .cond { right: 46px; top: 214px; display: flex; align-items: center; gap: 16px; font: 600 28px/1 ${TF}; color: #c8d3e6;
    white-space: nowrap; text-shadow: 0 2px 12px rgb(0 0 0 / .6); }
  .cond ha-icon { font-size: 36px; }
  .cond b { font-weight: 750; color: #fff; }
`;

const BOTTOM_CSS = `
  .fc { left: 36px; top: 606px; width: 500px; }
  .fc-row { display: grid; grid-template-columns: 62px 28px 42px minmax(0, 1fr) 42px 40px; align-items: center; column-gap: 8px;
    height: 42px; font-family: ${DF}; font-weight: 500; font-size: 20px; line-height: 1; }
  .fc-row ha-icon { font-size: 26px; color: #dfe8f5; }
  .fc-day { color: #c6d1e3; }
  .fc-lo { text-align: right; color: #9fb0c8; }
  .fc-pop { font: 650 14px/1 ${TF}; color: #8cc6ff; }
  .fc-track { position: relative; display: block; height: 10px; border-radius: 6px; background: rgb(255 255 255 / .1); }
  .fc-bar { position: absolute; top: 0; bottom: 0; border-radius: 6px; }
  .fc-now { position: absolute; top: 50%; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; background: #fff;
    box-shadow: 0 0 0 3px rgb(18 22 38 / .95); }
  .fc-msg { height: 168px; display: flex; align-items: center; font: 600 20px/1 ${TF}; color: #9fb0c8; }
  .rooms { left: 568px; top: 614px; width: 322px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
  .room { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 8px 0; border-radius: 16px; }
  .room ha-icon { font-size: 30px; color: #c6d1e3; }
  /* The room's appliance is on: its icon runs warm. Colour only: no glow, no animation, no size change. */
  .room[data-hot] ha-icon { color: #ff7a3d; }
  .room .t { font-family: ${DF}; font-weight: 650; font-size: 52px; line-height: 1; }
  .room .n { font: 500 18px/1.12 ${TF}; color: #9fb0c8; white-space: nowrap; text-align: center; }
  .hv { position: relative; display: inline-flex; }
  .room[data-h="cool"] .hv::after, .room[data-h="heat"] .hv::after { content: ""; position: absolute; right: -4px; top: -2px;
    width: 10px; height: 10px; border-radius: 50%; box-shadow: 0 0 0 2.5px rgb(20 24 40 / .9); }
  .room[data-h="cool"] .hv::after { background: #5fb6ff; }
  .room[data-h="heat"] .hv::after { background: #ffae45; }
`;

const THEATER_CSS = `
  .theater { left: 904px; top: 612px; width: 340px; display: grid; grid-template-columns: auto 1fr 1fr; gap: 10px; }
  .xbox { grid-column: 3; justify-self: center; position: relative; width: 96px; height: 84px; padding: 0; border: 0; background: none;
    --x-edge: #8e97a8; --x-fill: rgb(70 78 94 / .55); --x-halo: 0; --x-floor: 0; }
  .xbox svg { position: relative; display: block; width: 84px; height: 84px; margin: 0 auto; overflow: visible; }
  .xbox .halo { fill: none; stroke: var(--x-edge); stroke-width: 1.5; stroke-linejoin: round; opacity: var(--x-halo); }
  .xbox .seg { fill: var(--x-fill); stroke: var(--x-edge); stroke-width: .42; stroke-linejoin: round; }
  .xbox .sheen { fill: url(#xbox-sheen); }
  .xbox::before { content: ""; position: absolute; left: -8px; right: -8px; bottom: -14px; height: 30px; border-radius: 50%;
    background: radial-gradient(closest-side, rgb(110 230 40 / .55), rgb(110 230 40 / 0)); opacity: var(--x-floor); }
  .xbox[data-s="on"], .xbox[data-s="starting"] { --x-edge: #a6ff2e; --x-fill: rgb(48 120 14 / .62); --x-halo: .22; --x-floor: 1; }
  .xbox[data-s="starting"] svg, .xbox[data-s="stopping"] svg, .xbox[data-s="starting"]::before { animation: breathe .9s ease-in-out infinite alternate; }
  .xbox:disabled { opacity: .45; }
  @keyframes breathe { from { opacity: 1; } to { opacity: .3; } }
  .scr { position: relative; overflow: hidden; height: 58px; display: flex; align-items: center; justify-content: center; gap: 8px;
    border-radius: 16px; background: rgb(255 255 255 / .06); border: 1px solid rgb(255 255 255 / .1); font: 600 16px/1 ${TF}; color: #c6d1e3; }
  .scr ha-icon { font-size: 34px; }
  .scr-l { height: 58px; display: flex; align-items: center; padding: 0 6px 0 2px; font: 600 17px/1.15 ${TF}; color: #c6d1e3; }
  .scr:disabled { opacity: .45; }
  .scr .bar { position: absolute; left: 0; right: 0; bottom: 0; height: 5px; background: #8db8ff; transform: scaleX(0); transform-origin: 0 50%; }
  .scr[data-run] .bar { animation: fill var(--dur, 45s) linear forwards; animation-delay: var(--dl, 0s); }
  @keyframes fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  .np { grid-column: 1 / -1; box-sizing: border-box; height: 152px; display: flex; align-items: center; gap: 14px; padding: 0 18px; border-radius: 20px;
    background: rgb(255 255 255 / .08); border: 1px solid rgb(255 255 255 / .13); }
  .np .art { width: 72px; height: 72px; flex: none; border-radius: 12px; object-fit: cover; background: rgb(255 255 255 / .1); }
  .np .open { flex: 1 1 auto; min-width: 0; align-self: stretch; display: flex; align-items: center; gap: 14px; }
  .np .xl { flex: 1 1 auto; min-width: 0; }
  .np .xl b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-family: ${DF}; font-weight: 650; font-size: 22px; line-height: 1.15; }
  .np .xl span { display: block; margin-top: 6px; font: 500 16px/1.2 ${TF}; color: #aebbd1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .np .pp { flex: none; width: 64px; height: 64px; border-radius: 50%; background: #eef2f8; color: #0c1424; display: flex; align-items: center; justify-content: center; }
  .np .pp ha-icon { font-size: 34px; }
`;

// The Xbox logo: the path of mdi:microsoft-xbox (Pictogrammers Material Design Icons, Apache-2.0, see LICENSES/), drawn
// as glass with a lit edge. The glow is a wider translucent stroke, not a blur filter.
const XBOX_PATH = 'M6.43,3.72C6.5,3.66 6.57,3.6 6.62,3.56C8.18,2.55 10,2 12,2C13.88,2 15.64,2.5 17.14,3.42C17.25,3.5 17.54,3.69 17.7,3.88C16.25,2.28 12,5.7 12,5.7C10.5,4.57 9.17,3.8 8.16,3.5C7.31,3.29 6.73,3.5 6.46,3.7M19.34,5.21C19.29,5.16 19.24,5.11 19.2,5.06C18.84,4.66 18.38,4.56 18,4.59C17.61,4.71 15.9,5.32 13.8,7.31C13.8,7.31 16.17,9.61 17.62,11.96C19.07,14.31 19.93,16.16 19.4,18.73C21,16.95 22,14.59 22,12C22,9.38 21,7 19.34,5.21M15.73,12.96C15.08,12.24 14.13,11.21 12.86,9.95C12.59,9.68 12.3,9.4 12,9.1C12,9.1 11.53,9.56 10.93,10.17C10.16,10.94 9.17,11.95 8.61,12.54C7.63,13.59 4.81,16.89 4.65,18.74C4.65,18.74 4,17.28 5.4,13.89C6.3,11.68 9,8.36 10.15,7.28C10.15,7.28 9.12,6.14 7.82,5.35L7.77,5.32C7.14,4.95 6.46,4.66 5.8,4.62C5.13,4.67 4.71,5.16 4.71,5.16C3.03,6.95 2,9.35 2,12A10,10 0 0,0 12,22C14.93,22 17.57,20.74 19.4,18.73C19.4,18.73 19.19,17.4 17.84,15.5C17.53,15.07 16.37,13.69 15.73,12.96Z';
const XBOX_LOGO = `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="xbox-sheen" x1="0" y1="0" x2="0" y2="1">`
  + '<stop offset="0" stop-color="#fff" stop-opacity=".24"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>'
  + `<path class="halo" d="${XBOX_PATH}"/><path class="seg" d="${XBOX_PATH}"/><path class="sheen" d="${XBOX_PATH}"/></svg>`;

const CALLOUT_CSS = `
  .home { position: absolute; width: 16px; height: 16px; margin: -8px 0 0 -8px; border-radius: 50%; background: #fff;
    box-shadow: 0 0 0 3px rgb(0 0 0 / .5), 0 0 16px rgb(0 0 0 / .6); }
  .home::after { content: ""; position: absolute; inset: -10px; border-radius: 50%; border: 2px solid rgb(255 255 255 / .8);
    animation: ping 2.6s ease-out infinite; }
  @keyframes ping { 0% { transform: scale(.35); opacity: .9; } 100% { transform: scale(2.4); opacity: 0; } }
  .lead { height: 2px; background: rgb(255 255 255 / .75); transform-origin: 0 50%; }
  .call { display: flex; align-items: center; gap: 14px; padding: 12px 24px 12px 16px; border-radius: 999px; background: rgb(5 9 18 / .84);
    border: 1px solid rgb(255 255 255 / .16); box-shadow: 0 10px 30px rgb(0 0 0 / .35); }
  .call > ha-icon { font-size: 34px; color: #8ec9ff; }
  .call .txt { min-width: 0; }
  .call b { display: block; font-family: ${DF}; font-weight: 650; font-size: 29px; line-height: 1; text-wrap: balance; }
  .call span { display: block; margin-top: 5px; font: 500 15px/1.1 ${TF}; color: #aebbd1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .call span:empty { display: none; }
  #root.nocall .call, #root.nocall .lead { display: none; }
  #root.drifting .drift { animation: drift 80s ease-in-out infinite alternate; will-change: transform; }
  @keyframes drift { from { transform: none; } to { transform: translate(calc(-70px * var(--s, 1)), calc(-26px * var(--s, 1))) scale(1.06); } }
  @media (prefers-reduced-motion: reduce) {
    #root .drift, .home::after, .xbox svg, .xbox::before { animation: none !important; }
  }
`;

const SHEET_CSS = `
  .sh-bg { position: absolute; inset: 0; background: rgb(3 6 13 / .84); }
  .sh-tabs { left: 40px; top: 30px; display: flex; gap: 12px; }
  .tab { padding: 16px 28px; border-radius: 999px; background: rgb(5 9 18 / .84); border: 1px solid rgb(255 255 255 / .16);
    font: 600 26px/1 ${TF}; color: #c8d3e6; white-space: nowrap; }
  .tab[aria-pressed="true"] { background: #f3f6fb; border-color: #f3f6fb; color: #07101f; font-weight: 700; }
  .tab[data-na] { opacity: .45; }
  .sh-x { right: 30px; top: 22px; width: 84px; height: 84px; border-radius: 50%; background: rgb(255 255 255 / .08);
    border: 1px solid rgb(255 255 255 / .2); display: flex; align-items: center; justify-content: center; font: 500 42px/1 ${TF}; }
  .sh-dial { left: 70px; top: 150px; width: 560px; height: 560px; pointer-events: auto; }
  .sh-dial svg { position: absolute; inset: 0; overflow: visible; touch-action: none; }
  .d-face { fill: rgb(5 9 18 / .6); }
  .d-track { fill: none; stroke: rgb(255 255 255 / .12); stroke-width: 30; stroke-linecap: round; }
  .d-ticks { fill: none; stroke: rgb(255 255 255 / .28); stroke-width: 2; }
  .d-glow { fill: none; stroke: var(--mc); stroke-width: 54; stroke-linecap: round; opacity: .18; }
  .d-fill { fill: none; stroke: var(--mc); stroke-width: 30; stroke-linecap: round; }
  .d-now { fill: #fff; opacity: .85; }
  .d-nowt { fill: #aebbd1; font: 700 17px ${TF}; dominant-baseline: middle; }
  .d-end { fill: #7d8aa3; font: 700 18px ${TF}; text-anchor: middle; }
  .d-knob { fill: #fff; stroke: rgb(3 6 13 / .5); stroke-width: 4; }
  .d-ring { fill: none; stroke: var(--mc); stroke-width: 4; }
  .d-ring.sending { opacity: .35; animation: breathe .9s ease-in-out infinite alternate; }
  .d-num { position: absolute; left: 0; right: 0; top: 150px; text-align: center; font-family: ${DF}; font-weight: 650;
    font-size: 220px; line-height: 1; letter-spacing: -4px; pointer-events: none; }
  .d-status { position: absolute; left: 40px; right: 40px; top: 382px; text-align: center; font: 600 30px/1 ${DF};
    color: var(--mc); white-space: nowrap; pointer-events: none; }
  .d-step { position: absolute; top: 420px; width: 96px; height: 96px; border-radius: 50%; background: rgb(255 255 255 / .07);
    border: 2px solid rgb(255 255 255 / .24); display: flex; align-items: center; justify-content: center; font: 500 70px/1 ${DF}; }
  .d-step[data-d="-1"] { left: 170px; }
  .d-step[data-d="1"] { left: 294px; }
  .d-step svg { position: static; inset: auto; overflow: hidden; width: 40px; height: 40px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; }
  .d-step:disabled { opacity: .35; }
  .sh-dial[data-live="false"] svg, .sh-dial[data-live="false"] .d-num { opacity: .45; }
  .d-num.dim { opacity: .45; }
  /* Three fireplace facts are longer than a room's mode line: one step down keeps it clear of the knob. */
  .d-status.fire { font-size: 25px; }
  .sh-col { left: 700px; top: 170px; width: 540px; pointer-events: auto; }
  /* A hidden row must not keep its grid/flex display: the class rules above would win over [hidden]. */
  .sh-col [hidden] { display: none; }
  .sh-name { font-family: ${DF}; font-weight: 650; font-size: 60px; line-height: 1; white-space: nowrap; }
  .sh-lbl { margin-top: 44px; font: 700 18px/1 ${TF}; letter-spacing: 2px; color: #7d8aa3; }
  .sh-lbl.fan { margin-top: 34px; }
  .sh-modes, .sh-fans { margin-top: 14px; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .sh-fans { grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
  .chip { position: relative; height: 78px; border-radius: 22px; background: rgb(5 9 18 / .84); border: 1px solid rgb(255 255 255 / .16);
    display: flex; align-items: center; justify-content: center; gap: 10px; font: 600 26px/1 ${TF}; color: #c8d3e6; }
  .sh-fans .chip { height: 68px; border-radius: 20px; font-size: 24px; }
  .chip i { width: 12px; height: 12px; border-radius: 50%; background: var(--c); }
  .chip[aria-pressed="true"] { background: color-mix(in srgb, var(--c) 26%, transparent); border: 2px solid var(--c); color: #fff; font-weight: 700; }
  .chip[data-pending]::after { content: ""; position: absolute; inset: -6px; border-radius: 26px; border: 2px solid var(--c);
    animation: breathe .9s ease-in-out infinite alternate; }
  .chip:disabled { opacity: .4; }
  /* The fireplace's sheet: its own block over the room column, so the room markup is never rebuilt. */
  .sh-fire { position: absolute; left: 0; top: 0; width: 540px; }
  .sh-fire[hidden] { display: none; }
  .sh-fire .row3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
  .sh-fire .row5 { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
  .sh-fire .chip { height: 64px; border-radius: 20px; font-size: 24px; padding: 0 8px; }
  /* Three cells must hold "Thermostat": one step down keeps it clear of the edges. */
  .sh-fire .row3 .chip { font-size: 21px; }
  .sh-fire .sh-lbl { margin-top: 22px; }
  @media (prefers-reduced-motion: reduce) {
    .d-ring.sending, .chip[data-pending]::after { animation: none; }
  }
`;

const MUSIC_CSS = `
  #music { position: absolute; inset: 0; z-index: 4; --mc: #1ed760; }
  #music[hidden] { display: none; }
  #root.sheet-open #ui, #root.sheet-open #geoWrap { visibility: hidden; }
  .m-art { left: 70px; top: 150px; width: 540px; height: 540px; border-radius: 28px; object-fit: cover; background: rgb(255 255 255 / .08);
    box-shadow: 0 24px 60px rgb(0 0 0 / .5); }
  .m-col { left: 700px; top: 150px; width: 540px; pointer-events: auto; }
  .m-title { font-family: ${DF}; font-weight: 650; font-size: 46px; line-height: 1.1; display: -webkit-box; -webkit-box-orient: vertical;
    -webkit-line-clamp: 2; overflow: hidden; }
  .m-artist { margin-top: 12px; font: 600 28px/1.2 ${TF}; color: #c8d3e6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .m-album { margin-top: 6px; font: 500 22px/1.2 ${TF}; color: #7d8aa3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .m-prog { margin-top: 30px; height: 8px; border-radius: 4px; background: rgb(255 255 255 / .14); overflow: hidden; }
  .m-prog i { display: block; height: 100%; width: 100%; background: var(--mc); transform: scaleX(0); transform-origin: 0 50%; }
  .m-times { margin-top: 10px; display: flex; justify-content: space-between; font: 600 20px/1 ${TF}; color: #7d8aa3; }
  .m-times:empty, .m-prog[hidden] { display: none; }
  .m-tr { margin-top: 22px; display: flex; align-items: center; justify-content: center; gap: 36px; }
  .m-btn { width: 96px; height: 96px; border-radius: 50%; background: rgb(255 255 255 / .07); border: 2px solid rgb(255 255 255 / .24);
    display: flex; align-items: center; justify-content: center; }
  .m-btn ha-icon { font-size: 50px; }
  .m-btn.play { width: 124px; height: 124px; background: #f3f6fb; border-color: #f3f6fb; color: #07101f; }
  .m-btn.play ha-icon { font-size: 70px; }
  .m-btn:disabled { opacity: .35; }
  .m-lbl { margin-top: 30px; font: 700 18px/1 ${TF}; letter-spacing: 2px; color: #7d8aa3; display: flex; align-items: center; gap: 14px; }
  .m-lbl b { flex: 1 1 auto; min-width: 0; font: 700 18px/1 ${TF}; color: #c8d3e6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .m-mute { flex: none; height: 52px; padding: 0 20px; border-radius: 999px; display: flex; align-items: center; gap: 8px; background: rgb(5 9 18 / .84);
    border: 1px solid rgb(255 255 255 / .16); font: 600 22px/1 ${TF}; letter-spacing: 0; color: #c8d3e6; }
  .m-mute ha-icon { font-size: 28px; }
  .m-mute[aria-pressed="true"] { background: color-mix(in srgb, #ff6b6b 26%, transparent); border: 2px solid #ff6b6b; color: #fff; }
  .m-mute:disabled { opacity: .4; }
  .m-btn svg { width: 40px; height: 40px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; }
  .m-vol { margin-top: 14px; display: flex; align-items: center; gap: 16px; }
  .m-vol .m-btn { width: 80px; height: 80px; flex: none; }
  .m-vol .m-btn ha-icon { font-size: 40px; }
  .m-vol .m-btn[aria-pressed="true"] { background: color-mix(in srgb, #ff6b6b 26%, transparent); border-color: #ff6b6b; }
  .m-slider { flex: 1 1 auto; height: 80px; position: relative; touch-action: none; pointer-events: auto; }
  .m-slider::before { content: ""; position: absolute; left: 0; right: 0; top: 29px; height: 22px; border-radius: 11px; background: rgb(255 255 255 / .12); }
  .m-fill { position: absolute; left: 0; top: 29px; height: 22px; border-radius: 11px; background: var(--mc); width: calc(28px + (100% - 56px) * var(--f, 0)); }
  .m-knob { position: absolute; top: 12px; width: 56px; height: 56px; left: calc((100% - 56px) * var(--f, 0)); border-radius: 50%; background: #fff;
    border: 4px solid rgb(3 6 13 / .5); box-sizing: border-box; }
  .m-slider[data-live="false"] { opacity: .4; }
  .m-slider.sending .m-knob { box-shadow: 0 0 0 5px color-mix(in srgb, var(--mc) 40%, transparent); }
  .m-pct { width: 90px; flex: none; text-align: right; font: 650 36px/1 ${DF}; }
  .m-note { margin-top: 12px; font: 600 20px/1.2 ${TF}; color: #7d8aa3; min-height: 20px; }
`;

const TEMPLATE = `
  <div id="root">
    <div class="drift" id="mapWrap"></div>
    <div class="stage" id="scrims"><div class="abs vig"></div><div class="abs sc-tl"></div><div class="abs sc-tr"></div><div class="abs sc-b"></div></div>
    <div class="drift" id="geoWrap"><div class="stage" id="geo">
      <div class="abs lead" id="lead"></div>
      <div class="home" id="home"></div>
      <div class="abs call" id="call"><ha-icon id="callIcon"></ha-icon><div class="txt" id="callTxt"><b id="callHead"></b><span id="callSub"></span></div></div>
    </div></div>
    <div class="stage" id="ui">
      <button type="button" class="abs num clock" id="clock" data-act="select" aria-label="Clock."><span class="dig" id="clockDig"><span class="d">0</span><span class="d">0</span><span class="c">:</span><span class="d">0</span><span class="d">0</span></span></button>
      <button type="button" class="abs date" id="date" data-act="vol" data-dir="down"><span class="wd" id="wd"></span><span class="md" id="md"></span></button>
      <button type="button" class="abs num temp" id="temp" data-act="vol" data-dir="up"><span class="dig" id="tempDig">—</span></button>
      <div class="abs cond" id="cond"></div>
      <div class="abs fc" id="fc"></div>
      <div class="abs rooms" id="rooms"></div>
      <div class="abs theater" id="theater"></div>
      <div class="abs credit" id="credit"></div>
    </div>
    <div id="sheet" hidden>
      <div class="sh-bg" data-act="close"></div>
      <div class="stage">
        <div class="abs sh-tabs" id="shTabs"></div>
        <button type="button" class="abs sh-x" data-act="close" aria-label="Close">✕</button>
        <div class="abs sh-dial" id="shDial">
          <svg id="shSvg" viewBox="0 0 ${DIAL.size} ${DIAL.size}" width="560" height="560">
            <circle class="d-face" cx="${DIAL.cx}" cy="${DIAL.cy}" r="${DIAL.r}"></circle>
            <path class="d-track" id="dTrack"></path>
            <path class="d-ticks" id="dTicks"></path>
            <path class="d-glow" id="dGlow"></path>
            <path class="d-fill" id="dFill"></path>
            <g id="dNow"><circle class="d-now" r="7"></circle><text class="d-nowt" id="dNowT"></text></g>
            <text class="d-end" id="dMin"></text><text class="d-end" id="dMax"></text>
            <g id="dHandle"><circle class="d-ring" id="dRing" r="36"></circle><circle class="d-knob" r="28"></circle></g>
          </svg>
          <div class="d-num" id="dNum"></div>
          <div class="d-status" id="dStatus"></div>
          <button type="button" class="d-step" data-act="step" data-d="-1" aria-label="One degree down">${STEP_MINUS}</button>
          <button type="button" class="d-step" data-act="step" data-d="1" aria-label="One degree up">${STEP_PLUS}</button>
        </div>
        <div class="abs sh-col">
          <div class="sh-name" id="shName"></div>
          <div class="sh-lbl" id="shLblMode">MODE</div>
          <div class="sh-modes" id="shModes"></div>
          <div class="sh-lbl fan" id="shLblFan">FAN</div>
          <div class="sh-fans" id="shFans"></div>
          <div class="sh-fire" id="shFire" hidden></div>
        </div>
      </div>
    </div>
    <div id="music" hidden>
      <div class="sh-bg" data-act="close"></div>
      <div class="stage">
        <button type="button" class="abs sh-x" data-act="close" aria-label="Close">✕</button>
        <img class="abs m-art" id="mArt" alt="">
        <div class="abs m-col">
          <div class="m-title" id="mTitle"></div>
          <div class="m-artist" id="mArtist"></div>
          <div class="m-album" id="mAlbum"></div>
          <div class="m-prog" id="mProg"><i id="mBar"></i></div>
          <div class="m-times" id="mTimes"></div>
          <div class="m-tr">
            <button type="button" class="m-btn" data-act="m-prev" aria-label="Previous track"><ha-icon icon="mdi:skip-previous"></ha-icon></button>
            <button type="button" class="m-btn play" id="mPlay" data-act="music" aria-label="Pause"><ha-icon icon="mdi:pause"></ha-icon></button>
            <button type="button" class="m-btn" data-act="m-next" aria-label="Next track"><ha-icon icon="mdi:skip-next"></ha-icon></button>
          </div>
          <div id="mVolBox">
            <div class="m-lbl"><span>VOLUME</span><b id="mVolName"></b><button type="button" class="m-mute" id="mMute" data-act="m-mute" aria-pressed="false"><ha-icon icon="mdi:volume-off"></ha-icon>Mute</button></div>
            <div class="m-vol">
              <button type="button" class="m-btn" data-act="m-vol" data-d="-1" aria-label="Volume down">${STEP_MINUS}</button>
              <div class="m-slider" id="mSlider" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100"><div class="m-fill" id="mFill"></div><div class="m-knob" id="mKnob"></div></div>
              <button type="button" class="m-btn" data-act="m-vol" data-d="1" aria-label="Volume up">${STEP_PLUS}</button>
              <div class="m-pct" id="mPct"></div>
            </div>
            <div class="m-note" id="mNote"></div>
          </div>
        </div>
      </div>
    </div>
    <div class="stage" id="over"></div>
  </div>`;

// ---- the card -----------------------------------------------------------------------------------

class WallHorizonCard extends (globalThis.HTMLElement ?? class {}) {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._built = false;
    this._deps = {};
    this._xbox = xboxInit(undefined);
    this._screen = { dir: null, t0: 0 };
    this._forecast = null;
    this._forecastFailed = false;
    this._lastKnown = loadLastKnown();
    this._radarSummary = null;
    this._echoes = undefined;
    this._rule = 0;
    this._clim = {};
    this._sheet = null;
    // The fireplace's chips: one request per entity, held until the entity agrees or the window closes.
    this._pend = new Map();
    this._pendTimer = null;
    this._music = false;
    this._musicDismissed = false;
    this._drag = null;
    this.shadowRoot.addEventListener('click', (e) => this._onClick(e));
    this.shadowRoot.addEventListener('pointerdown', (e) => this._onPointerDown(e));
  }

  static getStubConfig() {
    return { rooms: [] };
  }

  setConfig(config) {
    if (!config || typeof config !== 'object') throw new Error('wall-horizon-card: missing config');
    const c = { ...DEFAULTS, ...config };
    for (const k of ['xbox', 'screen', 'volume', 'select', 'callout']) c[k] = { ...DEFAULTS[k], ...(config[k] || {}) };
    if (!c.radar || typeof c.radar !== 'object' || Array.isArray(c.radar)) throw new Error('wall-horizon-card: radar must be a mapping of wall-radar-card options');
    if (!Array.isArray(c.rooms) || c.rooms.length > 3 || c.rooms.some((r) => !r || typeof r.entity !== 'string' || (r.hot_when !== undefined && typeof r.hot_when !== 'string'))) {
      throw new Error('wall-horizon-card: rooms must be a list of up to 3 { entity, icon, name, hot_when }');
    }
    // The fireplace's own sheet, reached from the room sheet's tabs. Only entity is required.
    if (config.fireplace != null) {
      const f = config.fireplace;
      if (typeof f !== 'object' || Array.isArray(f)) throw new Error('wall-horizon-card: fireplace must be a mapping');
      if (typeof f.entity !== 'string' || !f.entity) throw new Error('wall-horizon-card: fireplace.entity is required');
      for (const k of ['name', 'icon', 'power', 'burning', 'flame', 'fan', 'timer', 'timer_remaining', 'cold', 'hot', 'fan_running', 'receiving']) {
        if (f[k] !== undefined && typeof f[k] !== 'string') throw new Error(`wall-horizon-card: fireplace.${k} must be a string`);
      }
      c.fireplace = { ...f, name: f.name || 'Fireplace' };
    }
    c.screen.seconds = Number(c.screen.seconds);
    if (!(c.screen.seconds > 0)) throw new Error('wall-horizon-card: screen.seconds must be a positive number');
    for (const k of Object.keys(DEFAULTS.callout)) {
      c.callout[k] = Number(c.callout[k]);
      if (!Number.isFinite(c.callout[k])) throw new Error(`wall-horizon-card: callout.${k} must be a number`);
    }
    if (!Array.isArray(c.volume.targets) || c.volume.targets.some((t) => typeof t !== 'string')) throw new Error('wall-horizon-card: volume.targets must be a list of media_player entities');
    if (!Array.isArray(c.volume.labels)) throw new Error('wall-horizon-card: volume.labels must be a list of names, one per target');
    if (typeof c.music_volume !== 'string') throw new Error('wall-horizon-card: music_volume must be a media_player entity');
    if (typeof c.music_when !== 'string') throw new Error('wall-horizon-card: music_when must be a media_player entity');
    c.music_volume_max = Number(c.music_volume_max);
    if (!(c.music_volume_max > 0 && c.music_volume_max <= 1)) throw new Error('wall-horizon-card: music_volume_max must be a number above 0 and up to 1');
    c.calm_echo_floor = Number(c.calm_echo_floor);
    if (!(c.calm_echo_floor >= 0)) throw new Error('wall-horizon-card: calm_echo_floor must be a number, 0 or more');
    // HA re-sends an identical config on many re-renders; only rebuild when it changed.
    if (this._config && JSON.stringify(this._config) === JSON.stringify(c)) return;
    const prevWeather = this._config?.weather_entity;
    this._config = c;
    if (prevWeather && prevWeather !== c.weather_entity) {
      // A new weather entity: drop the old subscription and its data, then subscribe to the new one.
      this._unsubscribe();
      this._forecast = null;
      this._forecastFailed = false;
      this._lastKnown.forecast = null;
      saveLastKnown(this._lastKnown);
    }
    // The rain threshold is the radar card's own echo_dbz, so rule 2, rule 3 and calm mode agree.
    this._thresholds = { ...c.callout, rain_dbz: num(c.radar.echo_dbz) ?? CALLOUT_DEFAULTS.rain_dbz };
    this.style.setProperty('--wall-horizon-height', c.height);
    if (this._built || this.isConnected) this._build();
    this._subscribe();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._radar) this._radar.hass = hass;
    if (!this._config) return;
    const xs = this._config.xbox.switch ? hass.states[this._config.xbox.switch]?.state : undefined;
    if (xs !== this._xboxEntity) {
      this._xboxEntity = xs;
      this._setXbox({ type: 'entity', value: xs }, false);
    }
    for (const r of this._config.rooms) this._feedClimate(r.entity, hass.states[r.entity]);
    if (this._config.fireplace) this._feedClimate(this._config.fireplace.entity, hass.states[this._config.fireplace.entity]);
    if (!this._built) return;
    this._subscribe();
    this._render();
  }

  getCardSize() {
    return 12;
  }

  connectedCallback() {
    if (!this._config) return;
    if (!this._built) this._build();
    this._tick();
    clearInterval(this._clock);
    this._clock = setInterval(() => this._tick(), 1000);
    this._subscribe();
    this._climSchedule();
  }

  disconnectedCallback() {
    clearInterval(this._clock);
    this._clock = null;
    this._closeSheet();
    this._closeMusic();
    clearTimeout(this._climTimer);
    this._climTimer = null;
    this._unsubscribe();
  }

  // ---- build ------------------------------------------------------------------------------------

  _build() {
    this._built = true;
    this._deps = {};
    this._shown = null;
    this._dayKey = null;
    this._observer?.disconnect();
    this._resizeObserver?.disconnect();
    this._radar = null;
    this._sheet = null;
    this._music = false;
    this._musicDismissed = false;
    this._drag = null;
    this._vdrag = null;
    this._vol = null;
    clearTimeout(this._idleTimer);
    clearTimeout(this._volTimer);
    this.shadowRoot.innerHTML = `<style>${BASE_CSS}${TOP_CSS}${BOTTOM_CSS}${THEATER_CSS}${CALLOUT_CSS}${SHEET_CSS}${MUSIC_CSS}</style>${TEMPLATE}`;
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = {};
    for (const id of ['root', 'scrims', 'mapWrap', 'home', 'lead', 'call', 'callIcon', 'callTxt', 'callHead', 'callSub', 'ui', 'clock', 'clockDig', 'date', 'wd', 'md', 'temp', 'tempDig', 'cond', 'fc', 'rooms', 'theater', 'credit',
      'sheet', 'over', 'shTabs', 'shDial', 'shSvg', 'dTrack', 'dTicks', 'dGlow', 'dFill', 'dNow', 'dNowT', 'dMin', 'dMax', 'dHandle', 'dRing',
      'dNum', 'dStatus', 'shName', 'shModes', 'shFans', 'shFire', 'shLblMode', 'shLblFan',
      'music', 'mArt', 'mTitle', 'mArtist', 'mAlbum', 'mProg', 'mBar', 'mTimes', 'mPlay', 'mVolBox', 'mVolName', 'mMute', 'mSlider', 'mFill', 'mKnob', 'mPct', 'mNote']) this._el[id] = $(id);
    this._el.steps = [...this._el.shDial.querySelectorAll('.d-step')];
    this._el.mVolBtns = [...this._el.music.querySelectorAll('[data-act="m-vol"]')];
    this._el.root.classList.toggle('nocall', this._config.show_callout !== true);
    // lostpointercapture ends a drag like pointerup: the tablet can drop a finger's pointerup.
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) this._el.shSvg.addEventListener(type, (e) => this._onDrag(e));
    const sl = this._el.mSlider;
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) sl.addEventListener(type, (e) => this._onVolDrag(e));
    sl.addEventListener('keydown', (e) => {
      const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      this._volStep(d);
    });
    this._el.digits = [...this._el.clockDig.querySelectorAll('.d')].map((d) => d.firstChild);
    this._resizeObserver = new ResizeObserver(([e]) => this._onResize(e.contentRect.width, e.contentRect.height));
    this._resizeObserver.observe(this._el.root);
    this._labelTaps();
    this._fit();
    this._mountRadar();
    this._tick();
    if (this._hass) this._render();
  }

  /** The clock, date and temperature are hidden buttons: each says what its tap does, or nothing when it does nothing. */
  _labelTaps() {
    const c = this._config;
    const cmd = String(c.select.command);
    this._selectName = cmd.charAt(0).toUpperCase() + cmd.slice(1);
    this._tapNote = {
      clock: c.select.remote ? ` Sends ${this._selectName} to the ${c.select.label}.` : '',
      down: c.volume.down ? ' Turns the volume down.' : '',
      up: c.volume.up ? ' Turns the volume up.' : '',
    };
    this._el.clock.setAttribute('aria-label', `Clock.${this._tapNote.clock}`);
    this._el.clock.style.cursor = c.select.remote ? '' : 'default';
    this._el.date.style.cursor = c.volume.down ? '' : 'default';
    this._el.temp.style.cursor = c.volume.up ? '' : 'default';
  }

  async _mountRadar() {
    const gen = (this._gen = (this._gen || 0) + 1);
    await customElements.whenDefined('wall-radar-card');
    if (gen !== this._gen) return;
    const el = document.createElement('wall-radar-card');
    // The layout's bottom shade covers the map's own credit control, so Horizon draws the credit itself (_onRadar).
    const cfg = { ...radarConfig(this._config.radar), show_attribution: false };
    try {
      el.setConfig(cfg);
    } catch (err) {
      const fallback = radarFallback(cfg);
      if (!fallback) {
        console.error('wall-horizon-card: wall-radar-card rejected its config', err);
        return;
      }
      console.warn(`wall-horizon-card: wall-radar-card rejected basemap "${cfg.basemap}" (${err.message}); using its default basemap`);
      try {
        el.setConfig(fallback);
      } catch (err2) {
        console.error('wall-horizon-card: wall-radar-card rejected its config', err2);
        return;
      }
    }
    if (this._hass) el.hass = this._hass;
    // An older wall-radar-card ignores home_position and keeps its centre in the middle.
    this._radarSupportsHome = 'home_position' in (el.constructor.getStubConfig?.() || {});
    this._radar = el;
    this._el.mapWrap.appendChild(el);
    this._observer = new MutationObserver(() => this._onRadar());
    this._observer.observe(el, { attributes: true, attributeFilter: RADAR_ATTRS });
    this._onRadar();
    this._layoutGeo();
  }

  _onResize(W, H) {
    if (!W || !H) return;
    this._size = { W, H };
    const f = designFit(W, H);
    const st = this._el.root.style;
    st.setProperty('--s', String(f.s));
    st.setProperty('--ox', `${f.ox}px`);
    st.setProperty('--oy', `${f.oy}px`);
    this._layoutGeo();
  }

  async _fit() {
    await loadFonts();
    if (!this._el) return;
    const m = measureDigits();
    const clock = fitClock(m, 208, 680);
    const temp = fitNumber(m, 150);
    const place = (btn, dig, f) => {
      btn.style.height = `${f.digitH.toFixed(2)}px`;
      btn.style.fontSize = `${f.size.toFixed(2)}px`;
      dig.style.marginTop = `${(-f.shift).toFixed(2)}px`;
    };
    place(this._el.clock, this._el.clockDig, clock);
    this._el.clock.style.setProperty('--dw', `${m.dw}em`);
    this._el.clock.style.setProperty('--cw', `${m.cw}em`);
    place(this._el.temp, this._el.tempDig, temp);
    // The date's top sits 20 px under the bottom of the clock digits (digit top 34).
    this._el.date.style.top = `${(34 + clock.digitH + 20).toFixed(2)}px`;
    this._el.root.classList.add('fitted');
    this.dataset.fitted = '';
  }

  // ---- render -----------------------------------------------------------------------------------

  /** Each region re-renders only when one of its inputs changed (HA replaces a state object when it changes). */
  _render() {
    const h = this._hass;
    if (!h || !this._built) return;
    const c = this._config;
    const st = (id) => (id ? h.states[id] : undefined);
    this._syncMusic();
    this._region('temp', [st(c.temperature_entity)], () => this._renderTemp());
    this._region('cond', [st(c.weather_entity), st(c.sun_entity), this._forecast, this._dayKey], () => this._renderCond());
    this._region('fc', [st(c.temperature_entity), this._forecast, this._forecastFailed, this._dayKey], () => this._renderForecast());
    this._region('rooms', c.rooms.flatMap((r) => [st(r.entity), st(r.hot_when)]), () => this._renderRooms());
    this._region('theater', [st(c.music), st(c.music_when), st(c.xbox.now_playing), this._xbox, this._screen], () => this._renderTheater());
    if (this._sheet !== null) {
      const zones = sheetZones(c);
      const z = zones[this._sheet];
      const cl = z ? this._clim[z.entity] : undefined;
      const f = c.fireplace;
      this._region('sheet', [
        this._sheet, ...zones.map((q) => st(q.entity)), cl?.temp, cl?.mode, cl?.fan,
        ...(f ? [st(f.power), st(f.burning), st(f.flame), st(f.fan), st(f.timer), st(f.timer_remaining), st(f.cold), st(f.hot), st(f.fan_running), st(f.receiving)] : []),
      ], () => this._renderSheet());
    }
    if (this._music) this._region('music', [st(c.music), st(c.music_volume), this._vol], () => this._renderMusic());
    this._region('callout', [st(c.weather_entity), st(c.sun_entity), st(c.rain_window), this._forecast, this._forecastFailed, this._radarSummary, this._minute], () => this._renderCallout());
  }

  _region(name, deps, fn) {
    const last = this._deps[name];
    if (last && last.length === deps.length && last.every((d, i) => d === deps[i])) return;
    this._deps[name] = deps;
    fn();
  }

  // ---- top: clock, date, temperature, condition -------------------------------------------------

  /** Checks every second; touches the digit text nodes only when the minute changes. */
  _tick() {
    if (!this._el) return;
    if (this._music) this._paintProgress();
    const now = new Date();
    const t = hhmm(now);
    if (t === this._shown) return;
    this._shown = t;
    [t[0], t[1], t[3], t[4]].forEach((ch, i) => {
      if (this._el.digits[i].data !== ch) this._el.digits[i].data = ch;
    });
    const d = dateLine(now);
    const day = `${d.weekday} ${d.monthDay}`;
    if (day !== this._dayKey) {
      this._dayKey = day;
      setText(this._el.wd, d.weekday);
      setText(this._el.md, d.monthDay);
      this._el.date.setAttribute('aria-label', `${d.weekday}, ${d.monthDay}.${this._tapNote.down}`);
    }
    this._minute = t;
    this._checkStale();
    this._render();
  }

  _renderTemp() {
    const id = this._config.temperature_entity;
    const cache = this._lastKnown;
    const live = id ? num(this._hass.states[id]?.state) : null;
    if (id && live !== null) {
      cache.temps[id] = live;
      saveLastKnown(cache);
    }
    const shown = id ? (live !== null ? live : num(cache.temps[id])) : null;
    const t = id ? tempText(shown) : '';
    const stale = !!id && live === null && shown !== null;
    setText(this._el.tempDig, t);
    this._el.temp.classList.toggle('stale', stale);
    this._el.temp.setAttribute('aria-label', id ? `Outside, ${t === '—' ? 'unavailable' : `${t.replace('°', ' degrees')}${stale ? ' (last known)' : ''}`}.${this._tapNote.up}` : `Temperature.${this._tapNote.up}`);
  }

  _renderCond() {
    const h = this._hass;
    const c = this._config;
    const w = h.states[c.weather_entity];
    const label = c.show_condition === true ? conditionLabel(w?.state) : '';
    const cache = this._lastKnown;
    const fresh = Array.isArray(this._forecast?.daily) && this._forecast.daily.length > 0;
    const cached = cache.forecast && Date.now() - (cache.forecast.at || 0) <= FORECAST_CACHE_MS ? cache.forecast.daily : null;
    const daily = fresh ? this._forecast.daily : cached;
    const first = daily ? forecastRows(daily, new Date(), 1)[0] : null;
    const today = c.show_high_low === true && first?.label === 'Today' ? first : null;
    const night = h.states[c.sun_entity]?.state === 'below_horizon';
    setHTML(this._el.cond, `${label ? `${icon(conditionIcon(w.state, night))}<span>${esc(label)}</span>` : ''}${today ? `<b>↑ ${today.hi}°</b><b>↓ ${today.lo}°</b>` : ''}`);
  }

  /**
   * The hidden volume taps. volume.up / volume.down are scripts that pick their own player; the toast reads the level
   * of the first target that is on, else the last one (two targets: the first when it is on, else the second).
   * No script set: the tap does nothing. No targets: the toast says only "Volume up" or "Volume down".
   */
  async _volume(dir) {
    const c = this._config;
    const script = dir === 'up' ? c.volume.up : c.volume.down;
    if (!script) return;
    const targets = c.volume.targets;
    const on = targets.findIndex((t) => this._hass.states[t]?.state === 'on');
    const i = on >= 0 ? on : targets.length - 1;
    const target = targets[i];
    const label = c.volume.labels[i] || (target && this._hass.states[target]?.attributes?.friendly_name) || 'speaker';
    const ok = await this._call('script', 'turn_on', {}, { entity_id: script }, null, `Couldn't reach the ${label}`);
    if (!ok) return;
    await new Promise((r) => setTimeout(r, 500));
    this._toast(volumeToast(label, dir, target ? this._hass.states[target]?.attributes?.volume_level : null));
  }

  // ---- bottom: forecast and rooms ---------------------------------------------------------------

  /** Weather entities no longer carry a forecast attribute: subscribe to daily and hourly forecasts. */
  _subscribe() {
    if (this._subs || this._retryTimer || !this.isConnected || !this._hass?.connection) return;
    const entity_id = this._config.weather_entity;
    if (!entity_id) return; // no weather entity: no forecast rows, no condition line
    // Messages and results from an older subscription (unsubscribed, failed or replaced) are ignored.
    const gen = (this._subGen = (this._subGen || 0) + 1);
    const parts = { daily: null, hourly: null };
    const sub = (forecast_type) =>
      this._hass.connection.subscribeMessage((msg) => {
        if (gen !== this._subGen) return;
        parts[forecast_type] = Array.isArray(msg?.forecast) ? msg.forecast : [];
        this._forecast = { daily: parts.daily || [], hourly: parts.hourly || [] };
        this._forecastAt = Date.now();
        this._forecastFailed = false;
        this._render();
      }, { type: 'weather/subscribe_forecast', entity_id, forecast_type });
    this._subs = Promise.allSettled([sub('daily'), sub('hourly')]).then((results) => {
      const unsubs = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (gen !== this._subGen) {
        unsubs.forEach((fn) => fn());
        return [];
      }
      if (results.some((r) => r.status === 'rejected')) {
        // A transient not_found while HA starts up is normal: show the failure, then try again in a minute.
        console.warn('wall-horizon-card: weather/subscribe_forecast failed; retrying in 60 s', results.map((r) => r.reason).filter(Boolean));
        this._subGen++;
        this._subs = null;
        this._forecastFailed = true;
        this._forecast = null;
        unsubs.forEach((fn) => fn());
        this._retryTimer = setTimeout(() => {
          this._retryTimer = null;
          this._subscribe();
        }, FORECAST_RETRY_MS);
        this._render();
        return [];
      }
      return unsubs;
    });
  }

  /** Forecast data older than 2 h counts as failed: a re-subscribe after an HA restart can fail without an error. */
  _checkStale() {
    if (!this._forecast || !this._forecastAt || Date.now() - this._forecastAt <= FORECAST_STALE_MS) return;
    console.warn('wall-horizon-card: forecast older than 2 h; resubscribing');
    this._unsubscribe();
    this._forecast = null;
    this._forecastFailed = true;
    this._subscribe();
  }

  _unsubscribe() {
    const subs = this._subs;
    this._subs = null;
    this._subGen = (this._subGen || 0) + 1;
    clearTimeout(this._retryTimer);
    this._retryTimer = null;
    subs?.then((fns) => fns.forEach((fn) => {
      try {
        fn();
      } catch {
        /* the connection may already be gone */
      }
    }));
  }

  _renderForecast() {
    const cache = this._lastKnown;
    const fresh = !this._forecastFailed && Array.isArray(this._forecast?.daily) && this._forecast.daily.length > 0;
    if (fresh) {
      cache.forecast = { daily: this._forecast.daily, hourly: this._forecast.hourly || [], at: Date.now() };
      saveLastKnown(cache);
    }
    const cached = cache.forecast && Date.now() - (cache.forecast.at || 0) <= FORECAST_CACHE_MS ? cache.forecast : null;
    const data = fresh ? this._forecast : cached;
    if (!data) return setHTML(this._el.fc, '<div class="fc-msg">Forecast unavailable</div>');
    const rows = forecastRows(data.daily, new Date(), 4);
    if (!rows.length) return setHTML(this._el.fc, '<div class="fc-msg">Forecast unavailable</div>');
    const scale = fcScale(rows);
    const now = num(this._hass.states[this._config.temperature_entity]?.state) ?? num(cache.temps[this._config.temperature_entity]);
    const stale = fresh ? '' : ' stale';
    setHTML(this._el.fc, rows.map((d) => {
      const l = scalePct(d.lo, scale);
      const r = scalePct(d.hi, scale);
      const dot = d.label === 'Today' && now !== null ? `<span class="fc-now" style="left:${scalePct(now, scale).toFixed(2)}%"></span>` : '';
      return `<div class="fc-row${stale}"><span class="fc-day">${d.label}</span>${icon(conditionIcon(d.condition))}<span class="fc-lo">${d.lo}°</span><span class="fc-track"><span class="fc-bar" style="left:${l.toFixed(2)}%;width:${(r - l).toFixed(2)}%;background:linear-gradient(90deg,${tcol(d.lo)},${tcol(d.hi)})"></span>${dot}</span><span class="fc-hi">${d.hi}°</span><span class="fc-pop">${popText(d.pop)}</span></div>`;
    }).join(''));
  }

  _renderRooms() {
    const cache = this._lastKnown;
    setHTML(this._el.rooms, this._config.rooms.map((r, i) => {
      const s = this._hass.states[r.entity];
      const live = num(s?.attributes?.current_temperature);
      if (live !== null) cache.temps[r.entity] = live;
      const v = roomView(s, cache.temps[r.entity]);
      // hot_when: the room's appliance is on, so its icon runs warm. Only an on entity counts.
      const hot = roomHot(this._hass.states[r.hot_when]);
      const name = r.name || s?.attributes?.friendly_name || r.entity;
      const said = v.temp === '—' ? 'unavailable' : `${v.temp.replace('°', ' degrees')}${v.stale ? ', last known' : ''}`;
      return `<button type="button" class="room" data-act="room" data-i="${i}" data-h="${v.mode}"${hot ? ' data-hot' : ''} aria-label="${esc(name)}, ${said}${v.mode ? `, ${v.mode} mode` : ''}${hot ? ', in use' : ''}. Opens the thermostat."><span class="hv">${icon(r.icon || 'mdi:thermostat')}</span><span class="t${v.stale ? ' stale' : ''}">${v.temp}</span><span class="n">${twoLines(name).map(esc).join('<br>')}</span></button>`;
    }).join(''));
    saveLastKnown(cache);
  }

  // ---- theater ------------------------------------------------------------------------------------

  _renderTheater() {
    const c = this._config;
    const h = this._hass;
    // The pill takes over only while the music may: playing, and `music_when` (when set) is on.
    const music = c.music && musicTakesOver(h.states[c.music], this._musicGate()) ? musicView(h.states[c.music]) : null;
    if (music) {
      const pic = music.picture && h.hassUrl ? h.hassUrl(music.picture) : music.picture;
      setHTML(this._el.theater, `<div class="np"><button type="button" class="open" data-act="music-open" aria-label="${esc(`Now playing: ${music.title}${music.artist ? `, ${music.artist}` : ''}. Opens the music controls.`)}">${pic ? `<img class="art" alt="" src="${esc(pic)}">` : '<span class="art"></span>'}<span class="xl"><b>${esc(music.title)}</b><span>${esc(music.artist)}</span></span></button><button type="button" class="pp" data-act="music" aria-label="Pause">${icon('mdi:pause')}</button></div>`);
      return;
    }
    // Each control is drawn only when its entity is set: no switch, no pill; no automation, no screen button.
    const v = xboxView(this._xbox, h.states[c.xbox.now_playing]?.state);
    const now = Date.now();
    const scr = (dir) => {
      if (!c.screen[dir]) return '';
      const running = this._screen.dir === dir;
      const other = !!this._screen.dir && !running;
      const style = running ? ` style="--dur:${c.screen.seconds}s;--dl:-${((now - this._screen.t0) / 1000).toFixed(2)}s"` : '';
      return `<button type="button" class="scr" data-act="screen" data-dir="${dir}" aria-label="${screenLabel(dir, running)}"${other ? ' disabled' : ''}${running ? ' data-run aria-disabled="true"' : ''}${style}>${icon(dir === 'down' ? 'mdi:arrow-down' : 'mdi:arrow-up')}<span class="bar"></span></button>`;
    };
    const xbox = c.xbox.switch ? `<button type="button" class="xbox" data-act="xbox" data-s="${v.phase}" aria-pressed="${v.pressed}"${v.disabled ? ' disabled' : ''} aria-label="Xbox, ${esc(v.sub)}">${XBOX_LOGO}</button>` : '';
    const label = c.screen.up || c.screen.down ? '<span class="scr-l">Projector<br>Screen</span>' : '';
    setHTML(this._el.theater, `${xbox}${label}${scr('up')}${scr('down')}`);
  }

  _setXbox(ev, render = true) {
    const before = this._xbox;
    const { state, call } = xboxStep(before, ev);
    this._xbox = state;
    const pending = (s) => s.phase === 'starting' || s.phase === 'stopping';
    if (pending(state) && !pending(before)) {
      clearTimeout(this._xboxTimer);
      this._xboxTimer = setTimeout(() => this._setXbox({ type: 'timeout' }), XBOX_TIMEOUT_MS);
    } else if (!pending(state)) {
      clearTimeout(this._xboxTimer);
      this._xboxTimer = null;
    }
    if (call) {
      // A rejection only ends the run it belongs to: a late one from an earlier tap is ignored.
      const run = (this._xboxRun = (this._xboxRun || 0) + 1);
      this._call('switch', call, {}, { entity_id: this._config.xbox.switch }, null, "Xbox didn't respond").then((ok) => {
        if (!ok && run === this._xboxRun) this._setXbox({ type: 'error' });
      });
    }
    if (render) this._render();
  }

  _screenTap(dir) {
    const c = this._config;
    const { state, call } = screenStep(this._screen, { type: 'tap', dir }, Date.now());
    if (!call) return;
    this._screen = state;
    clearTimeout(this._screenTimer);
    this._screenTimer = setTimeout(() => this._screenEnd('done'), c.screen.seconds * 1000);
    // A rejection only ends the run it belongs to: a late one from an earlier run is ignored.
    const run = (this._screenRun = (this._screenRun || 0) + 1);
    this._call('automation', 'trigger', { skip_condition: true }, { entity_id: dir === 'down' ? c.screen.down : c.screen.up }, null, "Couldn't reach the screen").then((ok) => {
      if (!ok && run === this._screenRun) this._screenEnd('error');
    });
    this._render();
  }

  _screenEnd(type) {
    clearTimeout(this._screenTimer);
    this._screen = screenStep(this._screen, { type }, Date.now()).state;
    this._render();
  }

  // ---- taps and toasts ----------------------------------------------------------------------------

  _onClick(e) {
    const el = e.target.closest?.('[data-act]');
    if (!el || el.disabled || !this._hass) return;
    const c = this._config;
    switch (el.dataset.act) {
      case 'select':
        if (c.select.remote) this._call('remote', 'send_command', { command: c.select.command, num_repeats: c.select.num_repeats, delay_secs: c.select.delay_secs }, { entity_id: c.select.remote }, `${c.select.label}: ${this._selectName}`, `Couldn't reach the ${c.select.label}`);
        break;
      case 'vol':
        this._volume(el.dataset.dir);
        break;
      case 'room':
        this._openSheet(Number(el.dataset.i));
        break;
      case 'tab':
        this._sheet = Number(el.dataset.i);
        this._render();
        break;
      case 'fire':
      case 'thermo':
      case 'cold':
        this._firePick(el.dataset.act);
        break;
      case 'flame':
      case 'fan':
      case 'timer':
        this._firePick(el.dataset.act, el.dataset.v);
        break;
      case 'close':
        this._closeSheet();
        // The ✕ on a takeover sheet keeps it closed until the music stops, instead of _syncMusic reopening it.
        if (this._music) this._musicDismissed = true;
        this._closeMusic();
        break;
      case 'music-open':
        this._openMusic();
        break;
      case 'm-prev':
        this._call('media_player', 'media_previous_track', {}, { entity_id: c.music }, null, "Couldn't reach the player");
        break;
      case 'm-next':
        this._call('media_player', 'media_next_track', {}, { entity_id: c.music }, null, "Couldn't reach the player");
        break;
      case 'm-mute':
        this._call('media_player', 'volume_mute', { is_volume_muted: !volumeView(this._hass.states[c.music_volume]).muted }, { entity_id: c.music_volume }, null, "Couldn't reach the receiver");
        break;
      case 'm-vol':
        this._volStep(Number(el.dataset.d));
        break;
      case 'step':
        this._step(Number(el.dataset.d));
        break;
      case 'mode':
      case 'fan':
        this._chip(el.dataset.act, el.dataset.v);
        break;
      case 'xbox':
        this._setXbox({ type: 'tap' });
        break;
      case 'screen':
        this._screenTap(el.dataset.dir);
        break;
      case 'music':
        this._call('media_player', 'media_play_pause', {}, { entity_id: c.music }, null, "Couldn't reach the player");
        break;
      default:
    }
  }

  /** callService with a toast on success (optional) and on failure. Resolves true or false, never rejects. */
  async _call(domain, service, data, target, okToast, failToast) {
    try {
      await this._hass.callService(domain, service, data, target);
      if (okToast) this._toast(okToast);
      return true;
    } catch (err) {
      console.warn(`wall-horizon-card: ${domain}.${service} failed`, err);
      if (failToast) this._toast(failToast);
      return false;
    }
  }

  _toast(text) {
    this._toastEl?.remove();
    const t = document.createElement('div');
    t.className = 'toast';
    t.setAttribute('role', 'status');
    t.textContent = text;
    // #over paints above the thermostat sheet, so a failure shows whether the sheet is open or not.
    this._el.over.appendChild(t);
    this._toastEl = t;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.remove(), 2000);
  }

  // ---- thermostat sheet ---------------------------------------------------------------------------

  _roomName(entity) {
    const r = this._config.rooms.find((x) => x.entity === entity);
    return r?.name || this._hass?.states[entity]?.attributes?.friendly_name || entity;
  }

  /** Feeds a room's state object into its three fields once per change (HA replaces the object when it changes). */
  _feedClimate(entity, so) {
    const c = this._clim[entity];
    if (c && c.so === so) return;
    const vals = { temp: num(so?.attributes?.temperature), mode: so?.state ?? null, fan: so?.attributes?.fan_mode ?? null };
    if (!c) {
      this._clim[entity] = { so, temp: climateInit(vals.temp, CLIMATE_DEBOUNCE_MS), mode: climateInit(vals.mode), fan: climateInit(vals.fan) };
      return;
    }
    c.so = so;
    for (const f of FIELDS) this._climStep(entity, f, { type: 'entity', value: vals[f] });
  }

  /** One event through one field: sends, toasts and the next tick. The caller renders. */
  _climStep(entity, field, ev) {
    const c = this._clim[entity];
    const { state, send, toast } = climateStep(c[field], ev, Date.now());
    c[field] = state;
    if (send) this._climSend(entity, field, send);
    if (toast) this._toast(climateToast(this._roomName(entity)));
    this._climSchedule();
  }

  _climSend(entity, field, { value, run }) {
    const [service, key] = SERVICES[field];
    // A rejection only counts for the send it belongs to: climateStep ignores a superseded run.
    this._call('climate', service, { [key]: value }, { entity_id: entity }, null, null).then((ok) => {
      if (ok) return;
      this._climStep(entity, field, { type: 'error', run });
      this._render();
    });
  }

  /** The fireplace's chips: one service call each, held pending until the appliance's broadcast agrees. */
  _firePick(act, value) {
    const f = this._config.fireplace;
    if (!f || !this._hass) return;
    const st = (id) => (id ? this._hass.states[id] : undefined);
    const fail = "Couldn't reach the fireplace";
    const send = (id, domain, service, data) => this._call(domain, service, data, { entity_id: id }, null, fail).then((ok) => {
      if (ok) return;
      this._pend.delete(id);
      this._render();
    });
    switch (act) {
      case 'fire': {
        // One tap, like every other chip. Held while a request is in flight so a double tap is not two commands.
        if (!f.power || this._pend.has(f.power)) return;
        const want = st(f.burning)?.state === 'on' ? 'off' : 'on';
        this._pendSet(f.power, want);
        send(f.power, 'switch', want === 'on' ? 'turn_on' : 'turn_off', {});
        break;
      }
      case 'thermo': {
        const climate = this._clim[f.entity];
        if (!climate) return;
        this._call('climate', 'set_hvac_mode', { hvac_mode: climate.mode.shown === 'off' ? 'heat' : 'off' }, { entity_id: f.entity }, null, "Couldn't reach the thermostat");
        break;
      }
      case 'cold': {
        if (!f.cold) return;
        const want = st(f.cold)?.state === 'on' ? 'off' : 'on';
        this._pendSet(f.cold, want);
        send(f.cold, 'switch', want === 'on' ? 'turn_on' : 'turn_off', {});
        break;
      }
      case 'flame':
      case 'fan': {
        const id = act === 'flame' ? f.flame : f.fan;
        if (!id) return;
        this._pendSet(id, value);
        send(id, 'select', 'select_option', { option: value });
        break;
      }
      case 'timer': {
        if (!f.timer) return;
        const v = Number(value);
        if (!Number.isFinite(v)) return;
        this._pendSet(f.timer, v, true);
        send(f.timer, 'number', 'set_value', { value: v });
        break;
      }
      default:
        return;
    }
    this._render();
  }

  /** Hold a requested value on its entity's chips until the entity agrees or the window closes. */
  _pendSet(entity, value, numeric = false) {
    this._pend.set(entity, { value, numeric, until: Date.now() + PENDING_MS });
    clearTimeout(this._pendTimer);
    this._pendTimer = this.isConnected ? setTimeout(() => this._render(), PENDING_MS + 50) : null;
  }

  /** One timer for every room: the earliest debounce end or confirmation timeout. */
  _climSchedule() {
    let due = null;
    for (const c of Object.values(this._clim)) {
      for (const f of FIELDS) {
        const d = climateDue(c[f]);
        if (d !== null && (due === null || d < due)) due = d;
      }
    }
    clearTimeout(this._climTimer);
    this._climTimer = due === null || !this.isConnected ? null : setTimeout(() => this._climTick(), Math.max(0, due - Date.now()));
  }

  _climTick() {
    this._climTimer = null;
    for (const entity of Object.keys(this._clim)) for (const f of FIELDS) this._climStep(entity, f, { type: 'tick' });
    this._render();
  }

  _openSheet(i) {
    this._sheet = i;
    this._el.sheet.hidden = false;
    this._el.root.classList.add('sheet-open');
    this._sheetIdle();
    this._render();
  }

  /** Closing sends any setpoint still waiting out its debounce; sends in flight keep their timeouts. */
  _closeSheet() {
    if (this._sheet === null) return;
    this._sheet = null;
    this._drag = null;
    this._el.sheet.hidden = true;
    this._el.root.classList.remove('sheet-open');
    clearTimeout(this._idleTimer);
    for (const entity of Object.keys(this._clim)) this._climStep(entity, 'temp', { type: 'flush' });
    this._render();
  }

  /** 30 s after the last touch the sheet closes; a finger still on the dial keeps it open. */
  _sheetIdle(delay = SHEET_IDLE_MS) {
    clearTimeout(this._idleTimer);
    this._idleTimer = setTimeout(() => this._idleFire(), delay);
  }

  /**
   * The idle close. A finger still dragging keeps the sheet open, but only while it moves: a drag with no pointermove
   * for SHEET_IDLE_MS has lost its pointerup, so it ends (up), and the close flushes its setpoint.
   */
  _idleFire() {
    if (this._music) {
      const v = this._vdrag;
      if (v) {
        const quiet = Date.now() - v.moved;
        if (quiet < SHEET_IDLE_MS) return this._sheetIdle(SHEET_IDLE_MS - quiet);
        this._volEnd();
      }
      // The takeover keeps the sheet up for as long as the music plays; _syncMusic closes it when that stops.
      if (!this._takeoverWanted()) this._closeMusic();
      return;
    }
    const d = this._drag;
    if (d) {
      const quiet = Date.now() - d.moved;
      if (quiet < SHEET_IDLE_MS) return this._sheetIdle(SHEET_IDLE_MS - quiet);
      this._drag = null;
      this._climStep(d.entity, 'temp', { type: 'up' });
    }
    this._closeSheet();
  }


  /** The open sheet's zone: the room, or the fireplace after it. */
  _sheetZone() {
    const zones = sheetZones(this._config);
    return zones[this._sheet] || zones[0];
  }

  /** The open zone: its entity, fields and what the sheet shows. */
  _sheetView() {
    const zone = this._sheetZone();
    const entity = zone ? zone.entity : '';
    const so = this._hass.states[entity];
    const c = this._clim[entity];
    const available = !!so && so.state !== 'unavailable' && so.state !== 'unknown';
    const mode = c.mode.shown;
    const target = c.temp.shown;
    return { entity, so, c, available, mode, target, current: num(so?.attributes?.current_temperature), range: dialRange(so?.attributes), live: dialLive(mode, available, target) };
  }

  _step(d) {
    const v = this._sheetView();
    if (!v.live) return;
    const t = Math.min(v.range.max, Math.max(v.range.min, Math.round(v.target) + d));
    if (t === v.target) return;
    this._climStep(v.entity, 'temp', { type: 'input', value: t });
    this._render();
  }

  _chip(field, value) {
    const v = this._sheetView();
    if (!v.available) return;
    this._climStep(v.entity, field, { type: 'input', value });
    this._render();
  }

  _dialXY(e) {
    const b = this._el.shSvg.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * DIAL.size, y: ((e.clientY - b.top) / b.height) * DIAL.size };
  }

  /** Any touch on the sheet restarts the idle close. On the dial: the handle starts a drag, the track jumps there first. */
  _onPointerDown(e) {
    if (this._music && this._el?.music.contains(e.target)) this._sheetIdle();
    if (this._sheet === null || !this._el?.sheet.contains(e.target)) return;
    this._sheetIdle();
    if (!this._el.shSvg.contains(e.target) || this._drag) return;
    const v = this._sheetView();
    if (!v.live) return;
    const p = this._dialXY(e);
    const h = dialPoint(dialAngle(v.target, v.range));
    const value = Math.hypot(p.x - h.x, p.y - h.y) <= 40 ? v.target : dialTap(p.x, p.y, v.range);
    if (value === null) return;
    e.preventDefault();
    this._el.shSvg.setPointerCapture?.(e.pointerId);
    this._drag = { entity: v.entity, range: v.range, id: e.pointerId, moved: Date.now() };
    this._climStep(v.entity, 'temp', { type: 'down' });
    if (value !== v.target) this._climStep(v.entity, 'temp', { type: 'input', value });
    this._paintDial();
  }

  /** A drag touches only the handle transform, the arc paths and the number; the rest renders on release. */
  _onDrag(e) {
    const d = this._drag;
    if (!d || e.pointerId !== d.id) return;
    if (e.type === 'pointermove') {
      d.moved = Date.now();
      const p = this._dialXY(e);
      const shown = this._clim[d.entity].temp.shown;
      const value = dialDrag(p.x, p.y, d.range, shown);
      if (value === shown) return;
      this._climStep(d.entity, 'temp', { type: 'input', value });
      this._paintDial();
      return;
    }
    this._drag = null;
    this._climStep(d.entity, 'temp', { type: 'up' });
    this._sheetIdle();
    this._render();
  }


  _renderSheet() {
    const e = this._el;
    const zones = sheetZones(this._config);
    const zone = zones[this._sheet] || zones[0];
    if (!zone) {
      this._closeSheet();
      return;
    }
    const v = this._sheetView();
    setHTML(e.shTabs, zones.map((z, i) => {
      const so = this._hass.states[z.entity];
      const na = !so || so.state === 'unavailable' || so.state === 'unknown';
      const label = z.kind === 'fireplace' ? z.name : this._roomName(z.entity);
      return `<button type="button" class="tab" data-act="tab" data-i="${i}" aria-pressed="${i === this._sheet}"${na ? ' data-na' : ''}>${esc(label)}</button>`;
    }).join(''));
    setText(e.shName, this._roomName(v.entity));
    e.sheet.style.setProperty('--mc', modeColor(v.mode, v.available));
    e.shDial.dataset.live = String(v.live);
    setText(e.dStatus, dialStatus({ mode: v.mode, target: v.target, current: v.current, available: v.available }));
    for (const b of e.steps) b.disabled = !v.live;
    const { min, max } = v.range;
    const key = `${min}-${max}`;
    if (e.dTrack.dataset.range !== key) {
      e.dTrack.dataset.range = key;
      e.dTrack.setAttribute('d', arcPath(-135, 135));
      e.dTicks.setAttribute('d', tickPath(v.range));
      for (const [el, t] of [[e.dMin, min], [e.dMax, max]]) {
        const p = dialPoint(dialAngle(t, v.range));
        el.setAttribute('x', p.x.toFixed(1));
        el.setAttribute('y', (p.y + 38).toFixed(1));
        el.textContent = String(t);
      }
    }
    const cur = v.current === null ? null : Math.min(max, Math.max(min, Math.round(v.current)));
    // Within 2° of the target the label would sit under the handle; the status line already says "· now C°".
    const tgt = num(v.target);
    const showNow = cur !== null && !(tgt !== null && Math.abs(Math.round(v.current) - tgt) <= 2);
    e.dNow.style.display = showNow ? '' : 'none';
    if (showNow) {
      const a = dialAngle(cur, v.range);
      const p = dialPoint(a);
      const q = dialPoint(a, DIAL.r + 26);
      const anchor = a > 20 ? 'start' : a < -20 ? 'end' : 'middle';
      e.dNow.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      e.dNowT.setAttribute('text-anchor', anchor);
      setText(e.dNowT, `${Math.round(v.current)}° now`);
      // Outside the arc the label can run off the left edge (around 66°) or toward the right column (around 85°):
      // shift it so its box stays within NOW_X, measured in dial units.
      const w = e.dNowT.getComputedTextLength?.() || 0;
      const left = anchor === 'end' ? q.x - w : anchor === 'middle' ? q.x - w / 2 : q.x;
      const shift = left < NOW_X[0] ? NOW_X[0] - left : left + w > NOW_X[1] ? NOW_X[1] - (left + w) : 0;
      e.dNowT.setAttribute('x', (q.x + shift - p.x).toFixed(1));
      e.dNowT.setAttribute('y', (q.y - p.y).toFixed(1));
    }
    e.dRing.classList.toggle('sending', !!v.c.temp.pending);
    e.dStatus.classList.toggle('fire', zone.kind === 'fireplace');
    // The fireplace is its own sheet: same dial, its own four chip rows. The room markup is left alone.
    const fire = zone.kind === 'fireplace';
    for (const el of [e.shName, e.shLblMode, e.shModes, e.shLblFan, e.shFans]) el.hidden = fire;
    e.shFire.hidden = !fire;
    if (fire) {
      this._renderFire(zone);
    } else {
      // Unavailable entities report no lists: show every chip, disabled, so the column keeps its shape.
      const chip = (act, [val, label], f, color) => `<button type="button" class="chip" data-act="${act}" data-v="${esc(val)}" aria-pressed="${val === f.shown}"${f.pending?.value === val ? ' data-pending' : ''}${v.available ? '' : ' disabled'} style="--c:${color}">${act === 'mode' ? '<i></i>' : ''}${label}</button>`;
      const modes = v.available ? chipsFor(MODE_CHIPS, v.so.attributes?.hvac_modes) : MODE_CHIPS;
      const fans = v.available ? chipsFor(FAN_CHIPS, v.so.attributes?.fan_modes) : FAN_CHIPS;
      setHTML(e.shModes, modes.map((ch) => chip('mode', ch, v.c.mode, MODE_COLORS[ch[0]])).join(''));
      setHTML(e.shFans, fans.map((ch) => chip('fan', ch, v.c.fan, '#f3f6fb')).join(''));
    }
    this._paintDial();
  }

  /** The fireplace's own sheet: Fire, Thermostat, Cold, then Flame, Fan and Timer rows from the entities. */
  _renderFire(f) {
    const e = this._el;
    const h = this._hass;
    const st = (id) => (id ? h.states[id] : undefined);
    const now = Date.now();
    // A request is done when the entity agrees with it, or when its window closes.
    for (const [id, p] of this._pend) {
      const cur = st(id)?.state;
      const same = p.numeric ? num(cur) === p.value : String(cur) === String(p.value);
      if (same || now >= p.until) this._pend.delete(id);
    }
    const held = (id, value) => pendingHolds(this._pend.get(id), value, now);
    const burning = st(f.burning)?.state === 'on';
    const coldOn = st(f.cold)?.state === 'on';
    const climate = this._clim[f.entity];
    const so = st(f.entity);
    const climateOk = !!so && so.state !== 'unavailable' && so.state !== 'unknown';
    const thermoOn = climateOk && !!climate && climate.mode.shown !== 'off' && climate.mode.shown !== null;
    const fireHold = this._pend.has(f.power);
    const tone = '#ff7a3d';
    const chip = (act, value, label, pressed, o = {}) => {
      const v = value === undefined ? '' : ` data-v="${esc(String(value))}"`;
      return `<button type="button" class="chip" data-act="${act}"${v} aria-pressed="${!!pressed}"${o.pending ? ' data-pending' : ''}${o.disabled ? ' disabled' : ''} style="--c:${o.color || '#f3f6fb'}">${o.dot ? '<i></i>' : ''}${esc(label)}</button>`;
    };
    const options = (id) => (st(id) ? optionChips(st(id)) : []);
    // A row is drawn only when it has something to say: an unset or unavailable entity leaves no empty label.
    const flameChips = options(f.flame).map(([val, label]) => chip('flame', val, label, st(f.flame)?.state === val, { color: tone, pending: held(f.flame, val) })).join('');
    const fanChips = options(f.fan).map(([val, label]) => chip('fan', val, label, st(f.fan)?.state === val, { pending: held(f.fan, val) })).join('');
    const timerHtml = f.timer ? timerChips(st(f.timer)).map(([val, label]) => chip('timer', val, label, num(st(f.timer)?.state) === val, { pending: held(f.timer, val), disabled: !st(f.timer) })).join('') : '';
    const row = (label, cls, chips) => (chips ? `<div class="sh-lbl">${label}</div><div class="${cls}">${chips}</div>` : '');
    setHTML(e.shFire, `
      <div class="sh-name">${esc(f.name)}</div>
      <div class="sh-lbl">CONTROLS</div>
      <div class="row3">${chip('fire', undefined, 'Fire', burning, { color: tone, dot: true, pending: fireHold, disabled: !f.power || !st(f.power) })}${chip('thermo', undefined, 'Thermostat', thermoOn, { color: '#5aa9ff', dot: true, pending: !!climate?.mode.pending, disabled: !climateOk })}${chip('cold', undefined, 'Cold', coldOn, { pending: held(f.cold, coldOn ? 'off' : 'on'), disabled: !f.cold || !st(f.cold) })}</div>
      ${row('FLAME', 'row5', flameChips)}
      ${row('FAN', 'row5', fanChips)}
      ${row('TIMER', 'row5', timerHtml)}
    `);
    // The dial's status line carries the appliance's own broadcast rather than the thermostat's.
    setText(e.dStatus, fireplaceStatus({ burning: st(f.burning), hot: st(f.hot), fanRunning: st(f.fan_running), timerRemaining: st(f.timer_remaining), receiving: st(f.receiving) }));
  }

  _paintDial() {
    const e = this._el;
    const v = this._sheetView();
    const t = num(v.target);
    e.dHandle.style.display = t === null ? 'none' : '';
    if (t !== null) {
      const p = dialPoint(dialAngle(Math.min(v.range.max, Math.max(v.range.min, t)), v.range));
      e.dHandle.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    }
    const fill = v.live ? fillPath(v.current, t, v.range) : '';
    e.dFill.setAttribute('d', fill);
    e.dGlow.setAttribute('d', fill);
    // No target in Off, Dry or Fan: the room temperature, dimmed; else the target or "—".
    const centre = dialCentre(v.mode, t, v.current);
    setText(e.dNum, centre.text);
    // Not 'room': that class belongs to the room tiles, and its padding would push the number down.
    e.dNum.classList.toggle('dim', centre.room);
  }

  // ---- music sheet --------------------------------------------------------------------------------

  /** The `music_when` state object: undefined when no gate is named, null when one is named but missing. */
  _musicGate() {
    const id = this._config.music_when;
    return id ? this._hass?.states[id] ?? null : undefined;
  }

  /** Whether the music should hold the wall now: `music_takeover`, the player playing, and its gate on. */
  _takeoverWanted() {
    const c = this._config;
    return c.music_takeover === true && !!c.music && musicTakesOver(this._hass?.states[c.music], this._musicGate());
  }

  /**
   * With `music_takeover`, the sheet follows the music by itself: it opens while the music plays (through its gate),
   * and closes when playback stops or pauses. Without the option it changes nothing, and the pill opens the sheet.
   */
  _syncMusic() {
    if (this._config.music_takeover !== true) return;
    if (!this._takeoverWanted()) {
      this._musicDismissed = false;
      this._closeMusic();
      return;
    }
    if (!this._music && !this._musicDismissed) this._openMusic();
  }

  /** The now-playing pill opens it: the track, transport, and the receiver's volume. It closes when nothing is playing or paused. */
  _openMusic() {
    if (!playerView(this._hass?.states[this._config.music])) return;
    this._closeSheet();
    this._music = true;
    this._musicDismissed = false;
    this._deps.music = null;
    this._el.music.hidden = false;
    this._el.mVolBox.hidden = !this._config.music_volume;
    this._el.root.classList.add('sheet-open');
    this._sheetIdle();
    this._render();
  }

  _closeMusic() {
    if (!this._music) return;
    this._music = false;
    this._vdrag = null;
    this._vol = null;
    clearTimeout(this._volTimer);
    clearTimeout(this._volHold);
    this._volTimer = null;
    this._el.music.hidden = true;
    this._el.root.classList.remove('sheet-open');
    clearTimeout(this._idleTimer);
  }

  _volName() {
    const c = this._config;
    return this._hass.states[c.music_volume]?.attributes?.friendly_name || c.music_volume;
  }

  /** The level the sheet shows: the one just set until the receiver reports it, else the receiver's. */
  _volShown() {
    return this._vol ? this._vol.level : volumeView(this._hass.states[this._config.music_volume]).level;
  }

  _volStep(d) {
    const level = this._volShown();
    if (level === null || !volumeView(this._hass.states[this._config.music_volume]).available) return;
    this._volSet(level + d * VOL_STEP, true);
  }

  /** A new level: shown now, sent now (a step or a release) or at most every VOL_SEND_MS (a drag). */
  _volSet(level, now = false) {
    const lvl = volumeSet(level, this._config.music_volume_max);
    if (this._vol?.level === lvl && !now) return;
    this._vol = { level: lvl, until: Date.now() + VOL_HOLD_MS };
    clearTimeout(this._volHold);
    this._volHold = setTimeout(() => {
      if (this._vol && Date.now() >= this._vol.until && !this._vdrag) {
        this._vol = null;
        this._render();
      }
    }, VOL_HOLD_MS + 50);
    if (now) {
      clearTimeout(this._volTimer);
      this._volTimer = null;
      this._volSend();
    } else if (!this._volTimer) {
      this._volTimer = setTimeout(() => {
        this._volTimer = null;
        this._volSend();
      }, VOL_SEND_MS);
    }
    this._render();
  }

  async _volSend() {
    const level = this._vol?.level;
    if (level === undefined || !this._config.music_volume) return;
    const ok = await this._call('media_player', 'volume_set', { volume_level: level }, { entity_id: this._config.music_volume }, null, "Couldn't reach the receiver");
    if (!ok && this._vol?.level === level) {
      this._vol = null;
      this._render();
    }
  }

  _volEnd() {
    this._vdrag = null;
    clearTimeout(this._volTimer);
    this._volTimer = null;
    this._volSend();
    this._sheetIdle();
    this._render();
  }

  /** The slider: a press jumps there, a drag follows. The fraction runs between the knob's centre at each end. */
  _onVolDrag(e) {
    if (e.type === 'pointerdown') {
      if (this._vdrag || !this._hass || !volumeView(this._hass.states[this._config.music_volume]).available) return;
      e.preventDefault();
      try {
        this._el.mSlider.setPointerCapture?.(e.pointerId);
      } catch {
        /* a synthetic pointer: the drag still works while it stays over the slider */
      }
      this._vdrag = { id: e.pointerId, moved: Date.now() };
      this._volFromPointer(e);
      return;
    }
    const d = this._vdrag;
    if (!d || e.pointerId !== d.id) return;
    if (e.type === 'pointermove') {
      d.moved = Date.now();
      this._volFromPointer(e);
      return;
    }
    this._volEnd();
  }

  _volFromPointer(e) {
    const b = this._el.mSlider.getBoundingClientRect();
    const pad = (28 * b.width) / Math.max(1, this._el.mSlider.offsetWidth); // the stage is scaled: 28 layout px in screen px
    const f = Math.min(1, Math.max(0, (e.clientX - b.left - pad) / Math.max(1, b.width - 2 * pad)));
    this._volSet(f * this._config.music_volume_max);
  }

  _renderMusic() {
    const c = this._config;
    const h = this._hass;
    const e = this._el;
    const p = playerView(h.states[c.music]);
    if (!p) return this._closeMusic();
    const pic = p.picture && h.hassUrl ? h.hassUrl(p.picture) : p.picture;
    if (pic && e.mArt.getAttribute('src') !== pic) e.mArt.setAttribute('src', pic);
    e.mArt.style.visibility = pic ? '' : 'hidden';
    setText(e.mTitle, p.title);
    setText(e.mArtist, p.artist);
    setText(e.mAlbum, p.album);
    const play = e.mPlay.firstElementChild;
    const want = p.playing ? 'mdi:pause' : 'mdi:play';
    if (play.getAttribute('icon') !== want) play.setAttribute('icon', want);
    e.mPlay.setAttribute('aria-label', p.playing ? 'Pause' : 'Play');
    this._paintProgress();

    if (!c.music_volume) return;
    const vv = volumeView(h.states[c.music_volume]);
    if (this._vol && !this._vdrag && (Date.now() >= this._vol.until || (vv.level !== null && Math.abs(vv.level - this._vol.level) < 0.005))) this._vol = null;
    const level = this._vol ? this._vol.level : vv.level;
    const frac = level === null ? 0 : Math.min(1, level / c.music_volume_max);
    e.mSlider.dataset.live = String(vv.available);
    e.mSlider.style.setProperty('--f', frac.toFixed(4));
    e.mSlider.classList.toggle('sending', !!this._vol);
    e.mSlider.setAttribute('aria-valuenow', String(level === null ? 0 : Math.round(level * 100)));
    e.mSlider.setAttribute('aria-disabled', String(!vv.available));
    setText(e.mPct, level === null ? '—' : `${Math.round(level * 100)}%`);
    setText(e.mVolName, this._volName());
    e.mMute.setAttribute('aria-pressed', String(vv.muted));
    e.mMute.disabled = !vv.available;
    for (const b of e.mVolBtns) b.disabled = !vv.available;
    setText(e.mNote, vv.off ? `${this._volName()} is off` : !vv.available ? `Can't reach ${this._volName()}` : '');
  }

  /** The bar and the two times, from the reported position; called every second while the sheet is open. */
  _paintProgress() {
    const e = this._el;
    const pr = this._hass ? progressAt(playerView(this._hass.states[this._config.music]), Date.now()) : null;
    e.mProg.hidden = !pr;
    setHTML(e.mTimes, pr ? `<span>${clockText(pr.pos)}</span><span>${clockText(pr.duration)}</span>` : '');
    if (pr) e.mBar.style.transform = `scaleX(${pr.frac.toFixed(4)})`;
  }

  // ---- callout and calm mode -----------------------------------------------------------------------

  _onRadar() {
    const el = this._radar;
    if (!el) return;
    const ds = { ...el.dataset };
    this._el.scrims?.classList.toggle('sat', strongScrim(ds));
    // show_attribution: false on the card, or in its radar: block, turns the credit line off.
    const credited = this._config.show_attribution !== false && this._config.radar.show_attribution !== false;
    setText(this._el.credit, credited ? ds.credits || '' : '');
    const summary = readRadar(ds);
    const key = JSON.stringify(summary);
    if (key !== this._radarKey) {
      this._radarKey = key;
      this._radarSummary = summary;
      this._render();
    }
    const echoes = newestObservedEchoes(ds);
    if (echoes !== undefined && echoes !== this._echoes) {
      this._echoes = echoes;
      this._updateCalm();
    }
    if (!this._radarSupportsHome && 'homeDbz' in ds) {
      this._radarSupportsHome = true;
      this._layoutGeo();
    }
  }

  _layoutGeo() {
    if (!this._size || !this._el) return;
    const hp = this._config.radar.home_position;
    const valid = Array.isArray(hp) && hp.length === 2 && hp.every((v) => Number.isFinite(Number(v)));
    const home = homePoint(this._radarSupportsHome && valid ? hp.map(Number) : [0.5, 0.5], this._size.W, this._size.H);
    const g = calloutGeometry(home);
    const px = (v) => `${v.toFixed(1)}px`;
    Object.assign(this._el.home.style, { left: px(home.x), top: px(home.y) });
    Object.assign(this._el.lead.style, { left: px(g.lead.x), top: px(g.lead.y), width: px(g.lead.len), transform: `rotate(${g.lead.angle.toFixed(2)}deg)` });
    Object.assign(this._el.call.style, { left: px(g.cx), top: px(g.cy) });
    this._el.callTxt.style.maxWidth = px(g.maxText);
  }

  _renderCallout() {
    const h = this._hass;
    const c = this._config;
    const sun = h.states[c.sun_entity];
    const state = {
      now: new Date(),
      radar: this._radarSummary,
      condition: h.states[c.weather_entity]?.state ?? null,
      forecast: this._forecastFailed ? null : this._forecast,
      rainWindow: c.rain_window ? parseRainWindow(h.states[c.rain_window]?.state) : null,
      sun: {
        up: sun?.state === 'above_horizon' ? true : sun?.state === 'below_horizon' ? false : null,
        nextRising: toDate(sun?.attributes?.next_rising),
        nextSetting: toDate(sun?.attributes?.next_setting),
      },
      thresholds: this._thresholds,
    };
    const r = callout(state);
    this._rule = r.rule;
    this.dataset.rule = String(r.rule);
    setText(this._el.callHead, r.head);
    setText(this._el.callSub, r.sub);
    const ic = calloutIcon(r.rule, state.condition);
    if (this._el.callIcon.getAttribute('icon') !== ic) this._el.callIcon.setAttribute('icon', ic);
    this._updateCalm();
  }

  _updateCalm() {
    if (!this._el) return;
    const calm = isCalm({ radar: this._radarSummary, echoes: this._echoes, rule: this._rule, floor: this._config.calm_echo_floor });
    const drift = calm && this._config.calm_drift !== false && !reducedMotion();
    this._el.root.classList.toggle('calm', calm);
    this._el.root.classList.toggle('drifting', drift);
    this.dataset.calm = calm ? (drift ? 'drift' : 'still') : '';
  }
}

// A second copy (e.g. the resource listed under two ?v= values) must not throw, and Node has no customElements.
if (globalThis.customElements && !customElements.get('wall-horizon-card')) {
  customElements.define('wall-horizon-card', WallHorizonCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: 'wall-horizon-card',
    name: 'Wall Horizon Card',
    description: 'A wall display: a full-screen radar with the clock, weather, rooms and TV controls around its edges.',
  });
}

export { WallHorizonCard };
