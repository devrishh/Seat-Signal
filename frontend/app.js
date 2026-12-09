/* Seat Signal website. No build step. Hash routing, so links, refresh and the back button all work.
   Every figure comes from the API; the browser only formats. */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const view = $("#view");

const DAYS = { weekday: "Weekday", saturday: "Saturday", sunday: "Sunday or holiday" };
const LEVELS = ["Comfortable", "Moderate", "Busy", "Packed"];
const FILL = { Comfortable: "--c1-fill", Moderate: "--c2-fill", Busy: "--c3-fill", Packed: "--c4-fill" };
const state = { live: true, day: "weekday", minute: 540, prefer: "balanced", liveSlot: null };

/* ---------- helpers ---------- */
const api = async (path) => {
  let r;
  try { r = await fetch(path); } catch { throw new Error("You are offline. Check your connection and try again."); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || "Something went wrong on our side.");
  return r.json();
};
const clock = (m) => { m = ((m % 1440) + 1440) % 1440; const h = Math.floor(m / 60), mm = m % 60; return `${(h % 12) || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const short = (m) => clock(m).replace(":00", "");
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const toMin = (s) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };
const level = (c) => (c < 35 ? "Comfortable" : c < 60 ? "Moderate" : c < 80 ? "Busy" : "Packed");
const fillOf = (c) => `var(${FILL[level(c)]})`;          // for HTML and CSS: follows the theme by itself
const fillHex = (c) => css(FILL[level(c)]);             // for map lines, which need a real colour
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inr = (n) => Number(n).toLocaleString("en-IN");
const rupees = (n) => `₹${Number(n) % 1 ? Number(n).toFixed(2) : Number(n)}`;
const every = (l) => l.every ? `a bus every ${plural(l.every, "minute")}` : l.wait_source === "timetable" ? "few buses at this time" : "timetable not known";
/* A live bus's pace against usual: worth saying only when it's a few minutes off. */
const paceText = (behind) => behind == null || Math.abs(behind) < 4 ? "" : behind > 0 ? `running about ${behind} min slower than usual` : `running about ${-behind} min faster than usual`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const q = () => `time=${hhmm(state.minute)}&day=${state.day}`;
/* A trip can be planned for its own day and time (in its link: #/plan?...&time=09:00&day=weekday).
   That never changes the app's clock, so Home and the rest stay live. */
function planWhen() {
  const p = new URLSearchParams(location.hash.split("?")[1] || ""), t = p.get("time"), d = p.get("day");
  if (t && /^\d{1,2}:\d{2}$/.test(t)) return { fixed: true, minute: toMin(t), day: DAYS[d] ? d : state.day };
  return { fixed: false, minute: state.minute, day: state.day };
}
const planQ = () => { const w = planWhen(); return `time=${hhmm(w.minute)}&day=${w.day}`; };
const enc = encodeURIComponent;

function nowIST() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const minute = (Number(p.hour) % 24) * 60 + Number(p.minute);
  const day = p.weekday === "Sun" ? "sunday" : p.weekday === "Sat" ? "saturday" : "weekday";
  return { minute, day, weekday: p.weekday };
}

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

/* ---------- components ---------- */
const IC = {
  plan: `<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path pathLength="1" d="M8.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.5"/></svg>`,
  clock: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`,
  pulse: `<svg viewBox="0 0 24 24"><path pathLength="1" d="M3 12h4l3-7 4 14 3-7h4"/></svg>`,
  bus: `<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="14" rx="2"/><path d="M5 11h14M8 21l1-4M16 21l-1-4"/></svg>`,
  metro: `<svg viewBox="0 0 24 24"><rect x="6" y="3" width="12" height="14" rx="3"/><path d="M6 10h12M9.5 13.5h.01M14.5 13.5h.01M8 21l2-4M16 21l-2-4"/></svg>`,
  pin: `<svg viewBox="0 0 24 24"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z"/><circle cx="12" cy="10" r="2"/></svg>`,
  seat: `<svg viewBox="0 0 24 24"><path d="M7 4v9a2 2 0 0 0 2 2h8M9 15l-1 5M16 15l1 5M7 9h3"/></svg>`,
  history: `<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>`,
  chart: `<svg viewBox="0 0 24 24"><path d="M6 20v-6"/><path d="M12 20V4"/><path d="M18 20V10"/></svg>`,
  info: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/></svg>`,
  alert: `<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17v.5"/></svg>`,
  locate: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22"/></svg>`,
  place: `<svg viewBox="0 0 24 24"><path d="M4 20V9l8-5 8 5v11"/><path d="M9 20v-6h6v6"/></svg>`,
  car: `<svg viewBox="0 0 24 24"><path d="M5 16V12l2-5h10l2 5v4M3 16h18M7 19v-3M17 19v-3"/><circle cx="7.5" cy="13" r=".5"/><circle cx="16.5" cy="13" r=".5"/></svg>`,
  bike: `<svg viewBox="0 0 24 24"><circle cx="5.5" cy="16.5" r="3"/><circle cx="18.5" cy="16.5" r="3"/><path d="M5.5 16.5h5l3-5h3l2 5M13.5 11.5l-2-3H9M15 8h2.5"/></svg>`,
  cycle: `<svg viewBox="0 0 24 24"><circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7M14 6h2"/></svg>`,
  sun: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`,
  walk: `<svg viewBox="0 0 24 24"><circle cx="13" cy="4" r="1.8"/><path d="M10 21l2-6 3 3v3M9 12l2-4 4 1 2 3M12 15l-1-5"/></svg>`,
  search: `<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>`,
  dot: `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/></svg>`,
  swap: `<svg viewBox="0 0 24 24"><path d="M7 4v14m0 0l-3-3m3 3l3-3M17 20V6m0 0l-3 3m3-3l3 3"/></svg>`,
  back: `<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>`,
  map: `<svg viewBox="0 0 24 24"><path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/></svg>`,
  close: `<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  eye: `<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`,
  mic: `<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>`,
  heart: `<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/></svg>`,
};
/* The bus and the metro in 3D: a green non-AC DTC bus, a red AC bus and a Delhi Metro car, modelled in code
   (3d/src/vehicles.js, with three.js). Still pictures of them (3d/*.webp) are the icons and map pins; the live
   model, which turns and lifts, loads only with the full-page map. */
const VEH = { bus: "/3d/bus.webp", "bus-ac": "/3d/bus-ac.webp", metro: "/3d/metro.webp", route: "/3d/route.webp", map: "/3d/map.webp", clock: "/3d/clock.webp", stop: "/3d/stop.webp" };
const FEAT_PIC = { route: 1, map: 1, clock: 1, stop: 1 };   // the tile objects (not vehicles): sized by height
const veh = (k, cls = "") => `<img class="veh ${cls}" src="${VEH[k]}" alt="" decoding="async" draggable="false">`;
const chev = `<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
/* Some "route numbers" are service names (CENTRAL_SECRETARIAT_LINK_SERVICE_PM_SANGRAHALAYA).
   Show them as words on two short lines of the board; the full name is in the title and the row text. */
const routeName = (num) => String(num).replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
const isLongRoute = (num) => routeName(num).length > 7;
const plate = (rt, size = "") => {
  const name = routeName(rt.number), long = name.length > 7;
  return `<span class="plate ${rt.ac ? "gold" : "silver"} ${size} ${long ? "long" : ""}" title="Route ${esc(name)}, ${rt.ac ? "AC" : "non-AC"}"><span>${esc(name)}</span></span>`;
};
const hallmark = (rt) => `<span class="hallmark ${rt.ac ? "gold" : "silver"}">${rt.ac ? "AC" : "Non-AC"}</span>`;
/* Crowding is shown as what it means for a seat, with four people filled by level (never a 0-100 number). */
const CROWD = { Comfortable: "Seats free", Moderate: "Few seats", Busy: "Standing room", Packed: "Packed" };
const PERSON = `<svg viewBox="0 0 10 16"><circle cx="5" cy="3.3" r="2.8"/><path d="M.5 16v-5.4a4.5 4.5 0 0 1 9 0V16z"/></svg>`;
const ppl = `<span class="ppl" aria-hidden="true">${PERSON.repeat(4)}</span>`;
const pill = (lv) => `<span class="pill lv-${lv}">${ppl}${CROWD[lv] ?? lv}</span>`;
const crowdFig = (lv) => `<span class="crowd-fig lv-${lv}">${ppl}<span>${CROWD[lv] ?? lv}</span></span>`;
const loading = `<div class="state" role="status"><span class="spinner dark"></span><p>Loading</p></div>`;
const errorBox = (msg) => /^Unknown (route|stop)/.test(msg)
  ? `<div class="state">${IC.search.replace("<svg", '<svg style="stroke:var(--muted)"')}<b class="t-strong">We don't know that ${msg.includes("stop") ? "stop" : "route"}</b><p>The link may be old, or the ${msg.includes("stop") ? "stop's name" : "route number"} may have changed.</p><a class="btn secondary" href="${msg.includes("stop") ? "#/stops" : "#/routes"}">${msg.includes("stop") ? "Find a stop" : "Find a route"}</a></div>`
  : `<div class="state"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg><b class="t-strong">That didn't load</b><p>${esc(msg)}</p><button class="btn secondary" onclick="render()">Try again</button></div>`;
// tip: a small (i) beside a value; tap or hover shows the longer note in a bubble, a tap anywhere else hides it
const tip = (text) => `<span class="tip"><button type="button" class="tip-btn" aria-label="More about this" aria-expanded="false">${IC.info}</button><span class="tip-box" role="tooltip">${text}</span></span>`;
document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".tip-btn");
  $$(".tip.open").forEach((t) => { if (!b || t !== b.parentElement) { t.classList.remove("open"); t.firstElementChild.setAttribute("aria-expanded", "false"); } });
  if (b) { const on = b.parentElement.classList.toggle("open"); b.setAttribute("aria-expanded", String(on)); e.preventDefault(); e.stopPropagation(); }
});
// a notice that shows only its title, with an (i); tapping it opens the text
const noticeMore = (kind, title, text) => `<details class="notice ${kind} notice-more"><summary>${IC.info}<b>${title}</b></summary><p>${text}</p></details>`;
const notice = (kind, title, text, icon = IC.info) => `<div class="notice ${kind}" role="status">${icon}<div>${title ? `<b>${title}</b>` : ""}<p>${text}</p></div></div>`;
const backBtn = (href) => `<a class="back" href="${href}" aria-label="Back" onclick="if(history.length>1){history.back();return false}">${IC.back}</a>`;
const field = (id, label, placeholder, icon, key = "search") => `<label class="field"><span class="t-small-strong">${label}</span>
  <span class="input">${icon}<input id="${id}" placeholder="${placeholder}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="${key}" /></span><span class="hint t-small muted"></span></label>`;

/* Seat meter: 12 blocks. More blocks lit = better chance of a seat when you board; their colour
   is the crowd level where you board (green comfortable, yellow moderate, orange busy, red packed). */
function seatMeter(o) {
  const board = o.legs[0].profile[0] ?? o.crowd;          // how full the bus is where you get on
  const n = 12, on = Math.max(1, Math.round((o.seat_chance / 100) * n)), c = fillOf(board);
  return `<div class="meter" role="img" aria-label="${level(board)} when you board, ${o.seat_chance}% chance of a seat">${Array.from({ length: n }, (_, i) => `<i style="${i < on ? `background:${c}` : ""}"></i>`).join("")}</div>`;
}

function lineChart(svg, series, { max, marker } = {}) {
  if (!svg) return;
  const { width: w, height: h } = svg.viewBox.baseVal, pad = 6;
  max = max || Math.max(...series.flatMap((s) => s.values), 1);
  let out = "";
  series.forEach((s) => {
    const n = s.values.length;
    const pts = s.values.map((v, i) => [(i / (n - 1)) * w, h - pad - (v / max) * (h - pad * 2)]);
    const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    if (s.fill) out += `<path d="${d} L${w},${h} L0,${h} Z" style="fill:${s.color}" fill-opacity="${s.fill}"/>`;
    out += `<path d="${d}" fill="none" style="stroke:${s.color}" stroke-width="${s.width || 2}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    if (s.marker && marker != null && marker >= 0 && marker < n) {
      const [mx, my] = pts[marker];
      out += `<line x1="${mx}" x2="${mx}" y1="0" y2="${h}" style="stroke:var(--line)" vector-effect="non-scaling-stroke"/>`;
      out += `<circle cx="${mx}" cy="${my}" r="5" style="fill:var(--surface);stroke:${s.color}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
    }
  });
  svg.innerHTML = out;
}

/* Interactive line chart: a dot you can drag, hover or move with the arrow keys to read any
   time. Reading a chart never changes the app's time; only the time button does. */
function iChart(svg, series, { max, index, describe, onMove, hint } = {}) {
  if (!svg) return null;
  lineChart(svg, series, { max });
  const main = series.find((s) => s.marker) || series[series.length - 1];
  const n = main.values.length, { height: h } = svg.viewBox.baseVal, pad = 6;
  max = max || Math.max(...series.flatMap((s) => s.values), 1);
  const host = document.createElement("div"); host.className = "ichart";
  svg.parentNode.insertBefore(host, svg); host.appendChild(svg);
  host.insertAdjacentHTML("beforeend", `<span class="ic-line"></span><span class="ic-dot"></span><span class="ic-tip" role="status" aria-live="polite"></span>`);
  const line = $(".ic-line", host), dot = $(".ic-dot", host), tip = $(".ic-tip", host);
  host.tabIndex = 0; host.setAttribute("role", "slider");
  host.setAttribute("aria-label", hint || "Chart. Use the arrow keys to move through the day.");
  host.setAttribute("aria-valuemin", 0); host.setAttribute("aria-valuemax", n - 1);
  // home = the app's time; rest = where a tap, drag or arrow key left the dot (it stays there)
  let cur = Math.max(0, Math.min(n - 1, index ?? 0)), home = cur, rest = cur, dragging = false;
  const place = (i, showTip) => {
    cur = Math.max(0, Math.min(n - 1, i));
    const x = (cur / (n - 1)) * 100, y = ((h - pad - (main.values[cur] / max) * (h - pad * 2)) / h) * 100;
    line.style.left = dot.style.left = `${x}%`; dot.style.top = `${y}%`;
    tip.innerHTML = describe(cur);
    const W = host.clientWidth, tw = tip.offsetWidth, px = (x / 100) * W;
    tip.style.left = `${Math.max(0, Math.min(W - tw, px - tw / 2))}px`;
    tip.classList.toggle("show", !!showTip);
    host.setAttribute("aria-valuenow", cur); host.setAttribute("aria-valuetext", tip.textContent);
    host.classList.toggle("moved", cur !== home);
    onMove?.(cur, cur === home);
  };
  const fromEvent = (e) => { const r = host.getBoundingClientRect(); return Math.round(((e.clientX - r.left) / r.width) * (n - 1)); };
  host.addEventListener("pointerdown", (e) => { dragging = true; host.setPointerCapture(e.pointerId); place(fromEvent(e), true); });
  host.addEventListener("pointermove", (e) => { if (dragging || e.pointerType === "mouse") place(fromEvent(e), true); });
  host.addEventListener("pointerup", (e) => { if (!dragging) return; dragging = false; place(fromEvent(e), true); rest = cur; });
  host.addEventListener("pointercancel", () => { dragging = false; place(rest, false); });
  host.addEventListener("pointerleave", () => { if (!dragging) place(rest, false); });
  host.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { place(cur + (e.key === "ArrowRight" ? 1 : -1), true); rest = cur; e.preventDefault(); }
    if (e.key === "Home" || e.key === "Escape") { rest = home; place(home, false); }
  });
  host.addEventListener("blur", () => place(rest, false));
  place(cur, false);
  return { reset: () => { rest = home; place(home, false); } };
}

/* The crowd index card: follows the chart, so tapping 7:30 am shows 7:30 am's number and level. */
function crowdIndexCard(root, p, { slot0 = 10 } = {}) {
  const curve = p.curve;
  const homeSlot = Math.floor(state.minute / 30);
  const trend = (s) => {
    const d = curve[s] - curve[(s + 47) % 48];
    return Math.abs(d) < 2 ? "About as busy as half an hour before." : d < 0 ? "Calmer than half an hour before." : "Busier than half an hour before.";
  };
  return (i, atHome) => {
    const s = atHome ? homeSlot : i + slot0, v = atHome ? p.network_index : curve[s];
    $(".ci-when", root).textContent = atHome ? (state.live ? "live" : clock(state.minute)) : clock(s * 30);
    $(".ci-num", root).innerHTML = crowdFig(level(v));
    $(".ci-line", root).textContent = `${trend(s)} Busiest at ${clock(toMin(p.peak_time))}.`;
    $(".ci-back", root).hidden = atHome;
  };
}

/* Set a planned time from any chart and refresh the page around it. */
function setTime(minute, day) {
  state.live = false; state.minute = ((minute % 1440) + 1440) % 1440; if (day) state.day = day;
  updateWhen(); render({ quiet: true });
}
const liveLink = () => state.live ? "" : `<button class="link t-small-strong" onclick="goLive();render({quiet:true})">Back to live time</button>`;


/* A time slider in place of a chart (as on Crowding): the track is the day's colours, the reading shows the time picked. */
const bands = (cols) => cols.map((c, j) => `${c} ${(100 * j / cols.length).toFixed(2)}% ${(100 * (j + 1) / cols.length).toFixed(2)}%`).join(",");
const slideHTML = (id, n, now, track) => `<div class="cslide" id="${id}"><p class="cs-read" aria-live="polite"></p>
  <input type="range" class="cs-range" min="0" max="${n - 1}" step="1" value="${Math.max(0, Math.min(n - 1, now))}" aria-label="Time of day" style="--heat:linear-gradient(90deg,${track})"></div>`;
function wireSlide(id, read) {
  const box = $(`#${id}`); if (!box) return;
  const r = $("input", box), out = $(".cs-read", box);
  const show = () => { const [html, label] = read(+r.value); out.innerHTML = html; r.setAttribute("aria-valuetext", label); };
  r.oninput = show; show();
}
/* The stop or station's own vehicle, turning slowly as it floats (three.js, loaded only here). The still picture
   stays if WebGL or the script isn't there, or motion is reduced. */
// a station's hours 5 am to midnight against its own busiest hour (people in + out), in four steps like the crowd colours
const BUSY = ["Quiet", "Fairly busy", "Busy", "Packed"];
const stnBusy = (s) => { const t = s.entries.slice(5, 24).map((v, i) => v + s.exits[i + 5]), top = Math.max(1, ...t); return t.map((x) => (x / top < 0.4 ? 0 : x / top < 0.6 ? 1 : x / top < 0.8 ? 2 : 3)); };
// on the map: the vehicle floats over its own stop or station, with the name above it
const vehPin = (kind) => L.divIcon({ className: "v3d-pin", iconSize: [120, 84], iconAnchor: [60, 74], tooltipAnchor: [0, -66], html: float3d(kind) });
const float3d = (kind) => `<div class="v3d" data-v3d="${kind}" aria-hidden="true">${veh(kind)}</div>`;
let v3dLib = null;
function spin3d(root = view) {
  const el = $("[data-v3d]", root);
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  v3dLib ??= new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "/3d/vehicles.js"; sc.onload = ok; sc.onerror = no; document.head.append(sc); });
  v3dLib.then(() => {
    if (!el.isConnected) return;
    const c = document.createElement("canvas"); el.append(c);
    let h; try { h = window.Vehicles3D.mount(c, { kind: el.dataset.v3d, spin: true, pad: 0.02 }); } catch { c.remove(); return; }
    el.classList.add("live");
    const t = setInterval(() => { if (!c.isConnected) { clearInterval(t); h.destroy(); } }, 1000);   // left the page: free the GPU
  }).catch(() => (v3dLib = null));
}

const routeRow = (r, sub) => `<a class="row" href="#/route/${enc(r.id)}" style="text-decoration:none;color:inherit">${plate(r)}
  <span class="row-main"><b>Towards ${esc(r.towards)}</b><small>${sub ?? `${r.ac ? "AC" : "Non-AC"} · route ${esc(routeName(r.number))}`}</small></span>
  <span class="row-value">${pill(r.level)}</span>${chev}</a>`;

/* ---------- stop and place search (autocomplete) ----------
   A trip can start or end at a stop, at the rider's GPS position, or at any searched place
   (an address or landmark, from OpenStreetMap via Photon). A place travels as the key
   "@lat,lon~Name"; the planner tries every stop within a walk of it and picks the one that
   gives the best trip. */
const PHOTON = "https://photon.komoot.io/api/";
const isPlace = (key) => typeof key === "string" && key.startsWith("@");
const placeKey = (la, lo, name) => `@${(+la).toFixed(5)},${(+lo).toFixed(5)}~${name}`;
const placeLabel = (key) => key.split("~")[1] || "Your location";
/* Place search: Google's (Places API, autocomplete) when the Google key works, else OpenStreetMap's (Photon).
   A Google suggestion has no position until picked: resolve() fetches it then, ending the search session,
   which is how Google bills one search. */
/* The name of a spot on the map (for a dropped pin): its street and area, from OpenStreetMap. */
/* The address of a point, from Google: the Geocoding API when the key allows it, else Google Places, where the
   nearest places' addresses give the road and the area, e.g. "Baba Kharak Singh Rd, Connaught Place". Kept per ~10 m spot for the visit. */
/* ---- Weather (Google Weather API): the temperature, and advice when rain or heat changes the trip ---- */
const WX = "https://weather.googleapis.com/v1", wxSeen = new Map();
const RC = [28.6329, 77.2196];                    // Rajiv Chowk, when we don't know where you are
async function weatherAt(lat, lon) {
  const k = `${lat.toFixed(2)},${lon.toFixed(2)}`, hit = wxSeen.get(k);
  if (hit && Date.now() - hit.at < 15 * 60e3) return hit.v;
  try {
    const key = (await mapConfig()).google_key;
    if (!key) return null;
    const q = `key=${key}&location.latitude=${lat.toFixed(4)}&location.longitude=${lon.toFixed(4)}`;
    const [c, f] = await Promise.all([`${WX}/currentConditions:lookup?${q}`, `${WX}/forecast/hours:lookup?${q}&hours=4`]
      .map((u) => fetch(u, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    if (!c?.temperature) return null;              // the key doesn't allow the Weather API yet: show nothing
    const wet = (t) => /RAIN|SHOWER|THUNDER|DRIZZLE/.test(t || "");
    const soon = (f?.forecastHours || []).find((h) => wet(h.weatherCondition?.type) || (h.precipitation?.probability?.percent ?? 0) >= 60);
    const ist = soon && new Date(new Date(soon.interval.startTime).getTime() + 330 * 60e3);
    const v = { temp: Math.round(c.temperature.degrees), feels: Math.round(c.feelsLikeTemperature?.degrees ?? c.temperature.degrees),
      text: (c.weatherCondition?.description?.text || "").toLowerCase(), wetNow: wet(c.weatherCondition?.type),
      rainAt: ist ? ist.getUTCHours() * 60 : null };
    wxSeen.set(k, { at: Date.now(), v });
    return v;
  } catch { return null; }
}
const wxAdvice = (v) => v.wetNow ? "Raining now. Buses run slower in rain; the metro keeps its times."
  : v.rainAt != null ? `Rain likely around ${clock(v.rainAt)}. Leave a little early, or take the metro.`
  : v.feels >= 40 ? `Feels like ${v.feels}°. Wait in the shade; the metro is cooler.` : "";
const wxHTML = (v) => `${IC.sun}<span>${v.temp}°${v.text ? `, ${esc(v.text)}` : ""}.</span>${wxAdvice(v) ? ` <span>${wxAdvice(v)}</span>` : ""}`;
async function homeWeather() {
  const at = await (myFix || Promise.reject()).then((c) => (inDelhi(c) ? [c.latitude, c.longitude] : RC)).catch(() => RC);
  const v = await weatherAt(...at), el = $("#wx");
  if (v && el) { el.innerHTML = wxHTML(v); el.hidden = false; }
}

/* ---- Street View: "See the stop" on bus trips opens Google's look-around view of the boarding stop, only when asked ---- */
const svSeen = new Map();
const bearing = (a, b) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r),
  x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
  return Math.round((Math.atan2(y, x) / r + 360) % 360); };
/* The free metadata check: is there Street View within 60 m of the stop? null when not, or when it can't be asked. */
async function svMeta(at) {
  if (svSeen.has(at)) return svSeen.get(at);
  let m = null;
  try {
    const key = (await mapConfig()).google_key;
    if (key) m = await (await fetch(`https://maps.googleapis.com/maps/api/streetview/metadata?location=${at}&radius=60&source=outdoor&key=${key}`)).json();
  } catch { /* offline: no button */ }
  m = m?.status === "OK" ? m : null;
  svSeen.set(at, m);
  return m;
}
const stopView = (p, name) => p ? `<button type="button" class="btn secondary see-stop" data-at="${p[0]},${p[1]}" data-name="${esc(name)}" hidden>${IC.eye}<span>See the stop</span></button>` : "";
// watch the row the button sits in: a hidden button never comes into view
const svWatch = "IntersectionObserver" in window ? new IntersectionObserver((es) => es.forEach(async (e) => {
  if (!e.isIntersecting) return;
  svWatch.unobserve(e.target);
  const b = $(".see-stop", e.target);
  if (b && await svMeta(b.dataset.at)) b.hidden = false;
}), { rootMargin: "100px" }) : null;
const watchStops = (root) => svWatch && $$(".see-stop[hidden]", root).forEach((el) => svWatch.observe(el.parentElement));
async function openStreetView(at, name) {
  const m = await svMeta(at);
  if (!m) return;
  $("#sv")?.remove();                               // one at a time
  const d = document.createElement("dialog");
  d.id = "sv"; d.className = "away sv card"; d.setAttribute("aria-labelledby", "sv-title");
  d.innerHTML = `<div class="sv-head"><h2 class="t-heading" id="sv-title">Street view near ${esc(name)}</h2>
    <button type="button" class="icon-btn sv-x" aria-label="Close">${IC.close}</button></div>
    <div class="sv-box"><div class="sv-pano"></div>${/^\d{4}/.test(m.date || "") ? `<span class="sv-date">Photo from ${m.date.slice(0, 4)}</span>` : ""}</div>`;
  document.body.appendChild(d);
  const shut = () => { d.close(); d.remove(); };   // removing the dialog drops the panorama
  $(".sv-x", d).onclick = shut;
  d.addEventListener("cancel", (e) => { e.preventDefault(); shut(); });   // Esc
  d.addEventListener("click", (e) => { if (e.target === d) shut(); });     // a tap on the backdrop
  d.showModal();
  try {
    const { StreetViewPanorama } = await (await Basemap.google(await mapConfig())).importLibrary("streetView");
    if (!d.isConnected) return;
    const stop = at.split(",").map(Number);
    new StreetViewPanorama($(".sv-pano", d), { pano: m.pano_id, pov: { heading: bearing([m.location.lat, m.location.lng], stop), pitch: 0 }, zoom: 0,
      addressControl: false, fullscreenControl: false, linksControl: false, motionTracking: false, motionTrackingControl: false, showRoadLabels: false });
  } catch { $(".sv-pano", d).innerHTML = `<p class="t-small muted sv-off">Street view could not load. Check your connection and try again.</p>`; }
}
document.addEventListener("click", (e) => { const b = e.target.closest?.(".see-stop"); if (b) openStreetView(b.dataset.at, b.dataset.name); });
const geoSeen = new Map();
/* The full street address of a point, house number and all, for a From box filled from your location.
   The trip still starts from "Your location" (the key); only the box shows the address. */
async function fullAddress(lat, lon) {
  try {
    const g = await Basemap.google(await mapConfig());
    const { Geocoder } = await g.importLibrary("geocoding");
    const { results } = await new Geocoder().geocode({ location: { lat, lng: lon }, language: "en" });
    const r = results.find((x) => /street_address|premise|subpremise/.test(x.types.join())) || results.find((x) => !x.types.includes("plus_code"));
    return r ? r.formatted_address.replace(/, India$/, "").replace(/^[A-Z0-9]{4}\+[A-Z0-9]+,?\s*/, "") : null;
  } catch { return null; }
}
const ROAD = /(^|\s)(rd|road|marg|cir|circle|street|st|lane|ln|chowk|path|highway|hwy|bypass|flyover|expressway)\.?(\s|$)/i;
const tidy = (t) => t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : t;
async function whereIs(lat, lon) {
  const k = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  if (geoSeen.has(k)) return geoSeen.get(k);
  try {
    const g = await Basemap.google(await mapConfig());
    if (!g?.importLibrary) return null;
    try {                               // Google's address lookup first: the street address of the point itself
      const { Geocoder } = await g.importLibrary("geocoding");
      const { results } = await new Geocoder().geocode({ location: { lat, lng: lon }, language: "en" });
      // the colony or pocket first ("Pocket D, Lok Nayak Puram"), as locals name a spot; the road only where no colony is named
      const part = (r, t) => r.address_components.find((c) => c.types.includes(t))?.long_name;
      const areaOf = (r) => part(r, "sublocality_level_1") || part(r, "sublocality") || part(r, "neighborhood") || part(r, "locality");
      const ok = results.filter((x) => !x.types.includes("plus_code"));
      const colony = ok.find((x) => part(x, "sublocality_level_2") || part(x, "sublocality_level_3"));
      const roadR = ok.find((x) => part(x, "route") && !/unnamed/i.test(part(x, "route")));
      const top = ok[0];
      let name;
      if (colony) {
        const l2 = part(colony, "sublocality_level_2");
        const l3 = part(colony, "sublocality_level_3") || (l2 && part(ok.find((x) => part(x, "sublocality_level_3") && part(x, "sublocality_level_2") === l2) || {address_components: []}, "sublocality_level_3"));
        name = [l3, l2 || areaOf(colony)];
      } else name = roadR ? [part(roadR, "route"), areaOf(roadR)] : top ? [areaOf(top)] : [];
      const label = name.filter(Boolean).filter((x, n, a) => a.indexOf(x) === n).join(", ");
      if (label) { geoSeen.set(k, label); return label; }
    } catch { /* refused or failed: Google Places below */ }
    const { Place, SearchNearbyRankPreference } = await g.importLibrary("places");
    const { places } = await Place.searchNearby({ fields: ["shortFormattedAddress"], locationRestriction: { center: { lat, lng: lon }, radius: 150 },
      maxResultCount: 5, rankPreference: SearchNearbyRankPreference.DISTANCE, language: "en" });
    const parts = places.map((p) => (p.shortFormattedAddress || "").split(",").map((x) => x.trim()).filter(Boolean)).filter((a) => a.length);
    if (!parts.length) return null;
    const area = tidy(parts[0].length > 1 ? parts[0][parts[0].length - 2] : parts[0][0]);
    const road = parts.flat().find((x) => ROAD.test(x) && x !== area && !/\d/.test(x));
    const name = road ? `${tidy(road)}, ${area}` : area;
    geoSeen.set(k, name);
    return name;
  } catch { return null; }
}
let gToken = null;
async function googlePlaces(q) {
  const g = await Basemap.google(await mapConfig());
  if (!g?.importLibrary) return null;
  const { AutocompleteSuggestion, AutocompleteSessionToken } = await g.importLibrary("places");
  gToken ||= new AutocompleteSessionToken();
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input: q, sessionToken: gToken, includedRegionCodes: ["in"], language: document.documentElement.lang === "hi" ? "hi" : "en",
    locationRestriction: { west: 76.8, south: 28.3, east: 77.6, north: 28.95 },
  });
  return suggestions.filter((x) => x.placePrediction).slice(0, 6).map(({ placePrediction: pp }) => {
    const name = pp.mainText?.text || pp.text?.text || "Place";
    return { kind: "place", google: true, name, sub: pp.secondaryText?.text || "Place", resolve: async () => {
      const place = pp.toPlace();
      await place.fetchFields({ fields: ["location"] });
      gToken = null;
      return { kind: "place", key: placeKey(place.location.lat(), place.location.lng(), name), name };
    } };
  });
}
async function searchPlaces(q, signal) {
  if (Basemap.usable()) {
    try { const g = await googlePlaces(q); if (g) return g; } catch { /* Google refused (billing, API off): use OpenStreetMap */ }
  }
  const u = `${PHOTON}?q=${enc(q)}&limit=6&lang=en&bbox=76.8,28.3,77.6,28.95&lat=28.62&lon=77.21`;
  const r = await fetch(u, { signal }); if (!r.ok) return [];
  const seen = new Set();
  return ((await r.json()).features || []).map((f) => {
    const p = f.properties || {}, [lo, la] = f.geometry?.coordinates || [];
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ");
    const sub = [p.street !== name ? p.street : null, p.district || p.locality, p.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(", ");
    return name && la && !/^duplicate of/i.test(name) ? { kind: "place", key: placeKey(la, lo, name), name, sub: sub || "Place" } : null;
  }).filter((x) => x && !seen.has(x.name + x.sub) && seen.add(x.name + x.sub));
}
// Delhi and the edges the buses and metro reach (Gurugram, Noida, Ghaziabad)
const inDelhi = (c) => c.latitude > 28.3 && c.latitude < 28.95 && c.longitude > 76.8 && c.longitude < 77.6;
const inDelhiOnly = (c) => { if (!inDelhi(c)) throw new Error("You're outside Delhi. Type a place or stop in Delhi instead."); return c; };
/* Once each time the page loads (so again after a refresh), when the rider's location is outside Delhi:
   say what the app covers and offer to pick a start. */
let awayShown = false;
function awayCard() {
  if (awayShown || $("#away")) return;
  awayShown = true;
  const d = document.createElement("dialog");
  d.id = "away"; d.className = "away card"; d.setAttribute("aria-labelledby", "away-title");
  d.innerHTML = `<span class="away-icon">${IC.pin}</span>
    <h2 class="t-heading" id="away-title">Planning a trip in Delhi?</h2>
    <p class="t-small muted">You seem to be outside Delhi right now. Tell us where your trip starts and we'll make the route easy.</p>
    <ul class="away-list">
      <li>${IC.bus}<span>DTC buses, with how full they get</span></li>
      <li>${IC.metro}<span>Every metro line and station</span></li>
    </ul>
    <div class="away-acts"><button type="button" class="btn primary" data-go>Choose where to start</button><button type="button" class="btn quiet" data-no>Not now</button></div>`;
  document.body.appendChild(d);
  const shut = () => { d.close(); d.remove(); };
  d.querySelector("[data-no]").onclick = shut;
  d.addEventListener("cancel", (e) => { e.preventDefault(); shut(); });
  d.addEventListener("click", (e) => { if (e.target === d) shut(); });   // a tap outside the card
  d.querySelector("[data-go]").onclick = () => {
    shut();
    const go = () => $("#p-from")?.focus();
    if (/^#\/plan/.test(location.hash)) go(); else { location.hash = "#/plan"; setTimeout(go, 300); }
  };
  d.showModal();
}
function myLocation() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no(new Error("This browser can't share its location. Type a place or stop instead."));
    navigator.geolocation.getCurrentPosition((pos) => {
      if (!inDelhi(pos.coords)) awayCard();   // the map still shows where you are; planning from there is refused (inDelhiOnly)
      ok(pos.coords);
    },
      (e) => no(new Error(e.code === 1 ? "Location is blocked for this site. Type a place or stop instead." : "Couldn't find your location. Type a place or stop instead.")),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  });
}
/* Suggestions follow the Bus | Metro choice (input.dataset.od marks a field that does): bus stops or
   metro stations, then places. A station is used as a place at the station, so both modes can plan from it. */
const stationItem = (m) => ({ kind: "station", key: placeKey(m.lat, m.lon, m.name), name: m.name,
  subHTML: (m.line_names || []).map((n, k) => lineChip({ name: n, color: m.line_colors[k] })).join("") });
const metroField = (input) => !!input.dataset.od && planMode === "metro";
function autocomplete(input, onPick, { gps = false } = {}) {
  const fieldEl = input.closest(".field"), inputEl = input.closest(".input");
  const box = document.createElement("div"); box.className = "suggest card"; box.setAttribute("role", "listbox");
  box.id = `${input.id}-list`; box.setAttribute("aria-label", "Matching stops"); inputEl.appendChild(box);
  input.setAttribute("role", "combobox"); input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", box.id); input.setAttribute("aria-expanded", "false");
  const GPS = { kind: "gps", name: "Use my current location", sub: "We'll pick the stop near you that gives the best trip" };
  let stops = [], places = [], items = [], hl = 0, timer, ctl, quiet = false;
  const close = () => { box.classList.remove("show"); input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
  const pick = async (s) => {
    close(); fieldEl.classList.remove("error");
    if (s.kind === "map") { input.blur(); return openPicker(input.id.split("-")[0], input.dataset.od); }
    if (s.kind === "gps") {
      const before = input.value; input.value = "Finding you…"; delete input.dataset.key;
      try {
        const c = inDelhiOnly(await myLocation());
        s = { key: placeKey(c.latitude, c.longitude, "Your location"), name: (await fullAddress(c.latitude, c.longitude)) || "Your location" };
      } catch (e) { input.value = before; quiet = true; fieldError(input, e.message); return; }
    }
    if (s.resolve) {                       // a Google suggestion: find where it is now
      const before = input.value; input.value = s.name;
      try { s = await s.resolve(); } catch { input.value = before; quiet = true; fieldError(input, "Couldn't find that place. Try another or pick a stop."); return; }
    }
    input.value = s.name; input.dataset.key = s.key; onPick?.(s);
  };
  const row = (s, i) => {
    const icon = s.kind === "gps" ? IC.locate : s.kind === "map" ? IC.map : s.kind === "place" ? IC.place : s.kind === "station" ? IC.metro : IC.pin;
    const sub = s.subHTML ?? esc(s.kind ? s.sub : plural(s.routes, "route"));
    return `<button type="button" role="option" id="${box.id}-${i}" aria-selected="${i === hl}" tabindex="-1" class="row ${i === hl ? "hl" : ""}${s.kind === "gps" || s.kind === "map" ? " gps" : ""}${s.kind === "station" ? " station" : ""}" data-i="${i}"><span class="pin">${icon}</span><span class="row-main"><b>${esc(s.name)}</b><small>${sub}</small></span></button>`;
  };
  const draw = () => {
    const q = input.value.trim();
    const top = gps ? [{ ...GPS, sub: metroField(input) ? "We'll find the stations near you" : GPS.sub }] : [];
    if (input.dataset.od && !q) top.push({ kind: "map", name: "Choose on map", sub: "Move the map to the spot, or tap a stop" });
    items = [...top, ...stops, ...places];
    if (!items.length && !q) return close();
    hl = Math.max(0, Math.min(hl, items.length - 1));
    const group = (t) => `<div class="suggest-group t-caption">${t}</div>`;
    const o = top.length;
    box.innerHTML = top.map(row).join("")
      + (stops.length ? group(stops[0].kind === "station" ? "Metro stations" : "Bus stops") + stops.map((s, i) => row(s, i + o)).join("") : "")
      + (places.length ? group("Places") + places.map((s, i) => row(s, i + o + stops.length)).join("") + `<div class="suggest-credit t-caption">${places[0].google ? "Places by Google" : "Places © OpenStreetMap contributors"}</div>` : "")
      + (q && !stops.length && !places.length ? `<div class="row-empty">${metroField(input) ? "No station or place by that name. Try part of it, such as \"Rajiv\"." : "No stop or place by that name. Try part of it, such as \"Saket\"."}</div>` : "");
    $$("[data-i]", box).forEach((b) => (b.onmousedown = (e) => { e.preventDefault(); pick(items[+b.dataset.i]); }));
    box.classList.add("show"); input.setAttribute("aria-expanded", "true");
    if (items.length) input.setAttribute("aria-activedescendant", `${box.id}-${hl}`); else input.removeAttribute("aria-activedescendant");
  };
  const seen = new Map();                                       // answers already fetched, per mode and text
  const lookup = (now) => {
    clearTimeout(timer); ctl?.abort();
    const q = input.value.trim();
    if (!q) { stops = []; places = []; hl = 0; return draw(); }
    const run = async () => {
      ctl = new AbortController(); const mine = ctl;
      const metro = metroField(input), ck = `${metro ? "m" : "b"}${q.toLowerCase()}`;
      const placesP = q.length >= 2 ? searchPlaces(q, mine.signal).catch(() => []) : Promise.resolve([]);   // asked at once: Google is the slow one
      try {
        if (!seen.has(ck)) seen.set(ck, metro ? (await api(`/api/metro/stations?q=${enc(q)}&limit=6`)).map(stationItem) : await api(`/api/stops?q=${enc(q)}&limit=6`));
        stops = seen.get(ck);
      } catch { stops = []; }
      if (mine.signal.aborted) return;
      places = []; hl = stops.length && gps ? 1 : 0; draw();
      places = await placesP;
      if (!mine.signal.aborted && input.value.trim() === q) { if (!stops.length && places.length) hl = gps ? 1 : 0; draw(); }
    };
    if (now) run(); else timer = setTimeout(run, 60);
  };
  /* Metro field touched: the stations around the point already in the box (a bus stop or place), else the busiest, at once */
  const offerStations = async () => {
    clearTimeout(timer); ctl?.abort(); ctl = new AbortController(); const mine = ctl;
    const k = input.dataset.key, m = isPlace(k) && k.match(/^@(-?[\d.]+),(-?[\d.]+)/);
    const at = m ? [m[1], m[2]] : k ? await allStops().then((r) => { const x = r.find((y) => y.key === k); return x && [x.lat, x.lon]; }).catch(() => null) : null;
    try { stops = (await api(`/api/metro/stations?limit=6${at ? `&lat=${at[0]}&lon=${at[1]}` : ""}`)).map(stationItem); } catch { stops = []; }
    if (mine.signal.aborted) return;
    places = []; hl = stops.length && gps ? 1 : 0; draw();
  };
  const onFocus = () => {
    if (quiet) { quiet = false; return; }                       // focus from an error message: let it be read
    if (metroField(input)) return input.value.trim() && !input.dataset.key ? lookup(true) : offerStations();
    if (!input.value.trim() || isPlace(input.dataset.key)) { stops = []; places = []; hl = 0; draw(); }
  };
  input.addEventListener("input", () => { delete input.dataset.key; lookup(); });
  input.addEventListener("focus", onFocus);
  input.refocus = onFocus;                                       // the Bus | Metro switch asks a box in use to suggest again
  input.addEventListener("blur", () => setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (!box.classList.contains("show")) return;
    if (e.key === "ArrowDown") { hl = Math.min(items.length - 1, hl + 1); draw(); e.preventDefault(); }
    if (e.key === "ArrowUp") { hl = Math.max(0, hl - 1); draw(); e.preventDefault(); }
    if (e.key === "Enter" && items[hl] && input.value.trim()) { pick(items[hl]); e.preventDefault(); e.stopPropagation(); }
    if (e.key === "Escape") close();
  });
}

async function stopFromInput(input) {
  if (input.dataset.key) return { key: input.dataset.key, name: input.value };
  if (!input.value.trim()) return null;
  let [s] = metroField(input)
    ? (await api(`/api/metro/stations?q=${enc(input.value)}&limit=1`).catch(() => [])).map(stationItem)
    : await api(`/api/stops?q=${enc(input.value)}&limit=1`);
  if (!s) { try { [s] = await searchPlaces(input.value.trim()); if (s?.resolve) s = await s.resolve(); } catch { s = null; } }     // no stop by that name: the best matching place
  if (s) { input.value = s.name; input.dataset.key = s.key; }
  return s || null;
}
function setStop(input, s) { if (s) { input.value = s.name; input.dataset.key = s.key; } }
async function stopByKey(key) { if (!key) return null; if (isPlace(key)) return { key, name: placeLabel(key) }; const [s] = await api(`/api/stops?q=${enc(key)}&limit=1`); return s?.key === key ? s : s || null; }
function fieldError(input, msg) { const f = input.closest(".field"); f.classList.add("error"); f.querySelector(".hint").textContent = msg; input.focus(); }

/* form with From / Swap / To used on Home, Plan and Best time */
function odForm({ prefix, from, to }) {
  return `${field(`${prefix}-from`, "From", "Stop, place or your location", IC.dot, "next")}
    <button type="button" class="swap quiet t-small-strong" id="${prefix}-swap">${IC.swap}Swap</button>
    ${field(`${prefix}-to`, "To", "Stop or place", IC.pin)}`;
}
function wireOD(prefix, { from, to, modal = prefix !== "b" } = {}) {
  const fi = $(`#${prefix}-from`), ti = $(`#${prefix}-to`);
  if (modal) {                                  // Best time stays with buses
    fi.dataset.od = "from"; ti.dataset.od = "to"; fi.placeholder = PH[planMode][0]; ti.placeholder = PH[planMode][1];
    [fi, ti].forEach((i) => {                     // a map button at the end of the field: the full-page map
      i.closest(".input").insertAdjacentHTML("beforeend", `<button type="button" class="in-map" title="Choose on map" aria-label="Choose ${i === fi ? "where you start" : "where you go"} on the map">${IC.map}</button>`);
      i.closest(".input").querySelector(".in-map").onclick = () => openPicker(prefix, i.dataset.od);
    });
  }
  autocomplete(fi, () => !ti.dataset.key && ti.focus(), { gps: true }); autocomplete(ti);
  setStop(fi, from); setStop(ti, to);
  $(`#${prefix}-swap`).onclick = () => {
    const a = { v: fi.value, k: fi.dataset.key }, b = { v: ti.value, k: ti.dataset.key };
    fi.value = b.v; ti.value = a.v;
    b.k ? (fi.dataset.key = b.k) : delete fi.dataset.key; a.k ? (ti.dataset.key = a.k) : delete ti.dataset.key;
  };
  return async () => {
    const [f, t] = [await stopFromInput(fi), await stopFromInput(ti)];
    if (!f) { fieldError(fi, "Choose where you are starting from."); return null; }
    if (!t) { fieldError(ti, "Choose where you are going."); return null; }
    if (f.key === t.key) { fieldError(ti, "Choose a different place from where you start."); return null; }
    return { from: f, to: t };
  };
}

function saveRecent(from, to) {
  if (previewNow()) return;                     // a preview trip is not one you made
  const list = store.get("ss-recent", []).filter((r) => !(r.from.key === from.key && r.to.key === to.key));
  list.unshift({ from: { key: from.key, name: from.name }, to: { key: to.key, name: to.name } });
  store.set("ss-recent", list.slice(0, 15));
}
function recentHTML(title = "Recent trips") {
  const list = store.get("ss-recent", []).slice(0, 5);
  if (!list.length) return "";
  return `<div class="section-title"><h3 class="t-heading">${title}</h3></div><div class="card rows">${list.map((r) => `<a class="row" style="text-decoration:none;color:inherit" href="#/plan?from=${enc(r.from.key)}&to=${enc(r.to.key)}"><span class="pin">${IC.history}</span><span class="row-main"><b>${esc(r.to.name)}</b><small>from ${esc(r.from.name)}</small></span>${chev}</a>`).join("")}</div>`;
}

/* ---------- live time ---------- */
function updateWhen() {
  const n = nowIST();
  $("#when-dot").classList.toggle("off", !state.live);
  $("#when-tag").classList.toggle("off", !state.live);
  // live: just "Live" and the green dot (it's always now); a chosen time: the amber dot, the day and the time
  $("#when-tag").textContent = "Live";
  const dayWord = state.day === "sunday" ? "Sun" : state.day === "saturday" ? "Sat" : "Weekday";
  $("#when-label").innerHTML = state.live ? "" : `<span class="when-day${state.day === "weekday" ? " wk" : ""}">${dayWord} </span>${clock(state.minute)}`;
  $("#when").classList.toggle("live", state.live);
  $("#when").setAttribute("aria-label", state.live ? `Live, ${clock(state.minute)}. Change day and time` : `Planned for ${dayWord} ${clock(state.minute)}. Change day and time`);
}
function tick() {
  if (!state.live) return updateWhen();
  const n = nowIST();
  const slotChanged = Math.floor(n.minute / 30) !== state.liveSlot || n.day !== state.day;
  state.minute = n.minute; state.day = n.day; state.liveSlot = Math.floor(n.minute / 30);
  updateWhen();
  if (slotChanged) render({ quiet: true });   // new half hour: crowding has moved on
}
function goLive() { state.live = true; state.liveSlot = null; tick(); }

function setupWhen() {
  const range = $("#time-range"), big = $("#time-big");
  const paint = () => { big.textContent = clock(+range.value); range.style.setProperty("--p", `${((range.value - 300) / 1110) * 100}%`); };
  const close = () => { $("#scrim").classList.remove("show"); $("#dialog-when").classList.remove("show"); };
  $("#when").onclick = () => {
    range.value = Math.max(300, Math.min(1410, state.minute)); paint();
    $$("#seg-day button").forEach((b) => b.classList.toggle("on", b.dataset.v === state.day));
    $("#when-live").hidden = state.live;
    $("#scrim").classList.add("show"); $("#dialog-when").classList.add("show");
  };
  range.oninput = paint;
  $$("#seg-day button").forEach((b) => (b.onclick = () => $$("#seg-day button").forEach((x) => x.classList.toggle("on", x === b))));
  $("#when-cancel").onclick = close; $("#scrim").onclick = close;
  document.addEventListener("keydown", (e) => e.key === "Escape" && close());
  $("#when-done").onclick = () => {
    state.live = false; state.minute = +range.value; state.day = $("#seg-day button.on")?.dataset.v || state.day;
    close(); updateWhen(); render({ quiet: true });
  };
  $("#when-live").onclick = () => { close(); goLive(); render({ quiet: true }); };
}

/* ================================================================= maps
   Leaflet (bundled in /vendor/leaflet) on a light CARTO basemap of OpenStreetMap data.
   Lines are coloured stretch by stretch with the same crowd colours as everywhere else. */
const DELHI = [28.62, 77.2];
const liveMaps = [];
let stopsCache = null, configCache = null;
const mapConfig = () => (configCache ||= api("/api/config").catch(() => ({ carto_key: "", google_key: "" })));
/* Some stops share exactly the same spot under two names ("Nehru Place Terminal" and "Nehru Place Bus Terminal").
   Show one dot there, the busiest, so a tap opens the stop people mean. */
const allStops = () => (stopsCache ||= api("/api/stops/map").then((rows) => {
  const seen = new Set();
  return rows.map(([key, name, lat, lon, volume, routes, ac]) => ({ key, name, lat, lon, volume, routes, ac: !!ac }))
    .sort((a, b) => b.volume - a.volume)
    .filter((s) => { const k = `${s.lat.toFixed(4)},${s.lon.toFixed(4)}`; return seen.has(k) ? false : seen.add(k); });
}));
const mapsReady = () => typeof L !== "undefined";

const isDark = () => document.documentElement.dataset.theme === "dark";
/* The map background (Google, CARTO or OpenStreetMap) lives in basemap.js. */
let popupDefaults = false;
function makeMap(el, { center = DELHI, zoom = 11 } = {}) {
  if (!popupDefaults && mapsReady()) {      // cards open clear of the corner buttons
    L.Popup.mergeOptions({ autoPanPaddingTopLeft: L.point(16, 60), autoPanPaddingBottomRight: L.point(64, 16), closeButton: true });
    popupDefaults = true;
  }
  if (!mapsReady() || !el) { if (el) el.innerHTML = `<div class="state"><b class="t-strong">Map unavailable</b><p>The map library didn't load.</p></div>`; return null; }
  const m = L.map(el, { center, zoom, zoomSnap: 0.5, scrollWheelZoom: false, attributionControl: true, zoomControl: false });
  const zc = L.control.zoom({ position: "topright", zoomInTitle: "Zoom in", zoomOutTitle: "Zoom out" }).addTo(m);   // top right; phones pinch instead
  zc.getContainer().classList.add("glass"); zc.getContainer().insertAdjacentHTML("afterbegin", `<span class="glass-warp" aria-hidden="true"></span>`);
  m.on("popupopen", () => el.classList.add("pop-open")).on("popupclose", () => el.classList.remove("pop-open"));   // the card has the map to itself   // lines as SVG: only the lines catch taps, stops below stay tappable
  mapConfig().then((cfg) => alive(m) && Basemap.attach(m, cfg, () => alive(m)));
  m.attributionControl.setPrefix(false);
  // wheel zoom only once someone has clicked into the map, so the page still scrolls
  m.once("focus click", () => m.scrollWheelZoom.enable());
  liveMaps.push(m);
  return m;
}
const alive = (m) => liveMaps.includes(m);
/* A bus on the road now (live feed), seen from above and turned the way it's heading: AC red, non-AC green. */
const busSvg = ([body, lit, dark, roof]) => `<svg viewBox="0 0 20 44" aria-hidden="true"><rect x="2" y="2" width="16" height="40" rx="4" fill="${body}"/><rect x="2" y="2" width="4" height="40" rx="3" fill="${lit}"/><rect x="14" y="2" width="4" height="40" rx="3" fill="${dark}"/><rect x="5" y="9" width="10" height="27" rx="2" fill="${roof}"/><rect x="6.5" y="17" width="7" height="8" rx="1.5" fill="#E6E9ED"/><path d="M7.5 19h5M7.5 21h5M7.5 23h5" stroke="#AEB5BE" stroke-width=".9"/><path d="M4 8Q4 3.6 8 3.6h4Q16 3.6 16 8z" fill="#1E2833"/><path d="M6 6.4q1-1.7 3.2-1.8" stroke="#8DB4D6" stroke-width=".8" fill="none"/><rect x="5" y="38.4" width="10" height="2" rx="1" fill="#1E2833"/><path d="M2.8 10v26M17.2 10v26" stroke="#2A3542" stroke-width=".9"/><circle cx="4.6" cy="3.3" r=".9" fill="#FFE9A8"/><circle cx="15.4" cy="3.3" r=".9" fill="#FFE9A8"/></svg>`;
const BUS3D = { ac: busSvg(["#C62828", "#EF5350", "#8E1B1B", "#E53935"]), plain: busSvg(["#2E7D32", "#5DB360", "#1B5E20", "#43A047"]) };
const liveBusIcon = (b) => L.divIcon({ className: `live-bus${b.ac === false ? " non-ac" : ""}${b.moving === false ? "" : " moving"}`, iconSize: null,
  html: `<span class="lb-rot" style="transform:rotate(${b.heading ?? 0}deg)">${BUS3D[b.ac === false ? "plain" : "ac"]}</span>${b.number ? `<span class="lb-no">${esc(b.number)}</span>` : ""}` });
const seenAgo = (age) => `seen ${age < 60 ? `${age} s` : `${Math.round(age / 60)} min`} ago`;
/* The stops ahead on a line, with the vehicle riding it by the clock: buses from the live feed, trains from the timetable.
   n = { stops: [{ name, time, sec, eta }], at, age }: sec is when each stop is due, in seconds from when n arrived; age how long ago the
   vehicle was at stop `at` (negative: it leaves that stop in a while). Counts go down by themselves; the vehicle moves between stops as
   their times come; adopt(n) takes a fresh answer only when the vehicle has got further than the clock has it, so a stuck one keeps counting. */
function mountTimeline(listEl, { icon, color, note, empty, onTick }) {
  let cur = null, t0 = Date.now(), sig = "", shownAt = null, ol = null, vEl = null, timer = 0;
  const paint = () => {
    const el = Date.now() - t0, ahead = cur.stops.map((s, k) => ({ ...s, k })).filter((s) => s.eta != null);
    onTick?.();
    if (!ahead.length) { sig = ""; ol = null; listEl.innerHTML = `<small>${esc(empty)}</small>`; return; }
    const due = (s) => (s.sec ?? s.eta * 60) * 1000, left = (s) => due(s) - el;
    let at = cur.at; for (const s of ahead) if (s.k > cur.at && left(s) <= 0) at = s.k;      // the stops whose time is up are behind it
    const rows = ahead.filter((s) => s.k >= at), lab = (s) => (left(s) < 30000 ? "Due now" : `In ${Math.ceil(left(s) / 60000)} min`);
    const key = `${at}|${rows.map(lab).join()}`;
    if (!ol || !ol.isConnected) {
      listEl.innerHTML = `<p class="t-caption muted">${esc(note)}</p><ol class="bp-tl" style="--lb-line:${color}"></ol>`;
      ol = $(".bp-tl", listEl); vEl = null; sig = "";
    }
    if (key !== sig) {
      const moved = shownAt != null && at > shownAt, keep = ol.scrollTop;
      sig = key; shownAt = at;
      if (!vEl) { ol.innerHTML = `<em class="tl-bus">${icon}</em>`; vEl = ol.firstChild; }
      ol.querySelectorAll("li").forEach((x) => x.remove());
      ol.insertAdjacentHTML("beforeend", rows.map((s) => s.k === at   // the stop it has just passed, then the ones still to come
        ? `<li class="now${s.here ? " here" : ""}"><i class="tl"></i><span>${esc(s.name)}</span></li>`
        : `<li${s.here ? ` class="here"` : ""}><i class="tl"></i><span>${esc(s.name)}</span><b>${esc(s.time)}<small>${lab(s)}</small></b></li>`).join(""));
      ol.scrollTop = keep;
      if (moved && !matchMedia("(prefers-reduced-motion: reduce)").matches) {          // the list moves up as it passes a stop, the vehicle with it
        vEl.style.transition = "none";
        [...ol.children].forEach((x) => { x.classList.remove("slide"); void x.offsetWidth; x.classList.add("slide"); });
        setTimeout(() => { vEl.style.transition = ""; ol.querySelectorAll(".slide").forEach((x) => x.classList.remove("slide")); }, 480);
      }
    }
    // it rides the line between the stop it has passed and the next one: where it is = how far through that stretch
    const lis = ol.querySelectorAll("li"), mid = (x) => x.offsetTop + x.offsetHeight / 2;
    let f = 0;
    if (rows.length > 1) {
      const start = at === cur.at ? -cur.age * 1000 : due(rows[0]), end = due(rows[1]);
      f = Math.max(0, Math.min(1, (el - start) / Math.max(1, end - start)));
    }
    const y = mid(lis[0]) + f * ((lis[1] ? mid(lis[1]) : mid(lis[0])) - mid(lis[0])) - 18;
    vEl.style.setProperty("--y", `${y.toFixed(1)}px`);
  };
  const api_ = {
    set(n) { cur = n; t0 = Date.now(); sig = ""; paint(); clearInterval(timer); timer = setInterval(() => (listEl.isConnected ? paint() : clearInterval(timer)), 1000); },
    adopt(n) { if (n.at > cur.at && n.at >= shownAt) api_.set(n); else paint(); },
    stop() { clearInterval(timer); },
  };
  return api_;
}
/* A tapped live bus: a card with its route and the stops ahead with expected times, each behind a button.
   Route draws the whole route (crowding now) with the bus on it, live, until the card closes. */
async function openBus(m, rid, reg, mk) {
  const card = document.createElement("div"); card.className = "map-pop bus-pop";
  card.innerHTML = `<div class="bp-body"><small>Loading this bus…</small></div>`;
  const body = card.firstChild;                     // the details go in here, so a close button the host adds stays
  // a map can show the card its own way (the home map floats it over the map); else the dock under the map
  const host = m._busHost || { show: (c) => openCard(m, c, mk), onClose: (fn) => (m._onCardClose = fn) };
  host.show(card, mk);
  host.onClose(() => { m._liveFocus = null; });
  const d = await api(`/api/live/bus/${enc(rid)}?plate=${enc(reg)}`).catch(() => null);
  if (!card.isConnected) return;
  if (!d) { body.innerHTML = `<small>This bus is no longer in the live feed.</small>`; return; }
  if (!mk && d.lat != null) m.panTo([d.lat, d.lon]);               // opened from a trip card: bring the bus into view
  const late = (x) => (Math.abs(x.behind ?? 99) <= 15 && paceText(x.behind) ? `, ${paceText(x.behind)}` : "");   // bigger gaps are a wrong trip start in the feed
  body.innerHTML = `<div class="bp-head">${plate(d.route, "sm")}<div><b>Towards ${esc(d.route.towards)}</b><small class="bp-seen"></small></div></div>
    <div class="map-pop-btns"><button type="button" class="btn secondary" data-a="route" aria-pressed="false">${IC.map}<span>Route</span></button></div>
    <div class="bp-sched"></div>`;
  /* The schedule runs on the clock (see mountTimeline); every few seconds the feed is asked again, which puts the bus where it really is. */
  let seen = { age: d.age, behind: d.behind, t: Date.now() };
  const seenEl = $(".bp-seen", card);
  const tl = mountTimeline($(".bp-sched", card), {
    icon: BUS3D[d.route.ac ? "ac" : "plain"], color: d.route.ac ? "#E53935" : "#2E7D32", empty: "We can't place this bus on its route right now.",
    note: "Expected times, from the usual ride times now",
    onTick: () => { seenEl.textContent = seenAgo(seen.age + Math.round((Date.now() - seen.t) / 1000)) + late(seen); },
  });
  tl.set(d);
  const again = setInterval(async () => {
    if (document.hidden) return;
    try {
      const n = await api(`/api/live/bus/${enc(rid)}?plate=${enc(reg)}`);
      if (!card.isConnected) return tl.stop();
      seen = { age: n.age, behind: n.behind, t: Date.now() };
      tl.adopt(n);
    } catch (e) { if (/no longer/.test(e.message) && card.isConnected) { tl.stop(); $(".bp-sched", card).innerHTML = `<small>This bus is no longer in the live feed.</small>`; } }
  }, 8000);
  const stopLive = () => { tl.stop(); clearInterval(again); };
  host.onClose(stopLive);
  const br = $('[data-a="route"]', card);
  let lay = null;
  const hide = () => { if (lay) { clearRides(lay); m.removeLayer(lay); lay = null; } m._liveFocus = null; br.setAttribute("aria-pressed", "false"); };
  br.onclick = () => {
    if (lay) return hide();
    lay = L.featureGroup().addTo(m);
    drawRide(lay, d.shape, d.profile, d.stops.map((s) => s.name), { map: m, keys: d.stops.map((s) => s.key) });
    m._liveFocus = { rid, plate: reg };               // keep this route's live buses on, zoomed out to the whole route
    br.setAttribute("aria-pressed", "true");
    mk?.setZIndexOffset(1500);
    fitTo(m, lay, 24);
  };
  host.onClose(() => { hide(); mk?.setZIndexOffset(700); });
}
/* Buses on the road near the middle of the map, from the live feed: every 5 s, each gliding to its new place.
   routes, if given, returns the route ids to show (a trip map: only that trip's buses; none = no buses). */
function liveBusLayer(m, centre, routes) {
  const lay = L.layerGroup().addTo(m), shown = new Map();
  m._liveMk = shown;                              // by plate: a trip card can open the bus on the map
  let timer = 0, moveT = 0, busy = false;
  async function load() {
    clearTimeout(timer);
    if (!alive(m)) return;
    timer = setTimeout(load, 5000);               // the feed itself moves every ~25 s; asking at 5 s shows each move within seconds
    if (busy || document.hidden) return;
    const f = m._liveFocus, only = f ? [f.rid] : routes?.();       // a bus's route on show: that route's buses
    if (m.getZoom() < (f ? 0 : only ? 11 : 13) || (only && !only.length)) { lay.clearLayers(); shown.clear(); return; }
    const c = centre(), km = only ? 60 : Math.min(4, c.distanceTo(m.getBounds().getNorthEast()) / 1000);   // a few routes: all their buses, anywhere
    busy = true;
    const d = await api(`/api/live/near?lat=${c.lat.toFixed(4)}&lon=${c.lng.toFixed(4)}&km=${km.toFixed(1)}${only ? `&routes=${enc(only.join(","))}` : ""}`).catch(() => null);
    busy = false;
    if (!d || !alive(m)) return;
    const keep = new Set();
    for (const b of d.buses) {
      const id = b.plate || `${b.rid}@${b.lat},${b.lon}`, tipText = `Live bus ${esc(b.number)} to ${esc(b.towards)}<br><span class="muted">${seenAgo(b.age)}</span>`;
      keep.add(id);
      let mk = shown.get(id);
      if (!mk) {
        mk = L.marker([b.lat, b.lon], { icon: liveBusIcon(b), keyboard: false, zIndexOffset: 700 }).bindTooltip(tipText, { direction: "top", offset: [0, -16] }).addTo(lay);
        if (b.plate) { const rid = b.rid, reg = b.plate, it = mk; mk.on("click", () => openBus(m, rid, reg, it)); }
        shown.set(id, mk);
        continue;
      }
      const el = mk.getElement();
      el?.classList.add("glide");                  // slide to the new place, not jump (off again before any zoom)
      mk.setLatLng([b.lat, b.lon]).setTooltipContent(tipText);
      el?.classList.toggle("moving", b.moving !== false);
      const rot = el?.querySelector(".lb-rot");
      if (rot && b.heading != null) rot.style.transform = `rotate(${b.heading}deg)`;
      setTimeout(() => el?.classList.remove("glide"), 3100);
    }
    for (const [id, mk] of shown) if (!keep.has(id) && id !== m._liveFocus?.plate) { mk.remove(); shown.delete(id); }   // the tapped bus stays while its card is open
  }
  m.on("moveend", () => { clearTimeout(moveT); moveT = setTimeout(load, 400); });
  m.on("zoomend", () => m.getContainer().classList.toggle("lb-near", m.getZoom() >= 15));
  m.getContainer().classList.toggle("lb-near", m.getZoom() >= 15);
  load();
}     // false once the page has moved on and the map is gone
function dropMaps() {
  while (liveMaps.length) {
    const m = liveMaps.pop();
    // a map removed mid zoom animation would finish the animation on nothing: mark it done first
    try { m.stop(); m._animatingZoom = false; m.remove(); } catch {}
  }
}

/* What a crowd level means for a rider, in words (the index alone, "0", reads like an error). */
const READ_HINT = "Hover over or tap the line to see how full each stretch is.";
const SEATS = { Comfortable: "seats likely", Moderate: "a seat is possible", Busy: "you may stand", Packed: "expect to stand" };
const stretchText = (a, b, v) => v == null ? `${esc(a)} to ${esc(b)}`
  : `<b>${esc(a)}</b> to <b>${esc(b)}</b><br><span style="color:${fillOf(v)};font-weight:600">${level(v)}</span> · ${SEATS[level(v)]}`;

/* Stop dots are DOM markers with a fixed size in CSS, so they stay the same size while zooming. */
const dotIcon = (kind = "stop") => L.divIcon({ className: `sdot sdot-${kind}`, iconSize: null, html: "" });

/* A stop card opens just under the map, attached to it, so it never covers the stops around it: the next
   tap reaches the next stop, tapping another stop swaps the card, and tapping the map, × or Escape closes it.
   The chosen stop is marked on the map. */
function openCard(map, content, marker) {
  if (!map || !alive(map)) return;
  const box = map.getContainer();
  let dock = map._dock;
  if (!dock || !dock.isConnected) {
    dock = map._dock = document.createElement("div");
    dock.className = "map-dock"; dock.hidden = true;
    dock.setAttribute("role", "region"); dock.setAttribute("aria-label", "Selected stop"); dock.setAttribute("aria-live", "polite");
    box.insertAdjacentElement("afterend", dock);
    map.on("click", () => closeCard(map));
    dock.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCard(map); });
  }
  map._onCardClose?.(); map._onCardClose = null;          // the card it replaces is done (a dropped pin goes)
  dock.innerHTML = `<button type="button" class="map-dock-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  dock.appendChild(content);
  dock.querySelector(".map-dock-x").onclick = () => closeCard(map);
  const wasOpen = !dock.hidden;
  dock.hidden = false; dock.classList.toggle("swap", wasOpen); box.classList.add("card-open");
  map._cardMk?.getElement()?.classList.remove("is-sel");
  map._cardMk = marker || null;
  marker?.getElement()?.classList.add("is-sel");
}
function closeCard(map) {
  const dock = map?._dock;
  if (!dock || dock.hidden) return;
  map._onCardClose?.(); map._onCardClose = null;
  dock.hidden = true; map.getContainer().classList.remove("card-open");
  map._cardMk?.getElement()?.classList.remove("is-sel"); map._cardMk = null;
}
const cardOn = (mk, make) => mk.on("click", () => openCard(mk._map, make(), mk));
const liveBusesHTML = (routes) => {         // the live buses on their way to a stop, soonest first
  const lv = (routes || []).filter((x) => x.live).sort((x, y) => x.live.eta - y.live.eta).slice(0, 3);
  return lv.length ? `<div class="hp-live"><p class="t-caption muted">Live buses coming</p>${lv.map((x) =>
    `<a class="hp-lv" href="#/route/${enc(x.id)}">${plate(x, "sm")}<span>Towards ${esc(x.towards)}</span><b>${x.live.eta === 0 ? "Due now" : `In ${x.live.eta} min`}</b></a>`).join("")}</div>` : "";
};
const nextTrainsHTML = (b, key) => {        // the next trains at a station, from the timetable
  const rows = (b?.trains || []).filter((t) => t.next.length).sort((x, y) => x.next[0] - y.next[0]).slice(0, 3);
  return rows.length ? `<div class="hp-live"><p class="t-caption muted">Next trains · timetable</p>${rows.map((t) =>
    `<a class="hp-lv" href="#/station/${enc(key)}">${lineBar(t.color)}<span>Towards ${esc(t.towards)}</span><b>${inMin(t.next[0])}</b></a>`).join("")}</div>` : "";
};
/* a map card for a stop or station: once it is open, what is coming (live buses at a stop, trains at a station) is added under its name */
function cardArrivals(box, s) {
  const k = s.key || "", metro = /^m\d+$/.test(k);
  if (!k || (!metro && isPlace(k))) return;
  (metro ? api(`/api/metro/board/${enc(k)}`).then((b) => nextTrainsHTML(b, k)) : api(`/api/stop/${enc(k)}`).then((r) => liveBusesHTML(r.routes)))
    .then((h) => { if (h && box.isConnected) box.querySelector("small")?.insertAdjacentHTML("afterend", h); }).catch(() => {});
}
function stopPopup(s, { pick } = {}) {
  const box = document.createElement("div"); box.className = "map-pop";
  if (/^m\d+$/.test(s.key || "")) {                   // a metro station: plan to or from its spot
    const pk = s.lat != null ? placeKey(s.lat, s.lon, s.name) : null;     // a station is planned as a place at the station
    const lines = (s.line_names || []).map((n, i) => lineChip({ name: n, color: s.line_colors[i] })).join("");
    box.innerHTML = `<b>${esc(s.name)}</b><small>${s.note ? esc(s.note) : lines ? `<span class="pop-lines">${lines}</span>` : "Metro station"}</small>
      ${s.lat != null ? takeMe([s.lat, s.lon], true, s.from, "btn primary") : ""}
      ${pick && pk ? `<div class="map-pop-btns"><button type="button" class="btn secondary" data-w="from">Start here</button><button type="button" class="btn primary" data-w="to">Go here</button></div>` : ""}
      <p class="map-pop-links">${pk && !pick ? `<a href="#/plan?from=${enc(pk)}">Plan from here</a><a href="#/plan?to=${enc(pk)}">Plan to here</a>` : ""}<a href="#/station/${enc(s.key)}">Station details</a></p>`;
    if (pick && pk) $$("button[data-w]", box).forEach((b) => (b.onclick = () => { const map = liveMaps.find((m) => m.getContainer().contains(box)); closeCard(map); pick(b.dataset.w, { key: pk, name: s.name }); }));
    setTimeout(() => cardArrivals(box, s));          // after the card is on the page
    return box;
  }
  box.innerHTML = `<b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : s.routes ? `<small>${plural(s.routes, "route")}</small>` : ""}
    ${s.lat != null ? takeMe([s.lat, s.lon], s.key ? false : "pin", s.from, "btn primary") : ""}
    ${pick ? `<div class="map-pop-btns"><button type="button" class="btn secondary" data-w="from">Start here</button><button type="button" class="btn primary" data-w="to">Go here</button></div>` : ""}
    ${s.key ? `<p class="map-pop-links">${pick ? "" : `<a href="#/plan?from=${enc(s.key)}">Plan from here</a><a href="#/plan?to=${enc(s.key)}">Plan to here</a>`}<a href="#/stop/${enc(s.key)}">Every bus here</a></p>` : ""}`;
  if (pick) $$("button[data-w]", box).forEach((b) => (b.onclick = () => { const map = liveMaps.find((m) => m.getContainer().contains(box)); closeCard(map); pick(b.dataset.w, s); }));
  setTimeout(() => cardArrivals(box, s));
  return box;
}

/* Metro stations on the maps, from zoom 12: the app's metro sign in the line's colour (an interchange
   carries its second line as an outer ring). Tapping one opens the same card as a bus stop. */
let stationsCache = null;
const allStations = () => (stationsCache ||= api("/api/metro/stations?limit=1000").catch(() => []));
async function stationsLayer(m, { pick, tap } = {}) {
  if (!m.getPane("stations")) { m.createPane("stations"); m.getPane("stations").style.zIndex = 595; }
  const list = await allStations();
  if (!alive(m) || !list.length) return;
  const group = L.layerGroup();
  list.forEach((s) => {
    const c = s.line_colors || [], ring = c[1] ? `;--lc2:${c[1]}` : "";
    const mk = L.marker([s.lat, s.lon], {
      icon: L.divIcon({ className: `mstn${c[1] ? " x" : ""}`, iconSize: null, html: `<span style="--lc:${c[0] || "var(--brand)"}${ring}">${IC.metro}</span>` }),
      pane: "stations", keyboard: false, riseOnHover: true, title: `${s.name} metro station` })
      .bindTooltip(esc(s.name), { direction: "auto", offset: [0, -12] });
    tap ? mk.on("click", () => tap({ ...s, station: true })) : cardOn(mk, () => stopPopup(s, { pick }));
    group.addLayer(mk);
  });
  const sync = () => alive(m) && (m.getZoom() >= 12 ? m.addLayer(group) : m.removeLayer(group));
  m.on("zoomend", sync); sync();
}

/* Every known stop, drawn only where you are looking (keeps thousands of stops fast).
   Big stops from zoom 13, all stops from zoom 15. */
async function stopsLayer(m, { pick, tap } = {}) {
  if (!m.getPane("stops")) { m.createPane("stops"); m.getPane("stops").style.zIndex = 590; }
  const list = await allStops();
  if (!alive(m)) return list;                    // the page changed while the stops were loading
  // one canvas for all the dots, not hundreds of page elements: panning and pinching stay smooth on phones
  const group = L.layerGroup().addTo(m), shown = new Map(), canvas = L.canvas({ pane: "stops", padding: 0.3, tolerance: 6 });
  const sync = () => {
    if (!alive(m)) return;
    const z = m.getZoom(), bounds = m.getBounds().pad(0.15);
    const want = z < 13 ? [] : list.filter((s, i) => (z >= 15 || i < 400) && bounds.contains([s.lat, s.lon])).slice(0, 900);
    const keep = new Set(want.map((s) => s.key)), ink = css("--brand"), bg = css("--surface");
    for (const [k, mk] of shown) if (!keep.has(k)) { group.removeLayer(mk); shown.delete(k); }
    want.forEach((s) => {
      if (shown.has(s.key)) return;
      const mk = L.circleMarker([s.lat, s.lon], { renderer: canvas, pane: "stops", radius: 4, weight: 2, color: ink, tone: "--brand",
        fillColor: bg, fillTone: "--surface", fillOpacity: 0.9 })
        .bindTooltip(esc(s.name), { direction: "auto", offset: [0, -6] });
      tap ? mk.on("click", () => tap(s)) : cardOn(mk, () => stopPopup(s, { pick }));
      group.addLayer(mk); shown.set(s.key, mk);
    });
  };
  m.on("moveend zoomend", sync); sync();
  return list;
}

/* Draw one ride (a leg, or a whole route): a casing (white by day, dark at night), crowd-coloured stretches you can hover
   and tap, fixed-size stop dots. Returns handles to recolour it and to highlight a stop. */
function drawRide(layer, shape, profile, names, { ends = true, keys = [], map = null, stopInfo = null, readout = null, lineColor = null, mark = null } = {}) {
  const segs = shape.segments || [], dash = null, lines = [], dots = [];   // solid lines even where the path is approximate
  segs.forEach((pts) => pts.length > 1 && L.polyline(pts, { color: css("--casing"), tone: "--casing", weight: 7, opacity: 0.9, lineCap: "round", interactive: false }).addTo(layer));
  segs.forEach((pts, k) => {
    if (pts.length < 2) { lines.push(null); return; }
    const pl = L.polyline(pts, { color: lineColor || (profile[k] != null ? fillHex(profile[k]) : css("--brand")), tone: lineColor ? null : profile[k] != null ? profile[k] : "--brand", weight: 4, opacity: 0.95, lineCap: "round", dashArray: dash, className: "ride-line" });
    const show = () => { if (readout) { readout.innerHTML = stretchText(names[k], names[k + 1], pl._v); readout.classList.add("on"); } };
    pl.on("mouseover", () => { pl.setStyle({ weight: 6, opacity: 1 }); show(); })
      .on("mouseout", () => { pl.setStyle({ weight: 4, opacity: 0.95 }); if (readout) { readout.textContent = READ_HINT; readout.classList.remove("on"); } })
      .on("click", show);                    // phones: tap a stretch to read it
    pl._v = profile[k];
    pl.addTo(layer); lines.push(pl);
  });
  const mids = L.featureGroup();
  (shape.stops || []).forEach((p, k) => {
    if (!p) { dots.push(null); return; }
    const end = k === 0 || k === shape.stops.length - 1;
    if (end && !ends) { dots.push(null); return; }
    const v = profile[k] != null ? profile[k] : profile[k - 1];      // the colour of the line at this stop
    const mk = L.marker(p, { icon: mark?.(k) || dotIcon(end ? "end" : "mid"), keyboard: false, riseOnHover: true, zIndexOffset: end ? 500 : 0 })
      .bindTooltip(esc(names[k]), { direction: "auto", offset: [0, -7] });
    mk._v = v;
    mk.on("add", () => (lineColor || v != null) && mk.getElement()?.style.setProperty("--dc", lineColor || fillOf(mk._v)));
    // every stop on the line opens a card: with its links when we know the stop, with directions always
    cardOn(mk, () => stopPopup({ ...(stopInfo?.(k) || { key: keys[k], name: names[k] }), lat: p[0], lon: p[1] }));
    mk.addTo(end ? layer : mids); dots.push(mk);
  });
  if (map) {   // stop dots along the line appear once zoomed in, so the overview stays a clean line
    const sync = () => (map.getZoom() >= 13 ? layer.addLayer(mids) : layer.removeLayer(mids));
    map.on("zoomend", sync); sync();
    (layer._syncs ||= []).push(() => map.off("zoomend", sync));
  } else layer.addLayer(mids);
  return {
    recolour(values) {
      lines.forEach((pl, k) => { if (pl && values[k] != null) { pl._v = values[k]; if (!lineColor) { pl.options.tone = values[k]; pl.setStyle({ color: fillHex(values[k]) }); } }
        else if (pl && !lineColor) { pl._v = null; pl.options.tone = "--muted"; pl.setStyle({ color: css("--muted") }); } });   // no trains then: grey, not the last colour
      if (!lineColor) dots.forEach((mk, k) => { const v = values[k] != null ? values[k] : values[k - 1]; if (mk && v != null) { mk._v = v; mk.getElement()?.style.setProperty("--dc", fillOf(v)); } });
    },
    highlight(k, on) {
      const mk = dots[k]; if (!mk || !map) return;
      if (on && !map.hasLayer(mk)) { map.addLayer(mk); mk._temp = true; }       // zoomed out: show just this one
      mk.getElement()?.classList.toggle("sdot-hl", on);
      if (on) { mk.openTooltip(); if (!map.getBounds().pad(-0.1).contains(mk.getLatLng())) map.panTo(mk.getLatLng()); }
      else { mk.closeTooltip(); if (mk._temp && !map.hasLayer(mids)) map.removeLayer(mk); mk._temp = false; }
    },
  };
}
function clearRides(layer) { (layer._syncs || []).forEach((off) => off()); layer._syncs = []; layer.clearLayers(); }
function fitTo(m, layer, pad = 28) {
  const b = layer.getBounds?.();
  // room on top for the name pills, on the right for the buttons
  if (b && b.isValid()) m.fitBounds(b, { paddingTopLeft: [pad, pad + 40], paddingBottomRight: [pad + 44, pad], maxZoom: 15 });
}
/* A small map button: "Show whole route", "Show whole trip". */
/* "Show whole route" / "Show whole trip": a round button above the zoom stack, its name in the tooltip. */
function fitControl(m, label, fn) {
  const C = L.Control.extend({ onAdd() {
    const b = L.DomUtil.create("button", "map-round glass"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label);
    b.innerHTML = `<span class="glass-warp" aria-hidden="true"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6"/></svg>`;
    L.DomEvent.disableClickPropagation(b); b.onclick = fn; return b;
  } });
  const c = new C({ position: "topright" }); c.addTo(m);
  const el = c.getContainer(); el.parentNode.prepend(el);          // above the zoom buttons
  return c;
}
/* Directions in Google Maps, on foot, to a stop or station: from the trip's start place when there is one,
   otherwise from wherever the phone is. */
const directionsUrl = ([la, lo], from, walk = null) => `https://www.google.com/maps/dir/?api=1&destination=${(+la).toFixed(6)},${(+lo).toFixed(6)}${walk == null ? "" : `&travelmode=${walk ? "walking" : "driving"}`}${from ? `&origin=${(+from[0]).toFixed(6)},${(+from[1]).toFixed(6)}` : ""}`;
// on foot up to 1 km from where you are (or, before that's known, from the trip's start), by car beyond;
// with no location at all (null) Google Maps picks the mode itself
const walkable = (p, from) => { const me = myCoords ? [myCoords.latitude, myCoords.longitude] : from; return me ? L.latLng(me).distanceTo(p) <= 1000 : null; };
const goUrl = (p, from) => directionsUrl(p, from, walkable(p, from));
const takeMe = (p, metro, from, cls = "btn secondary") => p ? `<a class="${cls} take-me" href="${goUrl(p, from)}" data-to="${p[0]},${p[1]}"${from ? ` data-from="${from[0]},${from[1]}"` : ""} target="_blank" rel="noopener">${walkable(p, from) ? IC.walk : IC.map}<span>${metro === "pin" ? "Take me there" : metro ? "Take me to the station" : "Take me to the stop"}</span></a>` : "";
const mapKey = (extra = "") => `<div class="map-key t-caption">${LEVELS.map((l) => `<span><i style="background:${css(FILL[l])}"></i>${l}</span>`).join("")}${extra}</div>`;

/* ================================================================= pages */

/* What the citywide crowd level means for getting a seat, in plain words. */
function comfortLine(lvl, metro = false) {
  const day = { weekday: "a weekday", saturday: "Saturday", sunday: "a Sunday or holiday" }[state.day];
  const when = state.live ? "right now" : `on ${day} at ${clock(state.minute)}`;
  if (metro) return {
    Comfortable: `Metro trains are quiet ${when}, so you have a good chance of getting a seat.`,
    Moderate: `Metro trains are fairly busy ${when}. You may find a seat, but expect to stand on busy stretches.`,
    Busy: `Metro trains are busy ${when}, so you'll probably stand for part of the way.`,
    Packed: `Metro trains are packed ${when}. Expect to stand, or check a calmer time to travel.`,
  }[lvl] || "";
  return {
    Comfortable: `Buses are quiet ${when}, so you have a good chance of getting a seat.`,
    Moderate: `Buses are fairly busy ${when}. You'll often get a seat, but not on every route.`,
    Busy: `Buses are busy ${when}, so you may have to stand for part of the way.`,
    Packed: `Buses are packed ${when}. Expect to stand, or check a calmer time to travel.`,
  }[lvl] || "";
}

/* Home is a map with a sheet over it. The map is everything behind "Where are you going?": move it under the
   blue dot and the nearest stops and stations float up. The sheet drags between three heights on phones
   (just the search, half, full) and is a side panel on wide screens. */
const FAV_KEY = "ss-fav";
const tripId = (r) => `${r.from.key}|${r.to.key}`;
let tripsAll = false;                            // Home shows 3 trips until "Show all recent searches" is pressed
function tripsHTML() {
  const fav = store.get(FAV_KEY, []), saved = new Set(fav.map(tripId));
  const all = [...fav, ...store.get("ss-recent", []).filter((r) => !saved.has(tripId(r)))], list = tripsAll ? all : all.slice(0, 3);
  const more = all.length > 3 ? `<button type="button" class="row hs-more" data-more aria-expanded="${tripsAll}">${tripsAll ? "Show fewer" : `Show all recent searches (${all.length})`}${chev}</button>` : "";
  return list.map((r) => {
    const on = saved.has(tripId(r));
    return `<div class="row hs-trip"><a href="#/plan?from=${enc(r.from.key)}&to=${enc(r.to.key)}"><span class="pin">${on ? IC.heart : IC.history}</span><span class="row-main"><b>${esc(r.to.name)}</b><small>from ${esc(r.from.name)}</small></span></a>
      <button type="button" class="hs-fav${on ? " on" : ""}" data-fav="${esc(tripId(r))}" aria-pressed="${on}" aria-label="${on ? "Remove from saved trips" : "Save this trip"}">${IC.heart}</button></div>`;
  }).join("") + more;
}
let homeUI = null;                               // the sheet on screen, for the tour
async function pageHome() {
  const n = nowIST();
  const greet = n.minute < 720 ? "Good morning" : n.minute < 1020 ? "Good afternoon" : "Good evening";
  const tiles = [["#/plan", "route", "Plan a trip", "Bus or metro, with how full each ride is"], ["#/load", "map", "Crowding map", "Every route, stretch by stretch"],
    ["#/routes?mode=metro", "metro", "Metro lines", "How full each line is now"], ["#/routes", "bus", "Find a route", "Any bus route and its live buses"],
    ["#/best", "clock", "Best time to travel", "The calmest time for your trip"], ["#/stops", "stop", "Stops and stations", "Every bus at a stop, every train at a station"]];
  document.documentElement.classList.add("home-map");
  // the search: one glass bar with the mic in it, floating over the map on phones (outside the sheet, which moves)
  view.innerHTML = `<div class="home"><div class="home-map-el" id="home-map" role="region" aria-label="Map around you"></div>
    <div class="hs-search glass"><span class="glass-warp" aria-hidden="true"></span>
      <a class="hs-pill" id="home-go" href="#/plan?focus=to" draggable="false">${IC.search}<span>Where are you going?</span></a>
      <button type="button" class="hs-speak" id="home-speak" aria-label="Speak" title="Speak" hidden>${IC.mic}</button>
    </div>
    <section class="hs" id="home-sheet" aria-label="Plan a trip and explore">
      <div class="hs-head"><button type="button" class="hs-grab" aria-label="Resize the panel"><i></i></button></div>
      <div class="hs-body">
        <p class="hello" id="hello">${greet}.</p>
        <p class="wx t-small muted" id="wx" hidden></p>
        ${modeSlide()}
        <div class="card rows hs-trips" id="home-trips">${tripsHTML()}</div>
        <div class="hs-tiles">${tiles.map(([h, k, t, sub]) => `<a class="hs-tile" href="${h}"><span class="hs-pic">${veh(k, k in FEAT_PIC ? "feat" : "")}</span><span class="hs-tx"><b>${t}</b><small>${sub}</small></span>${chev}</a>`).join("")}</div>
        <div class="hs-sec hs-live"><div class="section-title"><h3 class="t-heading" id="live-title">Bus crowd right now</h3><a class="link t-small-strong" id="live-all" href="#/crowd">See all</a></div>
          <div class="card live-card" id="live-card">${loading}</div></div>
        <div class="hs-sec hs-feed"><div class="section-title"><h3 class="t-heading">Metro feeder buses</h3><a class="link t-small-strong" href="/feeder-service">See the plan</a></div>
          <a class="card feed-card" href="/feeder-service#/near"><div class="hp-head">${veh("bus", "hp-veh")}<b class="t-strong">Get to the metro faster</b></div>
          <p class="t-small muted">Too far to walk to a station? Planned feeder buses would take you there, with a bus every few minutes.</p>
          <span class="link t-small-strong">See feeder buses near you</span></a></div>
        <div class="two-col" id="home-lists"></div>
        <p class="t-small muted hs-foot"><a class="link" href="#/" data-tour>Take the tour</a><a class="link" href="#/about">How we know</a></p>
      </div>
    </section></div>`;
  wireModeSlide($("#home-sheet"));
  $("#home-trips").onclick = (e) => {
    if (e.target.closest("[data-more]")) { tripsAll = !tripsAll; $("#home-trips").innerHTML = tripsHTML(); $("[data-more]")?.focus(); return; }
    const b = e.target.closest("[data-fav]"); if (!b) return;
    const all = [...store.get(FAV_KEY, []), ...store.get("ss-recent", [])], r = all.find((x) => tripId(x) === b.dataset.fav);
    const fav = store.get(FAV_KEY, []).filter((x) => tripId(x) !== b.dataset.fav);
    if (r && b.getAttribute("aria-pressed") !== "true") fav.unshift({ from: r.from, to: r.to });
    store.set(FAV_KEY, fav.slice(0, 10));
    $("#home-trips").innerHTML = tripsHTML();
    $(`[data-fav="${CSS.escape(b.dataset.fav)}"]`)?.focus();
  };
  // liquid glass (after liquid-glass-react): the lit edge turns toward the pointer and the glass leans after it a little
  const row = $(".hs-search");
  if (matchMedia("(hover: hover) and (pointer: fine)").matches && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    row.addEventListener("pointermove", (e) => [row].forEach((g) => {
      const r = g.getBoundingClientRect(), dx = (e.clientX - r.left - r.width / 2) / r.width, dy = (e.clientY - r.top - r.height / 2) / r.height;
      g.style.setProperty("--ga", `${135 + dx * 70}deg`); g.style.setProperty("--lx", `${(dx * 3).toFixed(1)}px`); g.style.setProperty("--ly", `${(dy * 2).toFixed(1)}px`);
    }));
    row.addEventListener("pointerleave", () => [row].forEach((g) => ["--ga", "--lx", "--ly"].forEach((k) => g.style.removeProperty(k))));
  }
  homeMap();
  homeWeather();
  homePulse(greet);
}
function homeMap() {
  const sheet = $("#home-sheet"), head = $(".hs-head", sheet), body = $(".hs-body", sheet), mapEl = $("#home-map"), bar = $(".home > .hs-search");
  const PEEK_DOT = 72, PEEK_STRIP = 100;          // the label is 36 px over the dot and ~34 px tall: its top lands just under the search
  const barBottom = () => (wide() ? 0 : Math.round(bar.getBoundingClientRect().bottom - mapEl.getBoundingClientRect().top) + 10);   // the map starts under the search
  const insets = () => {
    const tb = $(".tabbar"), r = document.documentElement.style;
    r.setProperty("--hm-top", `${Math.round($(".topbar").getBoundingClientRect().bottom)}px`);
    r.setProperty("--hm-bot", `${tb && getComputedStyle(tb).display !== "none" ? tb.offsetHeight : 0}px`);
  };
  insets();
  const wide = () => innerWidth >= 900;
  const m = makeMap(mapEl, { center: DELHI, zoom: 11 });
  // The map's box changes after the first paint (late content on wide screens, the phone's address bar): the map stays where it is
  // and only the dot slides to the new middle. Panning the map to follow it is the jump you saw on the first touch.
  new ResizeObserver(() => { if (!alive(m)) return; insets(); m.invalidateSize({ pan: false }); placeAim(false, true); }).observe(mapEl);
  // the dot sits in the middle of the map you can see: above the sheet on phones, right of the panel when wide
  mapEl.insertAdjacentHTML("beforeend", `<div class="home-aim">${aimDot()}<span class="ad-tip" id="home-tip" aria-live="polite"></span></div>`);
  const aimEl = $(".home-aim", mapEl), dot = $(".ad", aimEl), tip = $("#home-tip"), go = $("#home-go");
  let ax = 0, ay = 0, y = 0, at = 1, snaps = [0, 0, 0, 0], sheetPan = false, look = 0;
  let pickCard = null, walk = null, floats = null;                // the card of a tapped bus or metro, and the walk line to it
  let busClose = null;                                            // a live bus's card: what to undo when it goes
  const unpick = () => { if (pickCard) $("#home-tip")?.classList.remove("hide"); pickCard?.remove(); pickCard = null; walk?.remove(); walk = null; const f = busClose; busClose = null; f?.(); };
  const aimAt = () => m.containerPointToLatLng([ax, ay]);
  function placeAim(anim, keep) {            // keep: move the dot only, the map stays still
    const W = mapEl.clientWidth, H = mapEl.clientHeight;
    const nx = W / 2;
    const ny = wide() ? H / 2 : Math.max(barBottom() + PEEK_DOT, (barBottom() + (y || snaps[1])) / 2);   // never so high its name label meets the search
    const dx = nx - ax, dy = ny - ay, first = !ax;
    ax = nx; ay = ny;
    aimEl.classList.toggle("settle", !!anim);
    aimEl.style.transform = `translate3d(${ax}px, ${ay}px, 0)`;
    if (!m || first || keep || (!dx && !dy)) return;
    sheetPan = true;                               // the map moves with the dot, so the same spot stays under it
    m.panBy([-dx, -dy], anim ? { animate: true, duration: 0.36, easeLinearity: 0.4 } : { animate: false });
    if (!anim) sheetPan = false;
  }
  // the sheet: under the search, half, a peek, or gone (the whole map; Home brings it back), dragged by its top, flicked on
  // fully up, the sheet stops short of the search: a strip of map with the place's name just under the search and the dot below it
  const measure = () => { const H = sheet.offsetHeight; snaps = [barBottom() + PEEK_STRIP, Math.round(H * 0.46), Math.max(0, H - head.offsetHeight - 64), H + 8]; };
  const set = (v, anim) => { y = v; sheet.classList.toggle("settle", !!anim); sheet.style.transform = `translate3d(0, ${v}px, 0)`; };
  function snap(i, anim = true, keep = false) {
    if (i < 2) unpick();                            // the sheet opened over the card: the card goes
    measure(); at = i;
    set(wide() ? 0 : snaps[i], anim && !still());
    sheet.classList.toggle("gone", !wide() && i === 3);              // hidden: out of the way of taps and screen readers
    mapEl.classList.toggle("peek", !wide() && i === 0);              // fully up: just the name and the dot, no map buttons
    body.style.paddingBottom = `calc(${wide() ? 0 : snaps[i]}px + var(--xl))`;
    mapEl.style.setProperty("--hm-cover", `${wide() ? 0 : Math.max(0, mapEl.clientHeight - snaps[i] + 6)}px`);
    placeAim(anim && !still(), keep);
    floats?.later();                                // more or less map showing: lay the vehicles out again
  }
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let drag = null;
  head.addEventListener("pointerdown", (e) => {
    if (wide() || e.button > 0) return;
    measure();
    drag = { id: e.pointerId, y0: e.clientY, s0: y, moved: false, t: e.timeStamp, last: e.clientY, v: 0 };
  });
  head.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.moved) { if (Math.abs(dy) < 6) return; drag.moved = true; head.setPointerCapture(e.pointerId); }
    const dt = e.timeStamp - drag.t;
    if (dt > 0) drag.v = 0.7 * ((e.clientY - drag.last) / dt) + 0.3 * drag.v;
    drag.t = e.timeStamp; drag.last = e.clientY;
    let v = drag.s0 + dy;
    if (v < snaps[0]) v = snaps[0] - Math.sqrt(snaps[0] - v) * 2;          // a little give past either end
    else if (v > snaps[3]) v = snaps[3];
    set(v, false);
  });
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.moved) return;                                                    // a tap: let the click through
    head.dataset.dragged = "1"; setTimeout(() => delete head.dataset.dragged, 0);
    const nearest = snaps.reduce((b, s, k) => (Math.abs(s - y) < Math.abs(snaps[b] - y) ? k : b), 0);
    let i = nearest;
    if (d.v > 0.4) i = snaps.findIndex((s) => s > y + 4);                    // a flick goes on to the next height
    else if (d.v < -0.4) i = snaps.reduce((b, s, k) => (s < y - 4 ? k : b), -1);
    snap(i < 0 ? nearest : i);
  };
  head.addEventListener("pointerup", release); head.addEventListener("pointercancel", release);
  head.addEventListener("click", (e) => { if (head.dataset.dragged) { e.preventDefault(); e.stopPropagation(); } }, true);
  $(".hs-grab", sheet).onclick = () => snap(at === 1 ? 0 : at === 0 ? 2 : 1);
  sheet.classList.remove("gone");
  snap(1, false);
  homeUI = {                                     // the tour: open the sheet and scroll it (never the page) to a part of it
    reveal(el) {
      if (wide()) return false;                                    // wide screens: the page scrolls as usual
      if (!el.closest(".hs-head") && at !== 0) snap(0);
      const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 12;
      if (!el.closest(".hs-head")) body.scrollTo({ top: Math.max(0, top), behavior: still() ? "auto" : "smooth" });
      return true;
    },
    rest() { body.scrollTo({ top: 0 }); snap(1); },
  };
  if (!m) return;
  const onResize = () => { if (!alive(m)) return removeEventListener("resize", onResize); insets(); snap(at, false, true); };
  addEventListener("resize", onResize);

  // what's under the dot: a stop close by, or the address there; the search starts from it
  let here = null;
  const goHref = () => `#/plan?${here ? `from=${enc(here.key)}&` : ""}focus=to${planMode === "metro" ? "&mode=metro" : ""}`;
  const say = (t) => { tip.textContent = t; tip.classList.remove("hide"); };
  async function read() {
    const mine = ++look;
    if (!alive(m)) return;
    showFar($(".ad-far", mapEl), aimAt());
    if (m.getZoom() < 14) { here = null; go.href = goHref(); return say("Zoom in to choose a place"); }
    const c = aimAt(), [stops, stations] = await Promise.all([allStops().catch(() => []), allStations()]);
    if (mine !== look || !alive(m)) return;
    const st = stations.find((x) => c.distanceTo([x.lat, x.lon]) < 70);   // a station first, keyed as a place there (as stationItem does)
    if (st) { here = { key: placeKey(st.lat, st.lon, st.name), name: st.name }; go.href = goHref(); return say(st.name); }
    let best = null, bd = 45;
    for (const s of stops) { if (Math.abs(s.lat - c.lat) > 0.001 || Math.abs(s.lon - c.lng) > 0.001) continue; const d = c.distanceTo([s.lat, s.lon]); if (d < bd) { bd = d; best = s; } }
    if (best) { here = { key: best.key, name: best.name }; go.href = goHref(); return say(best.name); }
    say("Finding the address…");
    const name = await whereIs(c.lat, c.lng);
    if (mine !== look || !alive(m)) return;
    // outside Delhi the address still shows, but the search starts blank: there's nothing to plan from there
    const away = !inDelhi({ latitude: c.lat, longitude: c.lng });
    here = away ? null : { key: placeKey(c.lat, c.lng, name || "Point on the map"), name: name || "Point on the map" };
    go.href = goHref(); say(name || "Point on the map");
  }
  go.onclick = () => { go.href = goHref(); };
  // a bus or metro tapped: a card with what runs there, how far it is, and a walking line to it (your start stays put)
  const placeCard = (card) => {
    if (wide()) return mapEl.appendChild(card);
    // phones: lower the sheet and lay the card over it, just above the tab bar, so the map stays clear
    if (at < 2) snap(2);
    const bar = $(".tabbar"); card.style.bottom = `${(bar ? innerHeight - bar.getBoundingClientRect().top : 0) + 10}px`;
    card.classList.add("on-sheet"); mapEl.parentElement.appendChild(card);
  };
  const showStop = async (s) => {
    unpick();
    const metro = !!s.station, here = aimAt(), d = m.distance(here, [s.lat, s.lon]);
    const card = pickCard = document.createElement("div");
    card.className = "home-pick"; card.setAttribute("role", "region"); card.setAttribute("aria-label", s.name);
    card.innerHTML = `<button type="button" class="map-dock-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="hp-head">${veh(metro ? "metro" : "bus", "hp-veh")}<span><b>${esc(s.name)}</b><small class="hp-sub">${metro ? "Metro station" : "Bus stop"} · ${metres(d)}</small></span></div>
      <div class="hp-routes">${metro ? (s.line_names || []).map((n, i) => lineChip({ name: n, color: s.line_colors[i] })).join("") : `<span class="t-small muted">Loading</span>`}</div>
      <div class="hp-btns">${takeMe([s.lat, s.lon], metro, [here.lat, here.lng], "btn primary")}<a class="btn secondary" href="${metro ? `#/station/${enc(s.key)}` : `#/stop/${enc(s.key)}`}">${metro ? "Station details" : "Every bus here"}</a></div>`;
    L.DomEvent.disableClickPropagation(card); L.DomEvent.disableScrollPropagation(card);
    $(".map-dock-x", card).onclick = unpick;
    // the walk by street and footpath (Google, else OpenStreetMap), drawn from the dot; no line at all if there's no route
    api(`/api/walk?a=${here.lat.toFixed(5)},${here.lng.toFixed(5)}&b=${s.lat},${s.lon}`).then((w) => {
      if (pickCard !== card || !alive(m)) return;
      $("#home-tip")?.classList.add("hide");          // the place name would sit on the route
      walk = L.layerGroup([L.polyline(w.line, { color: "#FFFFFF", weight: 9, opacity: 0.95, lineCap: "round", lineJoin: "round", interactive: false }),
        L.polyline(w.line, { color: "#1C4F9C", weight: 5, dashArray: "1 8", lineCap: "round", lineJoin: "round", interactive: false })]).addTo(m);
      $(".hp-sub", card).textContent = `${metro ? "Metro station" : "Bus stop"} · ${metres(w.metres)} · ${w.minutes} min walk`;
      if (w.source === "osm") card.insertAdjacentHTML("beforeend", `<p class="hp-credit">Walking route © OpenStreetMap contributors</p>`);   // Google's sits on the map already
    }).catch(() => {});
    placeCard(card);
    if (metro) {                                     // the next trains, from the timetable
      const b = await api(`/api/metro/board/${enc(s.key)}`).catch(() => null);
      if (pickCard !== card || !b) return;
      $(".hp-btns", card)?.insertAdjacentHTML("beforebegin", nextTrainsHTML(b, s.key));
      return;
    }
    const r = await api(`/api/stop/${enc(s.key)}`).catch(() => null);
    if (pickCard !== card) return;
    $(".hp-routes", card).insertAdjacentHTML("beforebegin", liveBusesHTML(r?.routes));
    const seen = new Set((r?.routes || []).filter((x) => x.live).sort((x, y) => x.live.eta - y.live.eta).slice(0, 3).map((x) => x.number)), rts = (r?.routes || []).filter((x) => !seen.has(x.number) && seen.add(x.number));
    $(".hp-routes", card).innerHTML = rts.length ? rts.slice(0, 8).map((x) => plate(x, "sm")).join("") + (rts.length > 8 ? `<a class="t-small-strong link" href="#/stop/${enc(s.key)}">+${rts.length - 8} more</a>` : "")
      : `<span class="t-small muted">No routes found</span>`;
  };
  // floats stay in the map you can see (above the sheet), clear of the place name over the dot
  const seen = () => ({ x0: 0, y0: barBottom(), x1: mapEl.clientWidth, y1: (wide() ? mapEl.clientHeight : y) - 26 });   // clear of the map's credits line
  const tipBox = () => { const w = Math.max(100, tip.offsetWidth) / 2 + 6; return [ax - w, ay - 36 - Math.max(34, tip.offsetHeight) - 4, ax + w, ay - 34]; };
  floats = nearbyFloats(m, { aimAt, quiet: () => sheetPan, onPick: showStop, view: seen, avoid: () => [tipBox()],   // the name comes back over the dot as they rise
    placedMust: (boxes) => tip.classList.toggle("covered", hits(tipBox(), boxes)) });
  m._busHost = {                                                   // a tapped live bus: its card floats like a stop's
    show(card, mk) {
      unpick();
      card.classList.add("home-pick");
      card.insertAdjacentHTML("afterbegin", `<button type="button" class="map-dock-x" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`);
      L.DomEvent.disableClickPropagation(card); L.DomEvent.disableScrollPropagation(card);
      $(".map-dock-x", card).onclick = unpick;
      mk.getElement()?.classList.add("is-sel");
      pickCard = card; busClose = () => mk.getElement()?.classList.remove("is-sel");
      placeCard(card);
    },
    onClose(fn) { const sel = busClose; busClose = () => { sel?.(); fn(); }; },
  };
  mapConfig().then((c) => c.live && liveBusLayer(m, aimAt)).catch(() => {});   // the nearest stop or station wins over the place name
  let dropT;
  // a bus's route on show: its card stays while you look around the route
  m.on("movestart", () => { if (sheetPan) return; if (!m._liveFocus) unpick(); look++; $(".ad-far", mapEl).hidden = true; clearTimeout(dropT); liftDot(dot, true); tip.classList.add("hide"); tip.classList.remove("covered"); });
  m.on("moveend", () => {
    if (sheetPan) { sheetPan = false; return; }
    dropT = setTimeout(() => dot.classList.contains("up") && liftDot(dot, false), 60);
    clearTimeout(read.t); read.t = setTimeout(read, 500);
  });
  m.on("click", (e) => { const p = e.containerPoint; m.panBy([p.x - ax, p.y - ay], { duration: 0.35 }); });
  stationsLayer(m, { tap: showStop }).catch(() => {});      // a station tapped opens the same card

  // found you: zoom out just enough that your nearest stops and stations fit in the map you can see
  const flyHere = async (c) => {
    if (!inDelhi(c)) {                                            // outside Delhi: your position isn't shown; the map looks over New Delhi, zoomed out
      const p = m.project(L.latLng(DELHI), 11).add([mapEl.clientWidth / 2 - ax, mapEl.clientHeight / 2 - ay]);
      return still() ? m.setView(m.unproject(p, 11), 11) : m.flyTo(m.unproject(p, 11), 11, { duration: 1.1 });
    }
    const me = L.latLng(c.latitude, c.longitude), v = seen();
    const [stops, stations] = await Promise.all([allStops().catch(() => []), allStations()]);
    if (!alive(m)) return;
    const near = [...closest(stations, me, 1200, 1), ...closest(stops, me, 500, 3)].map(([s]) => [s.lat, s.lon]);
    let z = 17;                                                   // the vehicles must fit; their labels find their own room
    for (; z > 15 && near.length; z--) {
      const o = m.project(me, z);
      if (near.every((q) => { const d = m.project(q, z).subtract(o); return Math.abs(d.x) < v.x1 / 2 - 30 && d.y > v.y0 + 44 - ay && d.y < v.y1 - 8 - ay; })) break;
    }
    if (!near.length) z = 15;                                     // nothing close by: a wider look around
    const p = m.project(me, z).add([mapEl.clientWidth / 2 - ax, mapEl.clientHeight / 2 - ay]);
    still() ? m.setView(m.unproject(p, z), z) : m.flyTo(m.unproject(p, z), z, { duration: 1.1 });
  };
  locateButton(m, (c) => flyHere(c), (e) => say(e.message));
  const locate = () => {
    if (!alive(m)) return;
    say("Trying to find where you are…");
    whereAmI().then((c) => alive(m) && flyHere(c), () => alive(m) && say("Move the map to choose where you are"));
  };
  // a first visit opens the tour: ask for the location once it's over, not on top of it
  if (store.get("ss-tour-done", false)) locate();
  else { say("Move the map to choose where you are"); addEventListener("ss-tour-end", locate, { once: true }); }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, speak = $("#home-speak");
  if (SR) {
    speak.hidden = false;
    speak.onclick = () => {
      const r = new SR();
      r.lang = document.documentElement.lang === "hi" ? "hi-IN" : "en-IN"; r.interimResults = false; r.maxAlternatives = 1;
      r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript?.trim(); if (t) location.hash = `${goHref()}&q=${enc(t)}`; };
      r.onend = r.onerror = () => { speak.classList.remove("on"); speak.setAttribute("aria-pressed", "false"); };
      speak.classList.add("on"); speak.setAttribute("aria-pressed", "true");
      try { r.start(); } catch { speak.classList.remove("on"); }
    };
  }
}
/* The crowd card and the two lists under it follow the Bus | Metro choice: the bus network's index and
   routes, or the metro's (how full a typical rider's train is) and its lines. */
const pulseCache = new Map();
async function homePulse(greet) {
  if (greet) pulseCache.clear();                     // a fresh page asks again; switching back and forth reuses it
  const m = planMode, card = $("#live-card"), lists = $("#home-lists");
  if (!card) return;
  const url = m === "metro" ? `/api/metro/pulse?${q()}` : `/api/pulse?${q()}`;
  const word = m === "metro" ? "metro" : "bus";
  try {
    if (!pulseCache.has(url)) { card.classList.add("swapping"); pulseCache.set(url, api(url)); }
    const p = await pulseCache.get(url).catch((e) => { pulseCache.delete(url); throw e; });
    if (m !== planMode || !card.isConnected) return;      // switched again while it loaded
    card.classList.remove("swapping");
    const slot = Math.floor(state.minute / 30) - 10;
    const n = nowIST(), hi = n.minute < 720 ? "Good morning" : n.minute < 1020 ? "Good afternoon" : "Good evening";
    $("#hello").textContent = `${greet || hi}. ${comfortLine(p.level, m === "metro")}`;
    card.dataset.mode = m;
    card.innerHTML = `
      <div class="chart-head"><span class="t-small-strong muted">Delhi ${word} crowd index · <span class="ci-when"></span></span></div>
      <div class="figure ci-num"></div>
      <p class="t-small muted ci-line"></p>
      <svg class="chart" id="home-chart" viewBox="0 0 340 84" preserveAspectRatio="none" role="img" aria-label="${m === "metro" ? "Metro" : "Bus"} crowd index through the day"></svg>
      <div class="live-foot"><span class="t-caption muted">Tap or drag the line to see any time</span><button type="button" class="link t-small-strong ci-back" hidden>Back to ${state.live ? "now" : clock(state.minute)}</button>${liveLink() || `<a class="link t-small-strong" href="${m === "metro" ? "#/routes?mode=metro" : "#/crowd"}">${m === "metro" ? "See every line" : "See crowding now"}</a>`}</div>`;
    const curve = p.curve.slice(10, 47);
    const ch = iChart($("#home-chart"), [{ values: curve, color: "var(--brand)", fill: 0.07, marker: true }], { max: 100, index: slot,
      describe: (i) => `<b>${clock((i + 10) * 30)}</b> · ${curve[i]} · ${level(curve[i])}`, onMove: crowdIndexCard(card, p),
      hint: `Delhi ${word} crowd index through the day. Use the arrow keys to read any time.` });
    $(".ci-back", card).onclick = () => ch.reset();
    const when = state.live ? "right now" : `at ${clock(state.minute)}`;
    const lt = $("#live-title"); if (lt) lt.textContent = `${m === "metro" ? "Metro" : "Bus"} crowd ${when}`;
    const la = $("#live-all"); if (la) la.href = m === "metro" ? "#/routes?mode=metro" : "#/crowd";
    lists.innerHTML = m === "metro" ? `
      <div><div class="section-title"><h3 class="t-heading">Busiest lines ${when}</h3><a class="link t-small-strong" href="#/routes?mode=metro">See all</a></div>
        <div class="card rows">${p.busiest.map(metroRow).join("")}</div></div>
      <div><div class="section-title"><h3 class="t-heading">Calmest lines ${when}</h3><a class="link t-small-strong" href="#/routes?mode=metro">See all</a></div>
        <div class="card rows">${p.calmest.map(metroRow).join("")}</div></div>` : `
      <div><div class="section-title"><h3 class="t-heading">${state.live ? "Busiest buses right now" : `Busiest buses at ${clock(state.minute)}`}</h3><a class="link t-small-strong" href="#/crowd">See all</a></div>
        <div class="card rows">${p.busiest.slice(0, 4).map((r) => routeRow(r)).join("")}</div></div>
      <div><div class="section-title"><h3 class="t-heading">Better chance of a seat</h3><a class="link t-small-strong" href="#/crowd">See all</a></div>
        <div class="card rows">${p.calmest.slice(0, 4).map((r) => routeRow(r)).join("")}</div></div>`;
  } catch (e) { card.classList.remove("swapping"); card.innerHTML = errorBox(e.message); }
}

/* ---------- plan ---------- */
/* Trips are by bus unless you switch to the metro: the bus list is what Seat Signal is for,
   the metro is one tap away with its own cards (and buses to and from the station where needed). */
let planMode = "bus";
let feederYes = false;                         // preview: the rider said yes to the planned feeder
/* Bus | Metro is chosen once, with a slide at the top of the trip form. It decides what the search
   suggests (bus stops or metro stations, with places either way), what the button says, and which trips
   are shown. The slide above the results is the same choice, with each side's time and fare on it. */
const GO_LABEL = { bus: "Show buses", metro: "Show metro" };
const PH = { bus: ["Bus stop, place or your location", "Bus stop or place"], metro: ["Metro station, place or your location", "Metro station or place"] };
const modeSlide = () => `<div class="plan-switch mode-slide" role="radiogroup" aria-label="Travelling by" data-on="${planMode}"><span class="ps-thumb" aria-hidden="true"></span>${["bus", "metro"].map((m) =>
  `<button type="button" role="radio" class="${planMode === m ? "on" : ""}" aria-checked="${planMode === m}" data-tmode="${m}"><span class="ps-top">${veh(m, "ps-veh")}<b>${m === "bus" ? "Bus" : "Metro"}</b></span></button>`).join("")}</div>`;
const goBtn = () => `<button class="btn primary go-one" type="submit" data-go>${IC[planMode]}<span>${GO_LABEL[planMode]}</span></button>`;
function showMode(m) {                         // the choice, shown everywhere on the page at once
  $$(".suggest.show").forEach((b) => b.classList.remove("show"));
  const ai = document.activeElement; if (ai?.dataset?.od) setTimeout(() => ai.refocus?.(), 0);    // typing in a box: suggest again for the new mode
  $$(".plan-switch").forEach((sw) => {
    sw.dataset.on = m;
    $$("[data-pmode], [data-tmode]", sw).forEach((x) => {
      const on = (x.dataset.pmode || x.dataset.tmode) === m;
      x.classList.toggle("on", on); x.setAttribute(x.dataset.tmode ? "aria-checked" : "aria-selected", on);
    });
  });
  $$("[data-go]").forEach((b) => { if (!b.disabled) b.innerHTML = `${IC[m]}<span>${GO_LABEL[m]}</span>`; });
  $$("input[data-od]").forEach((i) => (i.placeholder = PH[m][i.dataset.od === "from" ? 0 : 1]));
}
let planFT = null;                             // from and to of the results on screen
function chooseMode(m) {
  if (m === planMode) return;
  planMode = m;
  const onPlan = location.hash.startsWith("#/plan");
  if (onPlan) setPlanMode(m);
  showMode(m);
  if ($("#live-card")) homePulse();                    // home: the crowd card follows the choice
  if (onPlan && lastPlan?.by_mode && planFT) {   // results are here: slide, then swap the cards in
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => { renderPlan(lastPlan, ...planFT); wireStarts(lastPlan); }, still ? 0 : 200);
  }
}
const wireModeSlide = (root = document) => $$("[data-tmode]", root).forEach((b) => (b.onclick = () => chooseMode(b.dataset.tmode)));
let planDraft = null;                          // the fields (and Bus | Metro) of the Plan page as left, for when you come back to it
function savePlanDraft() {
  const fi = $("#p-from"), ti = $("#p-to");
  if (fi && ti) planDraft = !(fi.value || ti.value) ? null : { f: { v: fi.value, k: fi.dataset.key }, t: { v: ti.value, k: ti.dataset.key }, mode: planMode };
}
async function pagePlan(params) {
  const bare = !params.get("from") && !params.get("to") && !params.get("q") && !restoreFields && planDraft;
  planMode = params.get("mode") === "metro" || (bare && !params.get("mode") && planDraft.mode === "metro") ? "metro" : "bus";
  lastPlan = null; planFT = null; feederYes = false;   // results from an earlier trip don't belong to this page
  const pv = previewNow(), waiting = pv && params.get("try");
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1 class="t-title">Plan a trip</h1><p class="t-small muted">Compare buses and the metro by travel time and how crowded they'll be.</p></div></div>
    <div class="split">
      <div class="side">
        <form class="card form-card" id="plan-form" novalidate>
          ${modeSlide()}
          ${odForm({ prefix: "p" })}
          <p class="t-small-strong label">Leaving</p>
          <div class="segmented" id="seg-when"><button type="button" data-v="now">Now</button><button type="button" data-v="later">Later</button></div>
          <div class="when-pick" id="when-pick" hidden>
            <div class="segmented" id="seg-pday"><button type="button" data-v="weekday">Weekday</button><button type="button" data-v="saturday">Saturday</button><button type="button" data-v="sunday">Sunday or holiday</button></div>
            <label class="field"><span class="t-small-strong">Time</span><span class="input">${IC.clock}<input type="time" id="p-time" min="05:00" max="23:30" step="300" /></span></label>
          </div>
          <p class="t-small-strong label">Sort by</p>
          <div class="segmented" id="seg-prefer"><button type="button" data-v="balanced">Balanced</button><button type="button" data-v="fastest">Soonest</button><button type="button" data-v="comfort">Calmest</button><button type="button" data-v="cheapest">Cheapest</button></div>
          ${goBtn()}
        </form>
        <div id="plan-map-home"><div class="card map-card" id="plan-map-card">
          <div class="map-head"><span class="t-small-strong" id="plan-map-title">Tap a stop, a station or any spot</span><button type="button" class="link t-small-strong" id="near-me">Near me</button></div>
          <div class="map" id="plan-map" role="region" aria-label="Map for choosing stops and seeing your trip"></div>
          <p class="map-read t-small" id="plan-map-read" aria-live="polite">${READ_HINT}</p>
          <div id="plan-map-key"><p class="t-caption muted map-hint">Zoom in to see the stops, then tap one to start or end your trip there.</p></div>
        </div></div>
        <div id="plan-recent">${recentHTML()}</div>
      </div>
      <div id="results">${params.get("from") && params.get("to") ? (waiting ? `<div class="card"><div class="state">${IC.metro}<b class="t-strong">An example trip is filled in</b><p>Tap ${GO_LABEL.metro} to find the trip.</p></div></div>` : loading) : startHint()}</div>
    </div></div>`;
  $$("#seg-prefer button").forEach((b) => {
    b.classList.toggle("on", b.dataset.v === state.prefer);
    b.onclick = () => { state.prefer = b.dataset.v; $$("#seg-prefer button").forEach((x) => x.classList.toggle("on", x === b)); if (params.get("from")) runPlan(params.get("from"), params.get("to")); };
  });
  // leaving now, or at a chosen day and time
  const w = planWhen(), pick = $("#when-pick"), ti = $("#p-time");
  let whenMode = w.fixed ? "later" : "now", pday = w.day;
  ti.value = hhmm(w.fixed ? w.minute : Math.max(300, Math.min(1410, state.minute)));
  const paintWhen = () => {
    $$("#seg-when button").forEach((x) => x.classList.toggle("on", x.dataset.v === whenMode));
    $$("#seg-pday button").forEach((x) => x.classList.toggle("on", x.dataset.v === pday));
    pick.hidden = whenMode !== "later";
  };
  $$("#seg-when button").forEach((b) => (b.onclick = () => { whenMode = b.dataset.v; paintWhen(); if (whenMode === "later") ti.focus(); }));
  $$("#seg-pday button").forEach((b) => (b.onclick = () => { pday = b.dataset.v; paintWhen(); }));
  paintWhen();
  const [f, t] = await Promise.all([stopByKey(params.get("from")), stopByKey(params.get("to"))]);
  const submit = wireOD("p", { from: f, to: t });
  if (restoreFields || bare) {          // coming back from an Undo, or from another page: put the fields back as they were
    const r = restoreFields || planDraft; restoreFields = null;
    [["#p-from", r.f], ["#p-to", r.t]].forEach(([sel, x]) => { const el = $(sel); el.value = x.v || ""; x.k ? (el.dataset.key = x.k) : delete el.dataset.key; });
  }
  if (!t && (params.get("focus") === "to" || params.get("q"))) {      // from Home: the start is set, type (or said) the destination
    const to = $("#p-to");
    if (params.get("q")) { to.value = params.get("q"); to.dispatchEvent(new Event("input", { bubbles: true })); }
    setTimeout(() => to.focus(), 60);
  }
  setupPlanMap();
  stickSide($(".side"));
  wireModeSlide($("#plan-form"));
  $("#plan-form").onsubmit = async (e) => {
    e.preventDefault(); const r = await submit(); if (!r) return;
    let when = "";
    if (whenMode === "later") {
      if (!/^\d{1,2}:\d{2}$/.test(ti.value)) { fieldError(ti, "Choose a time."); return; }
      when = `&time=${ti.value}&day=${pday}`;
    }
    const target = `#/plan?from=${enc(r.from.key)}&to=${enc(r.to.key)}${when}${planMode === "metro" ? "&mode=metro" : ""}${pv ? `&preview=${pv}` : ""}`;
    if (location.hash === target) runPlan(r.from.key, r.to.key); else location.hash = target;
  };
  if (f && t && !waiting) { saveRecent(f, t); runPlan(f.key, t.key); }
}
const TRY_TRIPS = [["badarpur border", "noida sector 37", "Badarpur Border to Noida Sector 37", "A busy morning commute"], ["kapashera border", "saket crossing", "Kapashera Border to Saket Crossing", "Across south Delhi"], ["mehrauli terminal", "dhaula kuan", "Mehrauli Terminal to Dhaula Kuan", "With one change"]];
const startHint = () => `<div class="card"><div class="state">${IC.plan.replace("<svg", '<svg style="stroke:var(--muted)"')}<b class="t-strong">Choose two stops</b><p>Pick where you're starting and where you're going. We'll show the buses, how long they take, and how full they're likely to be.</p></div></div>
  <div class="section-title"><h3 class="t-heading">Try a trip</h3></div><div class="card rows">
  ${TRY_TRIPS
    .map(([a, b, t, s]) => `<a class="row" style="text-decoration:none;color:inherit" href="#/plan?from=${enc(a)}&to=${enc(b)}"><span class="row-main"><b>${t}</b><small>${s}</small></span>${chev}</a>`).join("")}</div>`;

/* Plan map: pick From / To by tapping stops, "Near me", and the chosen trip drawn on top. */
let lastPlan = null;
let planMap = null, tripLayer = null, undoCtl = null, restoreFields = null, tripShown = -1, pendingUndo = null;
function setupPlanMap() {
  planMap = makeMap($("#plan-map"));
  if (!planMap) return;
  tripLayer = L.featureGroup().addTo(planMap);
  undoCtl = null;
  if (pendingUndo && pendingUndo.until > Date.now()) offerUndo(pendingUndo.text, pendingUndo.before, pendingUndo.until);
  const fi = $("#p-from"), ti = $("#p-to");
  const choose = (which, s) => {
    const before = { f: { v: fi.value, k: fi.dataset.key }, t: { v: ti.value, k: ti.dataset.key }, hash: location.hash };
    offerUndo(which === "from" ? `Start set to ${s.name}` : `Destination set to ${s.name}`, before);
    closeCard(planMap);
    setStop(which === "from" ? fi : ti, { key: s.key, name: s.name });
    (which === "from" ? fi : ti).closest(".field").classList.remove("error");
    if (fi.dataset.key && ti.dataset.key && fi.dataset.key !== ti.dataset.key) $("#plan-form").requestSubmit();
    else (which === "from" ? ti : fi).focus({ preventScroll: true });
  };
  fitControl(planMap, "Show whole trip", () => (tripLayer.getLayers().length ? fitTo(planMap, tripLayer, 24) : planMap.setView(DELHI, 11)));
  // tap anywhere on the map to drop a pin and start or end the trip there, as in Google Maps
  planMap.on("click", (e) => {
    if (planMap._dock && !planMap._dock.hidden) return;        // a card is open: this tap just closes it
    const { lat, lng } = e.latlng;
    const pin = L.marker(e.latlng, { icon: L.divIcon({ className: "drop-pin", iconSize: null, html: `<span>${IC.place}</span>` }), keyboard: false, interactive: false, zIndexOffset: 1200 }).addTo(planMap);
    const card = stopPopup({ name: "Dropped pin", note: "Finding the address…", lat, lon: lng }, { pick: (w, x) => choose(w, x) });
    const pk = (name) => ({ key: placeKey(lat, lng, name), name });
    card.querySelector(".map-pop-btns")?.remove();
    card.insertAdjacentHTML("beforeend", `<div class="map-pop-btns"><button type="button" class="btn secondary" data-w="from">Start here</button><button type="button" class="btn primary" data-w="to">Go here</button></div>`);
    let label = "Point on the map";
    $$("button[data-w]", card).forEach((b) => (b.onclick = () => { closeCard(planMap); choose(b.dataset.w, pk(label)); }));
    openCard(planMap, card, null);
    planMap._onCardClose = () => planMap.removeLayer(pin);
    whereIs(lat, lng).then((n) => {
      if (!card.isConnected) return;
      label = n || label;
      card.querySelector("b").textContent = label;
      card.querySelector("small").textContent = n ? "Dropped pin" : "No address found here";
    });
  });
  stationsLayer(planMap, { pick: choose }).catch(() => {});
  const pm = planMap;
  // live buses on the shown trip's own bus routes only (all buses nearby would bury the trip line)
  mapConfig().then((c) => c.live && liveBusLayer(pm, () => pm.getCenter(), () => (lastPlan?.options?.[tripShown]?.legs || []).filter((l) => l.mode !== "metro" && !l.route.feeder).map((l) => l.route.id))).catch(() => {});
  stopsLayer(planMap, { pick: choose }).then((list) => {
    $("#near-me").onclick = async () => {
      const btn = $("#near-me");
      btn.textContent = "Finding you…";
      let c;
      try { c = await myLocation(); } catch (e) { btn.textContent = "Location blocked"; fieldError(fi, e.message); setTimeout(() => (btn.textContent = "Near me"), 2500); return; }
      btn.textContent = "Near me";
      if (!alive(planMap)) return;
      const { latitude: la, longitude: lo } = c;
      meMarker(planMap, la, lo);
      planMap.setView([la, lo], 16);
      // start the trip from where you are; the planner picks the stop near you that suits it best (in Delhi only)
      if (inDelhi(c) && (!fi.dataset.key || isPlace(fi.dataset.key))) {
        setStop(fi, { key: placeKey(la, lo, "Your location"), name: (await fullAddress(la, lo)) || "Your location" });
        fi.closest(".field").classList.remove("error");
        if (ti.dataset.key) $("#plan-form").requestSubmit(); else ti.focus({ preventScroll: true });
      }
    };
  }).catch(() => {});
}
/* "You are here": one marker per map, moved rather than stacked. Taps pass through to stops. */
function meMarker(map, la, lo) {
  if (map._me) map._me.setLatLng([la, lo]);
  else map._me = L.marker([la, lo], { icon: dotIcon("me"), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(map);
  return map._me;
}
/* ---------- the blue dot and the stops that float up around it ----------
   Both maps that choose a place (Home and Choose on map) aim with a blue dot: it lifts while the map moves
   and lands with a ripple. Once the map has stood still for half a second, the nearest bus stops and metro
   stations rise onto it; tapping one goes there. */
// the centre mark: a blue dot for where you start, a red map pin when choosing where you're going (.ad.to);
// under it, how far it is from where you really are (showFar)
const aimDot = () => `<div class="ad" aria-hidden="true"><i class="ad-shade"></i><i class="ad-dot"></i>
  <svg class="ad-pin" viewBox="0 0 32 42"><path d="M16 40.5S29 26.4 29 16.8a13 13 0 0 0-26 0C3 26.4 16 40.5 16 40.5z"/><circle cx="16" cy="16.5" r="5.2"/></svg><span class="ad-far" hidden></span></div>`;
const liftDot = (el, up) => { el.classList.toggle("up", up); if (!up) { el.classList.remove("drop"); void el.offsetWidth; el.classList.add("drop"); } };
const metres = (d) => (d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);
let myFix = null;                                // one location fix per visit, so Home and the picker don't ask twice
/* "350 m from you" under the centre mark, once your location is known (never asks for it); hidden when it's on you */
let myCoords = null;                             // your location once known, for farOff
/* The feeder service lives apart, at /feeder-service: the planned feeder buses (data/feeder_plan.json) and a
   preview trip (#/plan?...&preview=F-108-3) that may start with one. Nothing in a preview is live. */
const FEED = /^\/feeder-service\/?$/.test(location.pathname);
const previewOf = (p) => { const v = FEED && p?.get?.("preview"); return v && /^(F-\d{3}-\d|any)$/.test(v) ? v : null; };
const previewNow = () => previewOf(new URLSearchParams(location.hash.split("?")[1] || ""));
const farOff = (at) => !!myCoords && L.latLng(myCoords.latitude, myCoords.longitude).distanceTo(at) >= 40;
function showFar(el, at) {
  if (!el) return;
  if (!myFix) { el.hidden = true; return; }
  myFix.then((c) => { myCoords = c; if (!inDelhi(c)) return (el.hidden = true); const d = L.latLng(c.latitude, c.longitude).distanceTo(at); el.textContent = `${metres(d)} from you`; el.hidden = d < 40; }).catch(() => (el.hidden = true));
}
// your location may arrive after the page drew the button: decide walking or not again at the tap
document.addEventListener("click", (e) => { const a = e.target.closest?.("a.take-me[data-to]"); if (a) a.href = goUrl(a.dataset.to.split(",").map(Number), a.dataset.from?.split(",").map(Number)); }, true);
const whereAmI = (fresh) => (!fresh && myFix) || (myFix = myLocation().then((c) => (myCoords = c)).catch((e) => { myFix = null; throw e; }));
function locateButton(m, onFix, onFail) {
  new (L.Control.extend({ onAdd() {
    const b = L.DomUtil.create("button", "map-round glass"); b.type = "button"; b.title = "Show where I am"; b.setAttribute("aria-label", "Show where I am");
    b.innerHTML = `<span class="glass-warp" aria-hidden="true"></span>${IC.locate}`;
    L.DomEvent.disableClickPropagation(b);
    b.onclick = () => whereAmI(true).then((c) => alive(m) && onFix(c), (e) => onFail?.(e));
    return b;
  } }))({ position: "topright" }).addTo(m);
}
/* The stops and stations nearest a point, closest first: [stop, metres]. A box first: 6,000 stops, most far away. */
function closest(list, c, max, n, min = 0) {
  const out = [], dLat = max / 111000, dLon = max / 102000;
  for (const s of list) {
    if (Math.abs(s.lat - c.lat) > dLat || Math.abs(s.lon - c.lng) > dLon) continue;
    const d = c.distanceTo([s.lat, s.lon]);
    if (d <= max && d > min) out.push([s, d]);
  }
  return out.sort((a, b) => a[1] - b[1]).slice(0, n);
}
/* Each nearby stop or station floats up as its own vehicle: the green non-AC bus or the red AC bus (whichever
   most of its routes are), or the metro car. Nothing may overlap: vehicles and labels are laid out on screen one
   by one, nearest first, clear of the dot, its name, the map buttons and the edges of the map you can see. A
   vehicle with no room is left out; a label with no room on any side is left off (the vehicle keeps its name
   as a tooltip and still taps). */
let measureCtx = null;
const textW = (t, font) => { measureCtx ||= document.createElement("canvas").getContext("2d"); measureCtx.font = font; return measureCtx.measureText(t).width; };
const hits = (r, list) => list.some((o) => r[0] < o[2] && r[2] > o[0] && r[1] < o[3] && r[3] > o[1]);
function nearbyFloats(m, { aimAt, onPick, quiet = () => false, wait = 500, view = null, avoid = () => [], placedMust = () => {} }) {
  let timer = 0, seq = 0, group = null;
  function clear() {
    clearTimeout(timer); seq++;
    const g = group; group = null;
    if (!g) return;
    g.eachLayer((l) => l.getElement()?.classList.add("out"));
    setTimeout(() => alive(m) && g.remove(), 140);
  }
  async function show() {
    const mine = ++seq;
    if (m.getZoom() < 14) return;
    const [stops, stations] = await Promise.all([allStops().catch(() => []), allStations()]);
    if (mine !== seq || !alive(m)) return;
    const c = aimAt(), a = m.latLngToContainerPoint(c), box = m.getContainer().getBoundingClientRect();
    const v = view?.() || { x0: 0, y0: 0, x1: box.width, y1: box.height };
    const taken = [[a.x - 14, a.y - 34, a.x + 14, a.y + 14], ...avoid(),          // the dot (lifted or not)
      ...(farOff(c) ? [[a.x - 56, a.y + 14, a.x + 56, a.y + 40]] : []),           // "… from you" under it
      ...$$(".leaflet-top .leaflet-control, .leaflet-bottom .leaflet-control", m.getContainer()).map((e) => { const r = e.getBoundingClientRect(); return [r.left - box.left - 6, r.top - box.top - 6, r.right - box.left + 6, r.bottom - box.top + 6]; })];
    const inside = (r) => r[0] >= v.x0 + 4 && r[1] >= v.y0 + 4 && r[2] <= v.x1 - 4 && r[3] <= v.y1 - 4;
    // as many as fit in the map you can see, nearest first: full labels for the nearest few, then names, then just the vehicle
    const far = Math.max(...[[v.x0, v.y0], [v.x1, v.y0], [v.x0, v.y1], [v.x1, v.y1]].map((q) => c.distanceTo(m.containerPointToLatLng(q))));
    const want = { st: 6, bus: 10 }, placed = [];
    const near = [...closest(stations, c, far, 40).map((x) => [...x, true]), ...closest(stops, c, far, 80).map((x) => [...x, false])].sort((x, y) => x[1] - y[1]);
    // the nearest stop and the nearest station always show (first, so the rest make room for them), even over the dot
    const must = [near.find((x) => x[2]), near.find((x) => !x[2])].filter(Boolean).sort((x, y) => x[1] - y[1]), mustBoxes = [];
    for (const [s, d, st] of [...must, ...near.filter((x) => !must.includes(x))]) {
      if (!want[st ? "st" : "bus"]) continue;
      const p = m.latLngToContainerPoint([s.lat, s.lon]);
      const veh = [p.x - 24, p.y - 40, p.x + 24, p.y + 4];
      if (!inside(veh) || (!must.some((x) => x[0] === s) && hits(veh, taken))) continue;
      taken.push(veh); want[st ? "st" : "bus"]--;
      if (must.some((x) => x[0] === s)) mustBoxes.push(veh);
      const sub = `${st ? "Metro station" : "Bus stop"} · ${metres(Math.max(10, d))}`;
      const w = Math.ceil(Math.min(140, Math.max(textW(s.name, "600 12px 'Hanken Grotesk', sans-serif"), textW(sub, "500 11px 'Hanken Grotesk', sans-serif")))) + 20, h = 36;
      // a full label (name and distance) where there's room, else just the name on one line
      const w2 = Math.ceil(Math.min(84, textW(s.name, "600 11px 'Hanken Grotesk', sans-serif"))) + 16, h2 = 22;
      let lab = null;
      const n = placed.length, full = [[28, -41, w, h], [-28 - w, -41, w, h], [-w / 2, -86, w, h], [-w / 2, 8, w, h]],     // right, left, above, below
        mini = [[28, -34, w2, h2, 1], [-28 - w2, -34, w2, h2, 1], [-w2 / 2, -66, w2, h2, 1], [-w2 / 2, 8, w2, h2, 1]];
      for (const [lx, ly, lw, lh, isMini] of n < 3 ? [...full, ...mini] : n < 8 ? mini : []) {
        const r = [p.x + lx, p.y + ly, p.x + lx + lw, p.y + ly + lh];
        if (inside(r) && !hits(r, taken)) { lab = [lx, ly, lw, isMini]; taken.push(r); break; }
      }
      placed.push({ s, st, sub, lab, kind: st ? "metro" : "bus" });   // every bus is the green one (AC or not)
    }
    placedMust(mustBoxes);                         // where the nearest ones went, for whatever must make way for them
    if (!placed.length) return;
    group = L.layerGroup(placed.map(({ s, st, sub, lab, kind }, i) => {
      const lc = st && s.line_colors?.[0] ? `--lc:${s.line_colors[0]};` : "";
      const mk = L.marker([s.lat, s.lon], { title: s.name, alt: s.name, zIndexOffset: 1200 - i, icon: L.divIcon({ className: `nf nf-${kind}`, iconSize: null,
        html: `<span class="nf-w" style="--i:${Math.min(i, 8)}"><i class="nf-sh"></i><img class="nf-veh" src="${VEH[kind]}" alt="" draggable="false">${lab
          ? `<span class="nf-lab${st ? " nf-stn" : ""}${lab[3] ? " nf-mini" : ""}" style="${lc}left:${lab[0]}px;top:${lab[1]}px;width:${lab[2]}px"><b></b>${lab[3] ? "" : `<small>${sub}</small>`}</span>` : ""}</span>` }) });
      mk.on("add", () => mk.getElement()?.querySelector(".nf-lab b")?.replaceChildren(document.createTextNode(s.name)));
      mk.on("click", () => onPick(st ? { ...s, station: true } : s));
      return mk;
    })).addTo(m);
  }
  m.on("movestart zoomstart", () => quiet() || clear());
  m.on("moveend", () => { if (quiet()) return; clearTimeout(timer); timer = setTimeout(show, wait); });
  return { clear, later: () => { clear(); timer = setTimeout(show, wait); } };
}
/* An Undo button on the map after "Start here" / "Go here". It travels with the map. */
function offerUndo(text, before, until = Date.now() + 15000) {
  pendingUndo = { text, before, until };        // survives the page re-rendering when the pick runs a search
  if (!planMap || !alive(planMap)) return;
  try { undoCtl?.remove(); } catch {}
  const C = L.Control.extend({ onAdd() {
    const box = L.DomUtil.create("div", "map-undo"); L.DomEvent.disableClickPropagation(box);
    box.innerHTML = `<span>${esc(text)}</span><button type="button" class="link t-small-strong">Undo</button>`;
    box.querySelector("button").onclick = () => undoPick(before);
    return box;
  } });
  undoCtl = new C({ position: "bottomleft" }).addTo(planMap);
  clearTimeout(offerUndo.t);
  offerUndo.t = setTimeout(() => { try { undoCtl?.remove(); } catch {} undoCtl = null; pendingUndo = null; }, Math.max(0, until - Date.now()));
}
function undoPick(before) {
  try { undoCtl?.remove(); } catch {} undoCtl = null; pendingUndo = null; clearTimeout(offerUndo.t);
  if (location.hash !== before.hash) { restoreFields = before; location.hash = before.hash || "#/plan"; return; }   // a search had run
  [["#p-from", before.f], ["#p-to", before.t]].forEach(([sel, x]) => { const el = $(sel); if (!el) return; el.value = x.v || ""; x.k ? (el.dataset.key = x.k) : delete el.dataset.key; });
}

/* ---------- Choose on map: a full-page map for where you start and where you go ----------
   Move the map under the pin, or tap a spot, a stop or a station. The pin snaps to a bus stop or
   metro station when one is close; otherwise it reads the address there. For the start, the pin is
   the vehicle you'll board, in 3D: it lifts while the map moves and settles when it stops. */
let picker = null;
async function pointOf(key) {                     // where a field's stop, station or place is
  if (!key) return null;
  if (isPlace(key)) { const [la, lo] = key.slice(1).split("~")[0].split(",").map(Number); return Number.isFinite(la) ? [la, lo] : null; }
  const s = (await allStops().catch(() => [])).find((x) => x.key === key);
  return s ? [s.lat, s.lon] : null;
}
function openPicker(prefix, which = "from") {
  if (picker || !mapsReady()) return;
  const fi = $(`#${prefix}-from`), ti = $(`#${prefix}-to`);
  if (!fi || !ti) return;
  const opener = document.activeElement, field = { from: fi, to: ti };
  const sel = { from: fi.dataset.key ? { key: fi.dataset.key, name: fi.value } : null, to: ti.dataset.key ? { key: ti.dataset.key, name: ti.value } : null };
  let step = which === "to" ? "to" : "from", here = null, snapping = false, look = 0;
  const root = document.createElement("div");
  root.className = "mp"; root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-label", "Choose on the map");
  root.innerHTML = `<div class="mp-map"></div>
    <div class="mp-top">
      <button type="button" class="map-round glass mp-x" aria-label="Close the map"><span class="glass-warp" aria-hidden="true"></span>${IC.close}</button>
      <div class="mp-chips glass"><span class="glass-warp" aria-hidden="true"></span>
        <button type="button" data-step="from"><i class="mp-dot from"></i><span><small>From</small><b></b></span></button>
        <button type="button" data-step="to"><i class="mp-dot to"></i><span><small>To</small><b></b></span></button>
      </div>
    </div>
    <div class="mp-aim" aria-hidden="true">${aimDot()}</div>
    <div class="mp-sheet">
      <div class="mp-head"><span class="t-small-strong mp-step"></span>
        <div class="mp-mode" role="radiogroup" aria-label="Travelling by">${["bus", "metro"].map((m) => `<button type="button" role="radio" data-mpm="${m}">${veh(m)}<span>${m === "bus" ? "Bus" : "Metro"}</span></button>`).join("")}</div></div>
      <b class="mp-name"></b><small class="mp-sub t-small muted"></small>
      <button type="button" class="btn primary mp-set"></button>
    </div>`;
  document.body.appendChild(root);
  document.documentElement.classList.add("mp-open");
  new ResizeObserver(([e]) => root.style.setProperty("--sheet", `${Math.round(e.target.offsetHeight)}px`)).observe($(".mp-sheet", root));
  const aim = $(".mp-aim .ad", root), nameEl = $(".mp-name", root), subEl = $(".mp-sub", root), setBtn = $(".mp-set", root);
  const m = makeMap($(".mp-map", root), { center: DELHI, zoom: 13 });
  if (!m) { root.remove(); document.documentElement.classList.remove("mp-open"); return; }
  m.scrollWheelZoom.enable();
  locateButton(m, (c) => { meMarker(m, c.latitude, c.longitude); m.setView([c.latitude, c.longitude], 17); }, (e) => (subEl.textContent = e.message));
  const marks = {};
  const markIcon = (w) => L.divIcon({ className: `map-pin mp-mark ${w === "from" ? "pin-board" : "pin-end"}`, iconSize: null, html: `<span class="pin-pill">${w === "from" ? `<i class="pin-me"></i>` : ""}<b></b></span><i class="pin-dot"></i>` });
  async function drawMark(w) {
    marks[w]?.remove(); marks[w] = null;
    const v = sel[w], at = v && (v.at || (await pointOf(v.key)));
    if (!at || !picker || step === w) return;
    v.at = at;
    marks[w] = L.marker(at, { icon: markIcon(w), interactive: false, keyboard: false, zIndexOffset: w === "from" ? 1000 : 900 }).addTo(m);
    marks[w].getElement()?.querySelector("b")?.replaceChildren(document.createTextNode(v.name));
  }
  function paint() {
    root.dataset.step = step;
    $$("[data-step]", root).forEach((b) => {
      const w = b.dataset.step; b.classList.toggle("on", w === step); b.setAttribute("aria-pressed", w === step);
      b.querySelector("b").textContent = sel[w]?.name || (w === "from" ? "Choose start" : "Choose destination");
    });
    $$("[data-mpm]", root).forEach((b) => { const on = b.dataset.mpm === planMode; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    $(".mp-step", root).textContent = step === "from" ? "Where you start" : "Where you're going";
    aim.classList.toggle("to", step === "to");
    const last = step === "to" ? !!sel.from : !!sel.to;
    setBtn.textContent = last ? (planMode === "metro" ? "Show metro" : "Show buses") : step === "from" ? "Start here" : "Go here";
    setBtn.disabled = !here;
    drawMark("from"); drawMark("to");
  }
  // what's under the pin: a stop or station close by, or the address there
  const near = (list, z, px = 24) => {
    const c = m.latLngToContainerPoint(m.getCenter()); let best = null, bd = px;
    for (const s of list) { const d = m.latLngToContainerPoint([s.lat, s.lon]).distanceTo(c); if (d < bd) { bd = d; best = s; } }
    return best;
  };
  async function read() {
    const mine = ++look, c = m.getCenter(), z = m.getZoom();
    showFar($(".ad-far", root), c);
    const [stops, stations] = await Promise.all([allStops().catch(() => []), allStations()]);
    if (mine !== look || !picker) return;
    // snap only when a stop or station is right under the pin; zoomed out, only when very close
    const s = (z >= 12 && near(stations, z, z >= 15 ? 26 : 12)) || (z >= 15 && near(stops, z)) || (z >= 14 && near(stops.slice(0, 400), z, 12));
    if (s) return snapTo(s, true);
    here = { kind: "point", lat: c.lat, lon: c.lng, name: "Point on the map" };
    nameEl.textContent = "Finding the address…"; subEl.textContent = "Point on the map"; paint();
    const n = await whereIs(c.lat, c.lng);
    if (mine !== look || !picker) return;
    here.name = n || "Point on the map";
    nameEl.textContent = here.name; subEl.textContent = n ? "Point on the map" : "No address found here";
  }
  function snapTo(s, pan) {
    const station = s.station || /^m\d+$/.test(s.key || "");
    here = { kind: station ? "station" : "stop", ...s };
    nameEl.textContent = s.name;
    subEl.innerHTML = station ? (s.line_names || []).map((n, i) => lineChip({ name: n, color: s.line_colors?.[i] })).join("") || "Metro station"
      : `Bus stop${s.routes ? ` · ${plural(s.routes, "route")}` : ""}`;
    paint();
    if (pan && m.getCenter().distanceTo([s.lat, s.lon]) > 1) { snapping = true; m.panTo([s.lat, s.lon], { duration: 0.25 }); }
  }
  const valueOf = (h) => h.kind === "stop" ? { key: h.key, name: h.name, at: [h.lat, h.lon] }
    : { key: placeKey(h.lat, h.lon, h.name), name: h.name, at: [h.lat, h.lon] };
  let dotTimer;
  m.on("movestart", () => { look++; $(".ad-far", root).hidden = true; clearTimeout(dotTimer); if (!snapping) { liftDot(aim, true); setBtn.disabled = true; } });
  m.on("moveend", () => {
    dotTimer = setTimeout(() => aim.classList.contains("up") && liftDot(aim, false), 60);
    if (snapping) { snapping = false; setBtn.disabled = !here; return; }
    read();
  });
  m.on("click", (e) => m.panTo(e.latlng));
  const tap = (s) => { look++; snapTo(s, true); };
  nearbyFloats(m, { aimAt: () => m.getCenter(), onPick: tap, view: () => {      // between the From/To chips and the card
    const box = root.getBoundingClientRect(), top = $(".mp-top", root).getBoundingClientRect(), card = $(".mp-sheet", root).getBoundingClientRect();
    return { x0: 0, y0: top.bottom - box.top, x1: box.width, y1: card.top - box.top };
  }, avoid: () => { const a = m.latLngToContainerPoint(m.getCenter()); return step === "to" ? [[a.x - 17, a.y - 58, a.x + 17, a.y]] : []; } });   // the taller destination pin
  stopsLayer(m, { tap }).catch(() => {});
  stationsLayer(m, { tap }).catch(() => {});
  function go(w) {
    step = w; here = null;
    const at = sel[w]?.at, other = sel[w === "from" ? "to" : "from"]?.at;
    paint();
    if (at) m.setView(at, Math.max(m.getZoom(), 16)); else if (other && w === "to") m.setView(other, Math.min(m.getZoom(), 14));
    read();
  }
  setBtn.onclick = () => {
    if (!here) return;
    sel[step] = valueOf(here);
    const other = step === "from" ? "to" : "from";
    if (sel[other] && sel[other].key !== sel[step].key) return finish();
    go(other);
  };
  function finish() {
    setStop(fi, sel.from); setStop(ti, sel.to);
    [fi, ti].forEach((i) => i.closest(".field").classList.remove("error"));
    const form = fi.closest("form") || $("#plan-form");
    close().then(() => form?.isConnected && form.requestSubmit());   // after the history step back, or it would undo the search
  }
  $$("[data-step]", root).forEach((b) => (b.onclick = () => go(b.dataset.step)));
  $$("[data-mpm]", root).forEach((b) => (b.onclick = () => {
    chooseMode(b.dataset.mpm);
    paint();
  }));
  $(".mp-x", root).onclick = () => close();
  const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
  const onPop = () => close(true);
  document.addEventListener("keydown", onKey);
  history.pushState({ mp: 1 }, "", location.href); addEventListener("popstate", onPop);
  function close(fromHistory) {
    if (!picker) return Promise.resolve();
    picker = null; look++;
    document.removeEventListener("keydown", onKey); removeEventListener("popstate", onPop);
    const back = !fromHistory && history.state?.mp;
    const done = back ? new Promise((ok) => { addEventListener("popstate", ok, { once: true }); setTimeout(ok, 500); }) : Promise.resolve();
    if (back) history.back();
    const i = liveMaps.indexOf(m); if (i >= 0) liveMaps.splice(i, 1);
    try { m.remove(); } catch {}
    root.remove(); document.documentElement.classList.remove("mp-open");
    opener?.focus?.({ preventScroll: true });
    return done;
  }
  picker = { close };
  // start where that field already points, or near the other end of the trip
  (async () => {
    const [a, b] = [await pointOf(sel[step]?.key), await pointOf(sel[step === "from" ? "to" : "from"]?.key)];
    if (!picker) return;
    if (a) m.setView(a, 16); else if (b) m.setView(b, 14);
    paint(); read();
  })();
  paint();
  setTimeout(() => $(".mp-x", root).focus({ preventScroll: true }), 50);
}

/* A sticky side column taller than the window would hide its bottom. Stick it by its bottom instead,
   so scrolling the page reveals all of it and it then stays in view. */
function stickSide(side) {
  if (!side || !("ResizeObserver" in window)) return;
  const fit = () => { const room = innerHeight - 16 - side.offsetHeight; side.style.top = `${Math.min(96, room)}px`; };
  new ResizeObserver(fit).observe(side); addEventListener("resize", fit); fit();
}

/* Phones: the map sits under the trip it shows (Trip 1 first), not in a fixed place. */
const narrow = () => matchMedia("(max-width: 899px)").matches;
function placePlanMap(i) {
  const card = $("#plan-map-card"); if (!card) return;
  const slot = i >= 0 && narrow() ? $(`#results .opt:nth-child(${i + 1}) .opt-map-slot`) : $("#plan-map-home");
  if (slot && card.parentElement !== slot) { slot.appendChild(card); card.classList.toggle("in-trip", slot !== $("#plan-map-home")); planMap?.invalidateSize(); }
}
addEventListener("resize", () => { if (planMap && alive(planMap)) { placePlanMap(tripShown); planMap.invalidateSize(); } });

/* Walking parts of a trip follow the streets: a foot route from OpenStreetMap (FOSSGIS's OSRM
   server), drawn dotted. Until it arrives, or if it can't be had, a straight dotted line. */
const FOOT = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/";
const footCache = new Map();
function footRoute(a, b) {
  const k = [a[1], a[0], b[1], b[0]].map((x) => (+x).toFixed(5)).join(",");
  if (!footCache.has(k)) {
    footCache.set(k, fetch(`${FOOT}${(+a[1]).toFixed(5)},${(+a[0]).toFixed(5)};${(+b[1]).toFixed(5)},${(+b[0]).toFixed(5)}?overview=full&geometries=geojson`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { const r = j?.code === "Ok" && j.routes?.[0]; return r ? { path: r.geometry.coordinates.map(([lo, la]) => [la, lo]), m: r.distance, s: r.duration } : null; })
      .catch(() => null)
      .then((r) => { if (!r) footCache.delete(k); return r; }));
  }
  return footCache.get(k);
}
let walkDraw = 0;
function walkLine(from, to) {
  if (!from || !to) return;
  const style = { color: css("--muted"), tone: "--muted", weight: 3, dashArray: "1 6", lineCap: "round" };
  const straight = L.polyline([from, to], { ...style, opacity: 0.5, interactive: false }).addTo(tripLayer);
  const mine = walkDraw;
  footRoute(from, to).then((r) => {
    if (!r || mine !== walkDraw || !alive(planMap) || !tripLayer.hasLayer(straight)) return;   // another trip is on the map now
    tripLayer.removeLayer(straight);
    L.polyline([from, ...r.path, to], style).addTo(tripLayer)
      .bindTooltip(`Walk ${Math.round(r.m / 10) * 10} m, about ${Math.max(1, Math.round(r.s / 60))} min`, { sticky: true });
  });
}
function showTripOnMap(o, i) {
  if (!planMap || !tripLayer || !alive(planMap)) return;
  closeCard(planMap);                              // a tapped bus's card and route belong to the trip shown before
  walkDraw++;
  tripShown = i; placePlanMap(i);
  clearRides(tripLayer);
  planMap.getPane("stops")?.classList.add("faded");
  o.legs.forEach((l, n) => {
    drawRide(tripLayer, l.shape, l.profile, l.stop_names, { ends: false, map: planMap, readout: $("#plan-map-read"), lineColor: l.mode === "metro" ? l.color : null });
    const a = l.shape.stops?.[0], b = l.shape.stops?.[l.shape.stops.length - 1];
    const pr = l.profile || [], first = pr.find((v) => v != null), last = [...pr].reverse().find((v) => v != null);
    // Airbnb-style pins: a name pill over a dot in the line's colour; tap for a card with "Take me to the stop"
    const metro = l.mode === "metro", what = metro ? lineFull({ name: l.line_name }) : l.route.number;
    const pin = (p, kind, key, name, note, v) => p && L.marker(p, {
        icon: L.divIcon({ className: `map-pin pin-${kind}`, iconSize: null, html: `<span class="pin-pill">${kind === "board" ? veh(metro ? "metro" : "bus", "pin-veh") : ""}${esc(name)}</span><i class="pin-dot"></i>` }),
        keyboard: true, title: note, zIndexOffset: kind === "board" ? 1000 : 900, riseOnHover: true })
      .on("click", (e) => openCard(planMap, stopPopup({ key, name, note, lat: p[0], lon: p[1], from: kind === "board" && n === 0 ? lastPlan?.origin_point : null }), e.target))
      .on("add", (e) => { const c = metro ? l.color : v != null ? fillOf(v) : null; if (c) e.target.getElement()?.style.setProperty("--dc", c); }).addTo(tripLayer);
    if (n === 0) pin(a, "board", l.board_key, l.board, `Board ${what} here, about ${clock(toMin(l.depart))}`, first);
    else pin(a, "xfer", l.board_key, l.board, `Change to ${what} here, about ${clock(toMin(l.depart))}`, first);
    if (n === o.legs.length - 1) pin(b, "end", l.alight_key, l.alight, `Get off here, about ${clock(toMin(l.arrive))}`, last);
    const next = o.legs[n + 1];
    if (next && b && next.shape.stops?.[0]) walkLine(b, next.shape.stops[0]);
  });
  // walking to the first bus and from the last one: from a place, or from a stop a short walk away
  if (lastPlan?.origin_point) L.marker(lastPlan.origin_point, { icon: dotIcon("me"), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(tripLayer);
  if (lastPlan?.destination_point) L.marker(lastPlan.destination_point, { icon: dotIcon("end"), keyboard: false, zIndexOffset: 800 }).bindTooltip(esc(lastPlan.destination), { direction: "auto", offset: [0, -9] }).addTo(tripLayer);
  const st0 = o.legs[0].shape.stops, stN = o.legs[o.legs.length - 1].shape.stops;
  if (o.walk_start && lastPlan?.origin_at) walkLine(lastPlan.origin_at, st0?.[0]);
  if (o.walk_end && lastPlan?.destination_at) walkLine(stN?.[stN.length - 1], lastPlan.destination_at);
  fitTo(planMap, tripLayer, 24);
  $("#plan-map-title").textContent = `Trip ${i + 1}: ${o.legs.map((l) => l.route.number).join(" then ")}`;
  const approx = o.legs.some((l) => l.shape.approx);
  // V. the zoom hint only on Trip 1's map, where people meet the map first
  $("#plan-map-key").innerHTML = mapKey(approx ? `<span class="muted">Path approximate: straight between stops</span>` : "")
    + (i === 0 ? `<p class="t-caption muted map-hint">Tap a stop for details. Zoom in to see other stops nearby.</p>` : "");
  $$("#results .opt").forEach((el, j) => el.classList.toggle("on-map", j === i));
}

// again: a quiet second look for ETA answers that were still on their way (no spinner; an open card stays open)
async function runPlan(from, to, again = 0) {
  const res = $("#results");
  const gos = again ? [] : $$("#plan-form [data-go]");
  if (!again) {
    tripShown = -1; placePlanMap(-1);            // take the map out of the old cards before replacing them
    res.innerHTML = loading;
    gos.forEach((b) => { b.disabled = true; b.innerHTML = `<span class="spinner"></span><span>${planMode === "metro" ? "Finding metro" : "Finding buses"}</span>`; });
  }
  const same = () => planFT?.[0] === from && planFT?.[1] === to && $("#results") === res && res.isConnected;
  try {
    const start = new URLSearchParams(location.hash.split("?")[1] || "").get("start");
    const p = await api(`/api/plan?from=${enc(from)}&to=${enc(to)}&${planQ()}&prefer=${state.prefer}&mode=${planMode}${reachPref() ? `&reach=${reachPref()}` : ""}${!isPlace(from) && myCoords && inDelhi(myCoords) ? `&me=${myCoords.latitude.toFixed(3)},${myCoords.longitude.toFixed(3)}` : ""}${start && isPlace(from) && planMode === "bus" ? `&start=${enc(start)}` : ""}${FEED && planMode === "metro" ? `&feeder=${previewNow() || "any"}` : ""}`);
    if (again && !same()) return;                // the rider has moved on
    const was = again ? $$(".opt", res).map((c) => c.classList.contains("open")) : [];      // the quiet second look keeps each card as the rider left it
    renderPlan(p, from, to);
    wireStarts(p);
    $$(".opt", res).forEach((c, i) => {
      if (again) c.style.animation = "none";                  // no fade-in again: the cards are already there
      if (was[i] === undefined || was[i] === c.classList.contains("open")) return;
      c.classList.toggle("open", was[i]); const t = $(".opt-toggle", c); t.textContent = was[i] ? "Hide stops" : "Show stops"; t.setAttribute("aria-expanded", was[i]);
    });
    if (p.eta_pending && again < 2) setTimeout(() => same() && runPlan(from, to, again + 1), again ? 8000 : 4000);
  } catch (e) { if (!again) res.innerHTML = errorBox(e.message); }
  gos.forEach((b) => { b.disabled = false; b.innerHTML = `${IC[planMode]}<span>${GO_LABEL[planMode]}</span>`; });
}

/* Stops with the stretch to the next stop coloured by how full the bus usually is there.
   Where the level changes, the stop says so ("busy from here"). */
/* lineColor (metro): the line and its stops are drawn in the line's own colour, as on the metro map;
   how full the trains are is still said where it changes ("busy from here") and on each stretch. */
function stopsList(names, profile, keys, id, skip = [], lineColor = null) {
  const band = { Comfortable: [0, 35], Moderate: [35, 60], Busy: [60, 80], Packed: [80, 100] };
  return `<div class="stops"${id ? ` id="${id}"` : ""}>${names.map((s, i) => {
    const v = profile[i], lv = v != null ? level(v) : null;
    const changed = lv && (i === 0 || level(profile[i - 1]) !== lv);
    // a little darker within a level as it fills up, so differences show even when all one colour
    const [lo, hi] = lv ? band[lv] : [0, 1], shade = lv ? (0.55 + 0.45 * Math.min(1, (v - lo) / (hi - lo))).toFixed(2) : 1;
    const tag = changed ? `<span class="st-lvl" style="color:${css(FILL[lv])}">${lv.toLowerCase()} from here</span>` : "";
    const tagName = keys ? "a" : "div", href = keys ? ` href="#/${/^m\d+$/.test(keys[i]) ? "station" : "stop"}/${enc(keys[i])}"` : "";
    // the stop's circle takes the colour of the line beside it: the stretch it starts, or for the last stop the one it ends
    const dv = v != null ? v : profile[i - 1], dot = lineColor ? `;--dot:${lineColor}` : dv != null ? `;--dot:${fillOf(dv)}` : "";
    const off = skip.includes(i) ? `<span class="st-skip-note">listed here, but buses stop there later in the trip</span>` : "";
    return `<${tagName}${href} class="st ${i === 0 || i === names.length - 1 ? "end" : ""}${off ? " st-skip" : ""}" style="${lineColor && i < names.length - 1 ? `--seg:${lineColor};--seg-o:1` : lv ? `--seg:${fillOf(v)};--seg-o:${shade}` : ""}${dot}" ${lv ? `title="To the next stop: ${CROWD[lv].toLowerCase()}"` : ""}><span>${esc(s)}</span>${tag}${off}</${tagName}>`;
  }).join("")}</div>`;
}
const stopsKey = () => `<div class="stops-key t-caption">${LEVELS.map((l) => `<span><i style="background:${css(FILL[l])}"></i>${l}</span>`).join("")}</div>`;

/* From a place (your location or a searched address): which stop the trip starts at, and the
   other stops a walk away, each with its own best trip time, to pick from. */
const km = (m) => (m < 1000 ? (m / 1000).toFixed(2) : (m / 1000).toFixed(1)).replace(/0$/, "").replace(/\.$/, "");
function startsHTML(p) {
  if (!p.starts?.length) return "";
  const cur = p.start || p.best_start;
  const usable = p.starts.filter((s) => s.minutes != null);
  const curS = p.starts.find((s) => s.key === cur) || usable[0];
  const none = p.starts.filter((s) => s.minutes == null && (!curS || s.walk_m < curS.walk_m)).length;
  const chip = (s) => `<button type="button" class="start-chip${s.key === cur ? " on" : ""}" data-start="${esc(s.key)}" aria-pressed="${s.key === cur}">
      <b>${esc(s.name)}</b><small>${km(s.walk_m)} km away · trip ${s.minutes} min${s.key === p.best_start ? " · best" : ""}</small></button>`;
  const who = p.origin === "Your location" ? "you" : esc(p.origin);
  return `<div class="card start-pick">
    <div class="start-head">${IC.walk}<div><b class="t-strong">${p.start ? "Starting from the stop you chose" : "Starting from the best stop near " + who}</b>
      <p class="t-small muted">${curS ? `${esc(curS.name)}, ${km(curS.walk_m)} km from ${who}.` : ""}${none ? ` ${plural(none, "nearer stop")} ${none === 1 ? "has" : "have"} no bus to ${esc(p.destination)}.` : ""}</p></div></div>
    ${usable.length > 1 ? `<p class="t-small-strong start-label">Or start from another stop near ${who}</p><div class="start-chips">${usable.map(chip).join("")}</div>` : ""}
    <p class="t-caption muted">You can also tap any stop on the map and choose "Start here".</p>
  </div>`;
}
function wireStarts(p) {
  $$("[data-start]").forEach((b) => (b.onclick = () => {
    const [path, qs = ""] = location.hash.split("?"), sp = new URLSearchParams(qs);
    if (b.dataset.start === p.best_start) sp.delete("start"); else sp.set("start", b.dataset.start);
    location.hash = `${path}?${sp.toString()}`;
  }));
}
/* Bus | Metro above the results, with how many trips each has. Switching keeps the map and the form. */
/* Bus | Metro: a slide above the results, each half with its recommended trip's time and fare,
   and one line saying where each wins. Both lists come in one answer, so switching is instant. */
/* The big number on a trip is the time on the bus or train only. Waiting and walking (to the stop,
   between platforms, in and out of stations) are said underneath, with the door-to-door total. */
/* Late at night the metro may already have stopped. Our timetable counts trains per hour, not the last
   train's minute, so the card warns when a metro leg boards in the last hour trains run there or after 11 pm
   ("last"), or from 10:30 pm ("near"), and points to DMRC's own last-train times. */
const DMRC_URL = "https://www.delhimetrorail.com/";
const lateOf = (o) => { const ls = o.legs.filter((l) => l.mode === "metro" && l.late); return ls.some((l) => l.late === "last") ? "last" : ls.length ? "near" : null; };
function lateNote(o, busToo) {
  const k = lateOf(o); if (!k) return "";
  const l = o.legs.find((x) => x.mode === "metro" && x.late === k);
  const at = `${lineFull({ name: l.line_name })} at ${l.board}, about ${clock(toMin(l.depart))}`;
  return k === "last"
    ? `<div class="late-note last">${IC.alert}<p><b>The last trains may have gone.</b> You'd board the ${esc(at)}, when the last trains run there. Check <a href="${DMRC_URL}" target="_blank" rel="noopener">DMRC's last-train times</a> ${busToo ? "before you set off, or take the bus." : "before you set off."}</p></div>`
    : `<div class="late-note">${IC.clock}<p><b>Not long before the last trains.</b> You'd board the ${esc(at)}. Leave soon, and check <a href="${DMRC_URL}" target="_blank" rel="noopener">DMRC's last-train times</a>.</p></div>`;
}
/* Live traffic (Google), when the trip leaves now: how the roads compare with the usual for this hour. */
const trafficLine = (o) => o.traffic_pct == null ? ""
  : Math.abs(o.traffic_pct) < 5 ? `<small class="kv-sub traffic-sub">Traffic as usual${tip("Live traffic from Google: about usual for this hour")}</small>`
    : `<small class="kv-sub traffic-sub">Traffic ${Math.abs(o.traffic_pct)}% ${o.traffic_pct > 0 ? "slower" : "faster"}${tip(`Live traffic from Google: ${Math.abs(o.traffic_pct)}% ${o.traffic_pct > 0 ? "slower" : "faster"} than usual, included`)}</small>`;
/* Heavy traffic now (Google: roads a quarter or more slower than usual): a bike gets through it. */
const jamNote = (o) => o.traffic_pct >= 25 && o.legs.some((l) => l.mode !== "metro") && reachPref() !== "bike"
  ? `<div class="late-note">${IC.bike}<p><b>Heavy traffic right now.</b> A bike or bike taxi can slip through it. Choose Bike under Change to see the times.</p></div>` : "";
const legRide = (l) => (toMin(l.arrive) - toMin(l.depart) + 1440) % 1440;
const rideMin = (o) => o.legs.reduce((t, l) => t + legRide(l), 0);
const rideWord = (o) => o.legs.every((l) => l.mode === "metro") ? "on the train" : o.legs.some((l) => l.mode === "metro") ? "riding" : "on the bus";
function extraText(o) {
  const ride = rideMin(o), wait = Math.max(0, o.wait || 0), walk = Math.max(0, o.minutes - ride - wait);
  const rides = [o.reach_start, o.reach_end].filter((r) => r && r.how !== "walk");
  const by = rides.reduce((t, r) => t + r.minutes, 0), how = rides[0]?.how;
  const foot = Math.max(0, walk - by);
  const parts = [wait ? `${plural(wait, "minute")} waiting` : "", foot ? `${plural(foot, "minute")} walking` : "",
    by ? `${plural(by, "minute")} ${REACH_BY[how]} to and from the stops` : ""].filter(Boolean);
  return `${o.transfers ? plural(o.transfers, "change") : "Direct"}. ${parts.length ? `Plus about ${parts.join(" and ")}, ` : ""}${o.minutes} min door to door.`;
}
/* Getting to the first stop and from the last: on foot, or the way the rider picked (or an auto the app
   picked because the walk is long). "Change" opens the choice; it is kept on this device. */
const REACH_BY = { cycle: "by cycle", auto: "by auto", bike: "by bike", car: "by car" };
const REACH_OPTS = [["", "App picks"], ["walk", "Walk"], ["cycle", "Cycle"], ["auto", "Auto"], ["bike", "Bike"], ["car", "Car or drop"]];
const reachPref = () => localStorage.getItem("reach") || "";
function reachLine(r, min, m, to) {
  const how = r?.how || "walk", far = m ? ` (${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`}${r?.fare ? `, about ${rupees(r.fare)}` : ""})` : "";
  const txt = how === "walk" ? `Walk about ${plural(min, "minute")}${far} to ${to}.`
    : how === "cycle" ? `Cycle about ${plural(min, "minute")}${far} to ${to}.`
    : how === "auto" ? `Auto about ${plural(min, "minute")}${far} to ${to}.${reachPref() ? "" : " A long walk, so we've timed an auto."}`
    : how === "bike" ? `Bike about ${plural(min, "minute")}${far} to ${to}.`
    : `By car about ${plural(min, "minute")}${far} to ${to}.`;
  return `<div class="xfer reach">${IC[how === "walk" ? "walk" : how === "cycle" ? "cycle" : how === "bike" ? "bike" : "car"]}<span>${txt}${r?.jam ? ` <span>Traffic is so slow that walking is quicker.</span>` : ""}${r?.source === "google" ? tip(how === "bike" ? "Ride time from Google Maps, with traffic" : "Drive time from Google Maps, with traffic") : ""}</span><button type="button" class="link t-small-strong reach-change" aria-expanded="false">Change</button></div>`;
}
document.addEventListener("click", (e) => {
  const c = e.target.closest?.(".reach-change"), o = e.target.closest?.(".reach-pick [data-reach]");
  if (c) {
    const open = c.parentElement.nextElementSibling?.classList.contains("reach-pick");
    $$(".reach-pick").forEach((x) => x.remove()); $$(".reach-change").forEach((x) => x.setAttribute("aria-expanded", "false"));
    if (open) return;
    c.setAttribute("aria-expanded", "true");
    c.parentElement.insertAdjacentHTML("afterend", `<div class="reach-pick" role="group" aria-label="Getting to and from the stop"><span class="t-small muted">Getting to and from the stop</span><div class="seg">${REACH_OPTS.map(([v, t]) => `<button type="button" data-reach="${v}" class="${reachPref() === v ? "on" : ""}">${t}</button>`).join("")}</div></div>`);
  } else if (o) {
    localStorage.setItem("reach", o.dataset.reach);
    if (planFT) runPlan(planFT[0], planFT[1]);
  }
});
const modeBest = (lst) => lst?.find((o) => o.tags.includes("Best overall")) || lst?.[0];
function compareLine(c) {
  const b = c?.bus, m = c?.metro;
  if (!b || !m) return "";
  const win = { bus: [], metro: [] };
  const dt = m.minutes - b.minutes;
  if (Math.abs(dt) > 3) win[dt > 0 ? "bus" : "metro"].push(`arrives ${Math.abs(dt)} min sooner`);     // door to door
  if (b.fare != null && m.fare != null && Math.abs(m.fare - b.fare) >= 1) win[m.fare > b.fare ? "bus" : "metro"].push(`${rupees(Math.abs(m.fare - b.fare))} cheaper`);
  if (Math.abs(b.crowd - m.crowd) >= 10) win[b.crowd < m.crowd ? "bus" : "metro"].push("less crowded");
  const say = (k, label) => win[k].length ? `<span>${label}: ${win[k].length > 1 ? `${win[k].slice(0, -1).join(", ")} and ${win[k].at(-1)}` : win[k][0]}.</span>` : "";
  const txt = say("bus", "Bus") + say("metro", "Metro");
  return `<p class="t-small compare-line">${txt || "<span>Bus and metro take about the same time and cost.</span>"}<span class="cl-note">Times are on the bus or train; waiting and walking are on each trip.</span></p>`;
}
function planSwitch(p) {
  const c = p.compare || {};
  const seg = (m, label, icon) => {
    const x = c[m], bo = modeBest(p.by_mode?.[m]);
    if (x && bo) x.ride = rideMin(bo);
    return `<button type="button" role="tab" class="${planMode === m ? "on" : ""}" aria-selected="${planMode === m}" data-pmode="${m}">
      <span class="ps-top">${icon}<b>${label}</b></span>
      <span class="ps-sub">${x ? `<span class="tnum">${x.ride ?? x.minutes} min</span>${x.fare != null ? `<span class="tnum">${rupees(x.fare)}</span>` : ""}` : `<span>No trip</span>`}</span></button>`;
  };
  return `<div class="plan-switch" role="tablist" aria-label="Compare bus and metro" data-on="${planMode}"><span class="ps-thumb" aria-hidden="true"></span>${seg("bus", "Bus", veh("bus", "ps-veh"))}${seg("metro", "Metro", veh("metro", "ps-veh"))}</div>${compareLine(c)}`;
}
function setPlanMode(m) {
  planMode = m;
  const [path, qs = ""] = location.hash.split("?");             // edited as text, so the rest keeps its exact encoding
  const parts = qs.split("&").filter((x) => x && x !== "mode=metro");
  if (m === "metro") parts.push("mode=metro");
  history.replaceState(null, "", `${path}?${parts.join("&")}`);     // same page: no reload of the form or the map
}
function wirePlanSwitch() {
  $$("[data-pmode]").forEach((b) => (b.onclick = () => chooseMode(b.dataset.pmode)));
}
// the planned feeder, offered as a question before its trips are shown (preview only)
// a feeder at the start takes you to the metro; one at the end takes you on from the station you arrive at
const nF = (o) => o.legs.filter((l) => l.route.feeder).length;
const feederAsk = (o) => {
  const one = (l) => l === o.legs[0]
    ? `<div class="hp-head">${veh("bus", "hp-veh")}<span><b>A feeder bus to ${esc(l.alight)}</b><small>${esc(l.route.number)}, from ${esc(l.board)}</small></span></div>
    <p class="hp-next"><b class="tnum">${l.wait ? `In ${l.wait} min` : "Due now"}</b><span>Every ${l.every} min · ${l.minutes} min to the station</span></p>`
    : `<div class="hp-head">${veh("bus", "hp-veh")}<span><b>When you arrive, a feeder bus from ${esc(l.board)}</b><small>${esc(l.route.number)}, to ${esc(l.alight)}</small></span></div>
    <p class="hp-next"><b class="tnum">${clock(toMin(l.depart))}</b><span>Every ${l.every} min · ${l.minutes} min ride</span></p>`;
  return `<div class="card fd-ask" role="region" aria-label="Suggestion"><p class="fd-tag t-caption">Suggestion</p>
    ${o.legs.filter((l) => l.route.feeder).map(one).join("")}
    <p class="t-small muted">You reach ${esc(lastPlan?.destination || "there")} about ${clock(toMin(o.arrive))}.</p>
    <button type="button" class="btn secondary" id="fd-yes">See this trip</button>
    <p class="hp-credit">${nF(o) > 1 ? "Planned timetable: these buses don't run yet." : "Planned timetable: this bus doesn't run yet."}</p></div>`; };
function renderPlan(p, from, to) {
  const res = $("#results");
  lastPlan = p; planFT = [from, to];
  if (p.by_mode) p.options = p.by_mode[planMode] || [];
  // preview: the planned feeder is offered first; its trips join the list once the rider says yes
  const isF = (o) => o.time_source === "feeder";
  // the suggestion: the quickest trip with the most feeder legs (a feeder at both ends beats one)
  const pickF = () => p.options.filter(isF).sort((x, y) => nF(y) - nF(x) || x.minutes - y.minutes)[0];
  const feed = planMode === "metro" && !feederYes && pickF();
  if (feed) p.options = p.options.filter((o) => !isF(o));
  else if (feederYes && planMode === "metro") { const f1 = pickF(); p.options = [f1, ...p.options.filter(isF).filter((o) => o !== f1), ...p.options.filter((o) => !isF(o))].filter(Boolean); }   // chosen: the suggested trip first
  const ask = feed ? feederAsk(feed) : "";
  const wireAsk = () => { const y = $("#fd-yes", res); if (y) y.onclick = () => { feederYes = true; renderPlan(p, from, to); res.scrollIntoView({ behavior: "smooth", block: "start" }); }; };
  if (tripLayer && alive(planMap)) { tripShown = -1; placePlanMap(-1); clearRides(tripLayer); planMap.getPane("stops")?.classList.remove("faded"); $("#plan-map-title").textContent = "Tap a stop, a station or any spot"; }
  if (!p.options.length && feed) { res.innerHTML = `${p.by_mode ? planSwitch(p) : ""}${ask}`; wirePlanSwitch(from, to); wireAsk(); return; }
  if (!p.options.length) {
    const other = planMode === "metro" ? "bus" : "metro", alt = p.counts?.[other];
    res.innerHTML = p.walk_m
      ? `<div class="card"><div class="state">${IC.walk}<b class="t-strong">Walk instead</b><p>${esc(p.origin)} and ${esc(p.destination)} are about ${p.walk_m} m apart. It's quicker to walk than to wait for a bus.</p></div></div>`
      : planMode === "metro" && p.metro_walk_m && !p.service?.metro?.closed
      ? `${p.by_mode ? planSwitch(p) : ""}<div class="card"><div class="state">${IC.walk}<b class="t-strong">Walk instead</b><p>${esc(p.origin)} and ${esc(p.destination)} are about ${metres(p.metro_walk_m)} apart, around ${plural(Math.max(1, Math.round(p.metro_walk_m / 1000 * 1.25 / 4.5 * 60)), "minute")} on foot. That's quicker than going into the metro.</p>
        ${p.counts?.bus ? `<button type="button" class="btn secondary" data-pmode="bus">See ${plural(p.counts.bus, "bus trip")}</button>` : ""}</div></div>`
      : planMode === "metro" && p.service?.metro?.closed
      ? `${p.by_mode ? planSwitch(p) : ""}<div class="card"><div class="state">${IC.clock.replace("<svg", '<svg style="stroke:var(--muted)"')}<b class="t-strong">The metro isn't running at ${clock(toMin(p.depart))}</b>
        <p>Trains between these places start at about ${clock(toMin(p.service.metro.opens))}. Plan for the first train, or see the buses.</p>
        <a class="btn primary" style="text-decoration:none" href="#/plan?from=${enc(from)}&to=${enc(to)}&time=${p.service.metro.opens}&day=${p.day}&mode=metro">Plan for ${clock(toMin(p.service.metro.opens))}</a>
        ${alt ? `<button type="button" class="btn secondary" data-pmode="${other}">${`See ${plural(alt, "bus trip")}`}</button>` : ""}</div></div>`
      : `${p.by_mode ? planSwitch(p) : ""}<div class="card"><div class="state">${IC.search.replace("<svg", '<svg style="stroke:var(--muted)"')}<b class="t-strong">${planMode === "metro" ? "No metro trip found" : "No buses found"}</b>
        <p>${planMode === "metro" ? "No metro station is close enough to both ends of this trip, even with a bus to the station." : "We couldn't find a direct bus or a trip with one change between these stops in the October ticket data."}</p>
        ${alt ? `<button type="button" class="btn secondary" data-pmode="${other}">${other === "metro" ? `See ${plural(alt, "metro trip")}` : `See ${plural(alt, "bus trip")}`}</button>` : ""}</div></div>`;
    wirePlanSwitch(from, to);
    return;
  }
  const cards = p.options.map((o, i) => {
    const tags = (o.live ? `<span class="pill live">Live: bus ${o.live.stops_away ? `due in ${plural(o.live.eta, "minute")}` : "at the stop"}</span>` : "") + o.tags.map((t) => `<span class="pill brand${t === "Best overall" ? " top" : ""}">${t === "Fastest" ? "Arrives first" : t}</span>`).join("") + (o.confidence === "low" ? `<span class="pill warn">Limited data</span>` : "")
      + (o.time_source === "estimate" ? `<span class="pill warn">Time estimated</span>` : "")
      + (o.time_source === "feeder" ? `<span class="pill feeder">Planned feeder</span>` : "")
      + (lateOf(o) === "last" ? `<span class="pill warn">Last trains</span>` : lateOf(o) === "near" ? `<span class="pill warn">Late evening</span>` : "")
      + (o.traffic_min >= 2 ? `<span class="pill warn">Traffic +${o.traffic_min} min</span>` : o.traffic_min <= -2 ? `<span class="pill ok">Clear roads −${-o.traffic_min} min</span>` : "");
    const isM = (l) => l.mode === "metro";
    const anyM = o.legs.some(isM);
    const badge = (l) => isM(l) ? lineChip({ name: l.line_name, color: l.color }) : plate(l.route, "sm");
    const chain = o.legs.map(badge).join(`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`);
    const trainEvery = (l) => l.every ? `a train every ${l.every} minutes` : "trains run less often now";
    const often = (l) => isM(l) ? trainEvery(l) : every(l);
    const waitText = (l) => isM(l) ? `Wait about ${plural(l.wait, "minute")} (${trainEvery(l)})`
      : l.wait_source === "live" ? (l.wait ? `Bus due in about ${plural(l.wait, "minute")} (live)` : "Bus at the stop now (live)")
      : l.route.feeder ? (l.wait ? `Feeder in about ${plural(l.wait, "minute")} (${every(l)})` : `Feeder due now (${every(l)})`) : `Wait about ${plural(l.wait, "minute")} (${every(l)})`;
    const where = (l) => isM(l) ? `${esc(l.board)} metro station` : esc(l.board);
    const xfer = (prev, l) => {
      const then = `then wait about ${plural(l.wait, "minute")} (${often(l)})`;
      if (l.route?.feeder && isM(prev)) return `Leave ${esc(prev.alight)} metro station. The feeder stops at the station gate, about ${plural(l.walk_before || 2, "minute")} from the platform, ${then}.`;
      if (prev.route?.feeder && isM(l)) return `The feeder stops at the station gate. Walk in to the platform, about ${plural(l.walk_before || 3, "minute")}, ${then}.`;
      if (isM(prev) && isM(l) && !l.walk_before) return `Change to the ${esc(l.line_name)} at ${esc(l.board)}, towards ${esc(l.towards)}. Walk about 3 minutes between platforms, ${then}.`;
      if (l.walk_before != null) return isM(prev)
        ? `Leave ${esc(prev.alight)} metro station and walk about ${plural(l.walk_before, "minute")}${l.walk_before_m ? ` (${l.walk_before_m} m)` : ""} to ${where(l)}, ${then}.`
        : `Get off at ${esc(prev.alight)} and walk about ${plural(l.walk_before, "minute")}${l.walk_before_m ? ` (${l.walk_before_m} m)` : ""} to ${where(l)}, ${then}.`;
      return prev.alight === l.board ? `Change buses at ${esc(l.board)}. Walk about 3 minutes, ${then}.` : `Get off at ${esc(prev.alight)} and walk to ${esc(l.board)}, about 3 minutes, ${then}.`;
    };
    const lvText = (l) => l.level ? `${l.level.toLowerCase()}${l.seat_chance != null ? `, seat chance ${l.seat_chance}%` : ""}` : l.route.feeder ? "new route, no crowd data yet" : "crowding not known";
    const legs = (o.walk_start ? reachLine(o.reach_start, o.walk_start, o.walk_start_m, where(o.legs[0])) : "")
      + o.legs.map((l, n) => `${n ? `<div class="xfer">${IC.walk}${xfer(o.legs[n - 1], l)}</div>` : ""}
      <div class="leg"><div class="leg-head">${badge(l)}<span><b>${esc(l.board)} to ${esc(l.alight)}</b>
      <small>${n ? "" : `${waitText(l)}, then `}${clock(toMin(l.depart))} to ${clock(toMin(l.arrive))}${isM(l) ? ` · towards ${esc(l.towards)}` : ""} · ${plural(l.stops, isM(l) ? "station" : "stop")}${l.fare != null ? ` · ${rupees(l.fare)}` : ""} · ${lvText(l)}</small></span></div>
      ${stopsList(l.stop_names, l.profile, null, null, l.misplaced || [], l.mode === "metro" ? l.color : null)}</div>`).join("")
      + (o.end_gap_km ? `<div class="xfer">${IC.alert}<span>From ${esc(o.legs[o.legs.length - 1].alight)} it's about ${o.end_gap_km} km to ${esc(p.destination)}. No DTC bus in our data covers that last stretch.</span></div>` : "")
      + (o.walk_end ? reachLine(o.reach_end, o.walk_end, o.walk_end_m, esc(p.destination)) : "") + stopsKey();
    return `<article class="card opt ${o.tags.includes("Best overall") ? "best" : ""} ${i === 0 ? "open" : ""}">
      ${tags ? `<div class="opt-tags">${tags}</div>` : ""}
      <div class="opt-head"><div><p class="t-title tnum">${rideMin(o)} min <span class="ride-on">${rideWord(o)}</span></p><p class="t-small muted">${extraText(o)}</p></div><div class="opt-chain">${chain}</div></div>
      ${seatMeter(o)}
      ${o.live !== undefined ? `<div class="kv live-kv"><span><i class="live-dot"></i>Live</span><b>${o.live
        ? (o.live.stops_away ? `Next ${esc(routeName(o.legs[0].route.number))} is ${plural(o.live.stops_away, "stop")} away, due in about ${plural(o.live.eta, "minute")}` : `A ${esc(routeName(o.legs[0].route.number))} is at the stop now`)
          + (paceText(o.live.behind) ? `<small class="kv-sub">This bus is ${paceText(o.live.behind)}</small>` : "")
        : "No bus seen coming yet"}</b></div>` : ""}
      ${o.live?.plate && !isM(o.legs[0]) && !o.legs[0].route.feeder ? `<div class="live-track"><i class="live-dot" aria-hidden="true"></i><div><b>${o.live.stops_away === 0 ? "This bus is at your stop" : o.live.stops_away <= 6 || o.live.eta <= 12 ? "This bus is arriving at your stop" : "A bus is on its way to your stop"}</b><small>${o.live.stops_away ? `${plural(o.live.stops_away, "stop")} away · about ${o.live.eta} min` : "At the stop now"}</small></div><button type="button" class="btn secondary" data-track="${enc(o.legs[0].route.id)},${enc(o.live.plate)}">${IC.map}<span>Check live route</span></button></div>` : ""}
      ${isM(o.legs[0])
        ? `<div class="kv"><span>Train at ${esc(o.legs[0].board)}</span><b class="tnum">about ${clock(toMin(o.legs[0].depart))}<small class="kv-sub">from the DMRC timetable</small></b></div>`
        : `<div class="kv"><span>${o.legs[0].route.feeder ? "Feeder" : "Bus"} at ${esc(o.legs[0].board)}</span><b class="tnum">${o.legs[0].wait_source === "live" ? "" : "about "}${clock(toMin(o.legs[0].depart))}<small class="kv-sub">${o.legs[0].wait_source === "live" ? "from the live feed" : `${o.legs[0].wait ? `in about ${plural(o.legs[0].wait, "minute")}, ` : ""}${o.legs[0].route.feeder ? "from the planned feeder timetable" : "from the timetable"}`}</small></b></div>`}
      ${o.legs[0].route.feeder ? "" : isM(o.legs[0]) ? takeMe(o.legs[0].shape?.stops?.[0], true, p.origin_point, "btn secondary take-me-row")
        : `<div class="stop-acts">${takeMe(o.legs[0].shape?.stops?.[0], false, p.origin_point, "btn secondary take-me-row")}${stopView(o.legs[0].shape?.stops?.[0], o.legs[0].board)}</div>`}
      ${lateNote(o, p.counts?.bus > 0)}
      ${jamNote(o)}
      <div class="kv"><span>How often it comes</span><b>${often(o.legs[0]).replace(/^a /, "A ").replace(/^few/, "Few").replace(/^timetable/, "Timetable").replace(/^trains/, "Trains")}</b></div>
      <div class="kv"><span>You reach ${esc(o.end_gap_km ? o.legs[o.legs.length - 1].alight : p.destination)}</span><b class="tnum">about ${clock(toMin(o.arrive))}${tip(`${o.legs.every(isM) ? "metro times from the DMRC timetable"
        : o.time_source === "feeder" ? "feeder ride from the plan's timetable, metro from the DMRC timetable"
        : (o.time_source === "eta" ? "bus ride time from Transport Stack ETA" : o.time_source === "eta+gps" ? "bus ride times from Transport Stack ETA, one part from bus GPS" : "Transport Stack ETA didn't answer; bus ride time from bus GPS").replace(/^bus ride/, anyM ? "bus ride" : "ride").replace("; bus ride", anyM ? "; bus ride" : "; ride") + (anyM ? ", metro from the DMRC timetable" : "")}`)}${trafficLine(o)}</b></div>
      ${o.fare != null ? `<div class="kv"><span>Fare per person${anyM ? "" : ", e-ticket"}${o.legs.length > 1 && o.legs.filter((l) => l.fare != null).length > 1 ? `<br><small class="t-caption">${anyM ? "bus e-ticket and metro ticket" : "one ticket per bus"}: ${o.legs.filter((l) => l.fare != null).map((l) => rupees(l.fare)).join(" + ")}</small>` : ""}${o.legs.some((l) => !isM(l)) ? `<br><small class="t-caption">${anyM ? "Buses free for women with a Pink pass" : "Free for women with a Pink pass"}</small>` : ""}</span><b class="tnum">${rupees(o.fare)}</b></div>` : ""}
      ${o.km != null ? `<div class="kv"><span>${anyM ? "Distance" : "Distance by bus"}</span><b class="tnum">${o.km} km</b></div>` : ""}
      <div class="kv"><span>Crowding</span>${pill(o.level)}</div>
      <div class="kv"><span>Chance of a seat when you board</span><b class="tnum">${o.legs[0].route.feeder ? "Not known yet (new route)" : `${o.seat_chance}%`}</b></div>
      <div class="opt-map-slot"></div>
      <div class="opt-actions"><button class="btn quiet t-small-strong opt-toggle" aria-expanded="${i === 0}">${i === 0 ? "Hide stops" : "Show stops"}</button><button type="button" class="btn quiet t-small-strong show-map">Show on map</button></div>
      <div class="legs">${legs}</div></article>`;
  }).join("");
  const curve = p.departure_curve.length && planMode === "bus" ? `<div class="card chart-card"><h3 class="t-heading">Crowding at other times</h3><p class="t-small muted">For the best overall trip, if you leave earlier or later.</p>
    <div class="bars">${p.departure_curve.map((c) => `<button type="button" class="b ${c.offset === 0 ? "now" : ""}" data-m="${toMin(c.depart)}" aria-label="Leave at ${clock(toMin(c.depart))}, ${CROWD[c.level]}" title="${clock(toMin(c.depart))} · ${CROWD[c.level]}"><i style="height:${Math.max(6, c.crowd)}%;background:${c.offset === 0 ? "var(--brand)" : fillOf(c.crowd)}"></i><span>${short(toMin(c.depart))}</span></button>`).join("")}</div>
    <p class="t-small muted bars-read">Tap a time to see how crowded it is.</p>
    <a class="link t-small-strong" href="#/best?from=${enc(from)}&to=${enc(to)}">See the whole day</a></div>` : "";
  res.innerHTML = `<div class="page" style="margin:0">
    ${p.by_mode ? planSwitch(p) : ""}
    ${ask}
    <div id="plan-wx"></div>
    ${planMode === "bus" ? startsHTML(p) : ""}
    ${p.tip && planMode === "bus" ? notice("ok", "A calmer time to leave", esc(p.tip.text), IC.clock) : ""}
    <div class="section-title" style="margin-top:0!important"><h2 class="t-heading">${planMode === "metro" ? `${plural(p.options.length, "metro trip")} to` : `${plural(p.options.length, "way")} to`} ${esc(p.destination)}</h2><span class="t-small muted">${DAYS[p.day]}, ${clock(toMin(p.depart))}</span></div>
    ${p.only_low_data && planMode === "bus" ? notice("warn", "Few tickets on these routes", "Every bus between these stops has thin or unclear ticket data for October, so these times and crowding levels are rough.", IC.alert) : ""}
    <div>${cards}</div>
    ${p.hidden_low_data && planMode === "bus" ? `<p class="t-small muted" style="margin-top:12px">${p.hidden_low_data === 1 ? "1 more route is hidden" : `${p.hidden_low_data} more routes are hidden`}${tip(p.hidden_low_data === 1 ? "1 more route also runs between these stops. It's hidden because its October ticket data is too thin to trust its times." : `${p.hidden_low_data} more routes also run between these stops. They're hidden because their October ticket data is too thin to trust their times.`)}</p>` : ""}${curve}
    ${noticeMore("info", "How these times are worked out", "Ride times come from the Transport Stack ETA Calculator for each bus. If it doesn't answer for a bus in time, that ride is timed from how long buses really took on each stretch, from bus GPS in October 2026. When the live feed shows the next bus, the wait is that bus's real arrival; otherwise it's the average wait from the DTC timetable. Stops a short walk apart count as one place, with the walk added. Crowding comes from October 2026 e-tickets. Fares are what October e-tickets cost for the same ride: the DTC fare less the 10% e-ticket discount." + (planMode === "metro" ? " Metro times and waits come from the DMRC timetable, with 3 minutes to get in to the platform and 2 to get out; metro crowding from DMRC's hourly entries and exits at every station, Sep 2024 to Feb 2025; metro fares are DMRC's fares by distance." : ""))}</div>`;
  $$(".opt + .opt", res).forEach((el) => (el.style.marginTop = "12px"));
  wirePlanSwitch(from, to); wireAsk();
  watchStops(res);
  const wxAt = p.origin_at || RC;                  // rain or heat ahead: said once above the trips
  weatherAt(...wxAt).then((v) => { const el = $("#plan-wx", res); if (v && el && wxAdvice(v)) el.innerHTML = `<div class="notice info wx-note">${IC.sun}<div><p>${wxAdvice(v)}</p></div></div>`; });
  const read = $(".bars-read", res);
  $$(".bars .b", res).forEach((b) => (b.onclick = b.onmouseenter = b.onfocus = () => {
    const c = p.departure_curve.find((x) => toMin(x.depart) === +b.dataset.m);
    if (c && read) read.innerHTML = `<b class="tnum" style="color:var(--ink)">${clock(toMin(c.depart))}</b> · ${CROWD[c.level]} · about ${c.minutes} min`;
  }));
  $$(".opt", res).forEach((card, i) => {
    const tog = $(".opt-toggle", card);
    tog.onclick = (e) => {
      e.stopPropagation();
      const open = card.classList.toggle("open"); tog.textContent = open ? "Hide stops" : "Show stops"; tog.setAttribute("aria-expanded", open);
      if (open) showTripOnMap(p.options[i], i);          // opening a trip's stops shows that trip on the map
    };
    // desktop: tapping a card shows it on the side map; phones move the map only with Show stops / Show on map
    card.onclick = (e) => { if (!narrow() && !e.target.closest("a, button, .leaflet-container")) showTripOnMap(p.options[i], i); };
    $$("[data-track]", card).forEach((b) => (b.onclick = (e) => {      // the bus coming to your stop: its live card on the trip map
      e.stopPropagation();
      const [rid, reg] = b.dataset.track.split(",").map(decodeURIComponent);
      if (tripShown !== i) showTripOnMap(p.options[i], i);
      $("#plan-map")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      if (planMap && alive(planMap)) openBus(planMap, rid, reg, planMap._liveMk?.get(reg) || null);
    }));
    $(".show-map", card).onclick = (e) => { e.stopPropagation(); showTripOnMap(p.options[i], i); $("#plan-map").scrollIntoView({ behavior: "smooth", block: "nearest" }); };
  });
  showTripOnMap(p.options[0], 0);
  const rec = $("#plan-recent"); if (rec) rec.innerHTML = recentHTML();
}

/* ---------- best time ---------- */
async function pageBest(params) {
  view.innerHTML = `<div class="page">
    <div class="page-head"><div><h1 class="t-title">Best time to travel</h1><p class="t-small muted">See how crowded your trip is at every time of day, and when it's calmest.</p></div></div>
    <div class="split"><div class="side"><form class="card form-card" id="best-form" novalidate>${odForm({ prefix: "b" })}
      <p class="t-small-strong label">Day</p><div class="segmented" id="best-day"><button type="button" data-v="weekday">Weekday</button><button type="button" data-v="saturday">Saturday</button><button type="button" data-v="sunday">Sunday or holiday</button></div>
      <button class="btn primary" type="submit">Show the whole day</button></form></div>
      <div id="best-res">${params.get("from") && params.get("to") ? loading : `<div class="card"><div class="state">${IC.clock.replace("<svg", '<svg style="stroke:var(--muted)"')}<b class="t-strong">Choose two stops</b><p>We'll check your trip every half hour from 5:30 am to 11 pm and show when it's calmest.</p></div></div>`}</div></div></div>`;
  let day = params.get("day") || state.day;
  $$("#best-day button").forEach((b) => { b.classList.toggle("on", b.dataset.v === day); b.onclick = () => { day = b.dataset.v; $$("#best-day button").forEach((x) => x.classList.toggle("on", x === b)); }; });
  const [f, t] = await Promise.all([stopByKey(params.get("from")), stopByKey(params.get("to"))]);
  const submit = wireOD("b", { from: f, to: t });
  $("#best-form").onsubmit = async (e) => { e.preventDefault(); const r = await submit(); if (r) location.hash = `#/best?from=${enc(r.from.key)}&to=${enc(r.to.key)}&day=${day}`; };
  if (!f || !t) return;
  try {
    const b = await api(`/api/besttime?from=${enc(f.key)}&to=${enc(t.key)}&day=${day}`);
    const box = $("#best-res");
    if (!b.slots.length) { box.innerHTML = `<div class="card"><div class="state"><b class="t-strong">No buses found</b><p>There's no direct bus or one-change trip between these stops in the ticket data.</p></div></div>`; return; }
    const slotHTML = (s) => `<div class="kv"><span>Leaving at</span><b class="tnum">${clock(toMin(s.depart))}</b></div>
      <div class="kv"><span>Crowding</span>${pill(s.level)}</div>
      <div class="kv"><span>Trip time, including waiting</span><b class="tnum">${s.minutes} min</b></div>
      <div class="kv"><span>Buses</span><b>${s.routes.map((n) => esc(routeName(n))).join(" then ")}</b></div>
      <div class="kv"><span>Chance of a seat</span><b class="tnum">${s.seat_chance}%</b></div>
      ${s.fare != null ? `<div class="kv"><span>Fare per person, e-ticket</span><b class="tnum">${rupees(s.fare)}</b></div>` : ""}`;
    box.innerHTML = `<div class="page" style="margin:0">
      <div class="card list-card"><div class="kv"><span>Trip</span><b style="white-space:normal;text-align:right">${esc(b.origin)} to ${esc(b.destination)}</b></div><div class="kv"><span>Day</span><b>${DAYS[b.day]}</b></div></div>
      <div class="big-best">
        <div class="card chart-card"><p class="t-small-strong muted">Calmest time</p><p class="t-display tnum">${clock(toMin(b.best.depart))}</p><p class="t-small">${pill(b.best.level)}</p></div>
        <div class="card chart-card"><p class="t-small-strong muted">Most crowded</p><p class="t-display tnum">${clock(toMin(b.worst.depart))}</p><p class="t-small">${pill(b.worst.level)}</p></div>
      </div>
      <div class="card chart-card"><h3 class="t-heading">Through the day</h3><p class="t-small muted">Hover over or tap a bar to see that departure.</p>
        <div class="day-bars" id="day-bars">${b.slots.map((s, i) => `<button type="button" data-i="${i}" aria-label="${clock(toMin(s.depart))}, ${CROWD[s.level]}"><i style="height:${Math.max(4, s.crowd)}%;background:${fillOf(s.crowd)}"></i></button>`).join("")}</div>
        <div class="axis t-caption"><span>5:30 am</span><span>11 am</span><span>5 pm</span><span>11 pm</span></div>
        <div class="slot-detail" id="slot-detail"></div></div>
      <a class="btn secondary" href="#/plan?from=${enc(f.key)}&to=${enc(t.key)}">Plan this trip now</a></div>`;
    const pickSlot = (i) => { $$("#day-bars button").forEach((x, j) => x.classList.toggle("sel", i === j)); $("#slot-detail").innerHTML = slotHTML(b.slots[i]); };
    $$("#day-bars button").forEach((x) => { x.onclick = () => pickSlot(+x.dataset.i); x.onmouseenter = x.onfocus = () => pickSlot(+x.dataset.i); });
    pickSlot(b.slots.findIndex((s) => s.depart === b.best.depart));
  } catch (e) { $("#best-res").innerHTML = errorBox(e.message); }
}

/* ---------- crowd now ---------- */
async function pageCrowd() {
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">${state.live ? "Crowd right now" : `Crowd at ${clock(state.minute)}`}</h1><p class="t-small muted" id="crowd-sub"></p></div></div><div id="crowd-body">${loading}</div></div>`;
  try {
    const p = await api(`/api/pulse?${q()}`);
    const slot = Math.floor(state.minute / 30) - 10;
    $("#crowd-sub").textContent = `${state.live ? "Live" : "Planned"} · ${DAYS[state.day]}, ${clock(state.minute)}`;
    $("#crowd-body").innerHTML = `<div class="page" style="margin:0">
      <div class="two-col"><div>
        <div id="crowd-card"><p class="t-small-strong muted">Delhi bus crowd index · <span class="ci-when"></span></p>
        <div class="figure ci-num"></div>
        <p class="figure-sub"><span class="t-small muted ci-line"></span></p>
        <button type="button" class="link t-small-strong ci-back" hidden>Back to ${state.live ? "now" : clock(state.minute)}</button></div>
        <p class="t-small muted" style="margin-top:12px">Tap or drag the line, or use the arrow keys, to see any time of day. To plan for another time, use the time button at the top. ${liveLink()}</p>
      </div><div class="card chart-card">
        <svg id="crowd-chart" class="chart" viewBox="0 0 340 120" preserveAspectRatio="none" role="img" aria-label="Crowd index through the day"></svg>
        <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div>
        <div class="lowhigh t-small"><span>Peak <b class="tnum">${clock(toMin(p.peak_time))}</b></span><span>Tap or drag to see any time</span></div><a class="link t-small-strong" href="#/load">See crowding stretch by stretch on a map</a></div></div>
      <div class="two-col">
        <div><div class="section-title"><h3 class="t-heading">${state.live ? "Busiest buses right now" : `Busiest buses at ${clock(state.minute)}`}</h3></div><div class="card rows">${p.busiest.map((r) => routeRow(r)).join("")}</div></div>
        <div><div class="section-title"><h3 class="t-heading">Better chance of a seat</h3></div><div class="card rows">${p.calmest.map((r) => routeRow(r)).join("")}</div></div>
      </div>
      <div class="section-title"><h3 class="t-heading">Changing fastest</h3><span class="t-small muted">compared with half an hour earlier</span></div>
      <div class="card rows">${p.movers.slice(0, 8).map((r) => routeRow(r, `<span style="color:${r.change > 0 ? "var(--c4)" : "var(--c1)"}">${r.change > 0 ? "Getting busier" : "Getting calmer"}, ${r.change > 0 ? "up" : "down"} ${Math.abs(r.change).toFixed(1)}</span>`)).join("")}</div>
      <p class="t-small muted plates-note"><span class="plate gold xs" aria-hidden="true"><span>717</span></span> Blue strip under the number: AC bus <span class="plate silver xs" aria-hidden="true"><span>534</span></span> No strip: non-AC bus</p></div>`;
    const curve = p.curve.slice(10, 47);
    const card = $("#crowd-card");
    const ch = iChart($("#crowd-chart"), [{ values: curve, color: "var(--brand)", fill: 0.07, marker: true }], { max: 100, index: slot,
      describe: (i) => `<b>${clock((i + 10) * 30)}</b> · ${curve[i]} · ${level(curve[i])}`, onMove: crowdIndexCard(card, p),
      hint: "Delhi bus crowd index through the day. Use the arrow keys to read any time." });
    $(".ci-back", card).onclick = () => ch.reset();
  } catch (e) { $("#crowd-body").innerHTML = errorBox(e.message); }
}

/* ---------- crowding map: one bus route or metro line, coloured by how full each stretch is, at any half hour ---------- */
/* The chosen line's highlight is one layer that slides to the line you tap: it stretches like a drop
   (front edge first, then the back catches up) while its tint turns to the new line's colour, then the page follows. */
function linePick(pick) {
  const thumb = document.createElement("span");
  thumb.className = "lp-thumb"; thumb.setAttribute("aria-hidden", "true"); pick.prepend(thumb);
  const at = (x, w) => ({ transform: `translateX(${x}px)`, width: `${w}px` });
  const place = (a) => { if (!a) return; Object.assign(thumb.style, at(a.offsetLeft, a.offsetWidth)); thumb.style.setProperty("--tc", a.dataset.color); };
  place($("a.on", pick));
  const ro = new ResizeObserver(() => place($("a.on", pick)));
  $$("a", pick).forEach((a) => ro.observe(a));
  pick.addEventListener("click", (e) => {
    const a = e.target.closest("a"), from = $("a.on", pick);
    if (!a || a === from || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    from?.classList.remove("on"); from?.removeAttribute("aria-current"); a.classList.add("on"); a.setAttribute("aria-current", "true");
    const go = () => (location.hash = a.getAttribute("href"));
    thumb.style.setProperty("--tc", a.dataset.color);
    if (!from || matchMedia("(prefers-reduced-motion: reduce)").matches) { place(a); return go(); }
    const x0 = from.offsetLeft, w0 = from.offsetWidth, x1 = a.offsetLeft, w1 = a.offsetWidth, lo = Math.min(x0, x1);
    a.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    const mid = { ...at(lo, Math.max(x0 + w0, x1 + w1) - lo), offset: 0.45 };
    mid.transform += " scaleY(0.84)";
    Object.assign(thumb.style, at(x1, w1));
    thumb.animate([{ ...at(x0, w0), easing: "cubic-bezier(0.5, 0, 0.75, 0)" }, { ...mid, easing: "cubic-bezier(0.23, 1, 0.32, 1)" }, at(x1, w1)], { duration: 460 }).onfinish = go;
  });
}
/* ---------- Crowding map extras: heatmap, load chart, most crowded list ---------- */
let heatRedraw = null;                                          // the open page's heatmap; repainted when the theme changes
document.addEventListener("ss-theme", () => heatRedraw?.());
const busiestCell = (D) => {                                    // by load, not index: the index is capped at 100
  let b = null;
  D.index.forEach((row, t) => row.forEach((v, k) => { if (v != null && D.load[t][k] > 0 && (!b || D.load[t][k] > b.x)) b = { t, k, x: D.load[t][k] }; }));
  return b;
};
/* Stretches down, half hours across; each cell is coloured by the same four levels as the map. */
function drawHeat(cv, D, at) {
  const rows = D.stops.length - 1, cols = D.times.length, W = cv.parentElement.clientWidth || 320, H = Math.max(120, Math.min(240, rows * 5)), r = devicePixelRatio || 1;
  cv.width = Math.round(W * r); cv.height = Math.round(H * r); cv.style.height = `${H}px`;
  const g = cv.getContext("2d"), cw = W / cols, ch = H / rows;
  g.setTransform(r, 0, 0, r, 0, 0);
  D.index.forEach((row, t) => row.forEach((v, k) => { g.fillStyle = css(v == null ? "--line" : FILL[level(v)]); g.fillRect(t * cw, k * ch, Math.ceil(cw), Math.ceil(ch)); }));
  g.fillStyle = css("--ink") || "#000";                        // the time on the slider
  g.fillRect(at * cw + cw / 2 - 1, 0, 2, H);
}
const barNote = (D, i, k, est) => D.mode === "metro" ? `About ${inr(Math.round(D.load[i][k] / 10) * 10)} people on each train.`
  : est ? (D.pct_capacity[i][k] > 200 ? "Over 200% of a full bus, an estimate: the sample is too thin for a number." : `About ${Math.round(D.per_bus[i][k])} people per bus, an estimate. Range ${Math.round(D.per_bus_low[i][k])} to ${Math.round(D.per_bus_high[i][k])}.`)
  : `About ${Math.round(D.load[i][k])} e-ticket riders in the half hour.`;
/* Load along the line at one time: people per train (metro), estimated people per bus (bus, when we can), else e-ticket riders. */
function loadChart(D, i) {
  const est = D.mode === "bus" && D.per_bus && D.per_bus[i].some((x) => x != null);
  const vals = est ? D.per_bus[i] : D.load[i], cap = D.capacity, n = vals.length, W = 600, H = 130, bw = W / n;
  const lim = cap && (est || D.mode === "metro") ? cap * 2 : Infinity;      // a bar never needs to be taller than twice a full vehicle
  const top = Math.max(1, ...vals.filter((x) => x != null).map((x) => Math.min(x, lim)), cap && (est || D.mode === "metro") ? cap * 1.05 : 0);
  const bars = vals.map((v, k) => v == null ? "" : `<rect x="${(k * bw + 0.5).toFixed(1)}" y="${(H - (Math.min(v, lim) / top) * H).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${((Math.min(v, lim) / top) * H).toFixed(1)}" style="fill:${est && D.level_cap[i][k] ? `var(${FILL[D.level_cap[i][k]]})` : fillOf(D.index[i][k])}"><title>${esc(D.stops[k])} to ${esc(D.stops[k + 1])}. ${barNote(D, i, k, est)}</title></rect>`).join("");
  const line = cap && (est || D.mode === "metro") ? `<line x1="0" x2="${W}" y1="${(H - (cap / top) * H).toFixed(1)}" y2="${(H - (cap / top) * H).toFixed(1)}" stroke="var(--ink)" stroke-dasharray="4 4" stroke-width="1" />` : "";
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${D.mode === "metro" ? "People per train" : est ? "Estimated people per bus" : "E-ticket riders"} along the line" class="load-chart-svg" preserveAspectRatio="none">${bars}${line}</svg>
    <p class="t-caption muted">${est ? `Estimate. The dashed line is a full bus, ${cap} people. Bars are coloured by how full that is; the map and heatmap use the crowd index.` : D.mode === "metro" ? "The dashed line is a full train." : "E-ticket riders are a sample, not everyone on the bus."}</p>`;
}
const pctOf = (p) => p > 200 ? "over 200" : p;                // past 200% a bus estimate says "the sample is thin", not a number to quote
const topRow = (e, mode, go) => {
  const word = mode === "bus" ? e.level_cap : e.level, nm = mode === "bus" ? e.number : e.route_or_line[0] + e.route_or_line.slice(1).toLowerCase();
  const at = e.half_hour_start;
  return `<a class="row top-row" href="${go({ id: e.route_or_line, ...(mode === "metro" ? { dir: e.dir } : {}), at })}" style="text-decoration:none;color:inherit"><span class="row-main"><b>${esc(nm)}</b> ${esc(e.from_stop)} to ${esc(e.to_stop)}<br><span class="t-caption muted">${clock(+at.slice(0, 2) * 60 + +at.slice(3))}${word ? ` · ${word}` : ""}${e.pct_capacity != null ? ` · ${pctOf(e.pct_capacity)}% of capacity${mode === "bus" ? ", estimate" : ""}` : ""}</span></span>${chev}</a>`;
};
async function topList(el, mode, go) {
  try {
    const all = await api(`/api/top?mode=${mode}&day=${state.day}&n=20`);
    let n = 10;
    const draw = () => {
      el.innerHTML = `${all.slice(0, n).map((e) => topRow(e, mode, go)).join("")}${all.length > n ? `<button type="button" class="btn-link" id="top-more">Show more</button>` : ""}`;
      $("#top-more")?.addEventListener("click", () => { n = 20; draw(); });
    };
    all.length ? draw() : (el.innerHTML = `<div class="empty-hint">Nothing to show for this day.</div>`);
  } catch (e) { el.innerHTML = `<div class="empty-hint">Couldn't load this list.</div>`; }
}

async function pageLoad(params) {
  const mode = params.get("mode") === "metro" ? "metro" : "bus";
  const go = (o) => `#/load?${new URLSearchParams(mode === "metro" ? { mode, ...o } : o)}`;
  // switching metro lines: keep the picker on screen while the next line loads, so its highlight doesn't flicker
  const keep = mode === "metro" && $(".line-pick") ? { html: $("#load-pick").innerHTML, x: $(".line-pick").scrollLeft } : null;
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">Crowding map</h1><p class="t-small muted">How full each stretch of a bus route or metro line usually is. Drag the slider to change the time of day.</p></div></div>
    ${modeSwitch(mode)}<div id="load-pick">${keep ? keep.html : ""}</div><div id="load-body">${loading}</div></div>`;
  wireModeSwitch("#/load");
  try {
    const [D, lines] = await Promise.all([api(`/api/load?mode=${mode}&id=${enc(params.get("id") || "")}&dir=${enc(params.get("dir") || 0)}&time=${enc(params.get("at") || hhmm(state.minute))}&day=${state.day}`),
      mode === "metro" ? api(`/api/metro/lines?${q()}`) : null]);
    if (mode === "bus") {
      $("#load-pick").innerHTML = `<label class="field"><span class="t-small-strong">Route number</span><span class="input">${IC.search}<input id="load-q" placeholder="For example, 717A, 8 or 534" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search" /></span></label><div class="card rows" id="load-list" hidden></div>`;
      const inp = $("#load-q"), list = $("#load-list"); let t;
      inp.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
        if (!inp.value.trim()) { list.hidden = true; return; }
        const rs = (await api(`/api/routes?q=${enc(inp.value)}&${q()}`)).slice(0, 6);
        list.hidden = false;
        list.innerHTML = rs.length ? rs.map((r) => `<a class="row" href="${go({ id: r.id })}" style="text-decoration:none;color:inherit">${plate(r)}<span class="row-main"><b>${esc(r.origin)} to ${esc(r.towards)}</b></span>${chev}</a>`).join("")
          : `<div class="empty-hint">No route found.</div>`;
      }, 160); };
    } else {
      $("#load-pick").innerHTML = `<nav class="line-pick" aria-label="Metro line">${lines.filter((l) => l.crowding).map((l) => `<a class="${l.key === D.id ? "on" : ""}" href="${go({ id: l.key })}" data-color="${l.color}"${l.key === D.id ? ' aria-current="true"' : ""}><i class="lp-bar" style="--lc:${l.color}"></i>${esc(lineFull(l).replace(/ Line$/, ""))}</a>`).join("")}</nav>
        ${D.directions.length > 1 ? `<div class="segmented dir-switch" role="tablist" aria-label="Direction">${D.directions.map((x, i) => `<button type="button" role="tab" class="${i === D.dir ? "on" : ""}" aria-selected="${i === D.dir}" data-dir="${i}">Towards ${esc(x)}</button>`).join("")}</div>` : ""}`;
      if (keep) $(".line-pick").scrollLeft = keep.x; else $(".line-pick a.on")?.scrollIntoView({ block: "nearest", inline: "center" });   // phones: the chosen line in view
      linePick($(".line-pick"));
      $$("#load-pick [data-dir]").forEach((b) => (b.onclick = () => { location.hash = go({ id: D.id, dir: b.dataset.dir }); }));
    }
    const head = mode === "metro" ? `<i class="lp-bar" style="--lc:${D.color}"></i><b>${esc(lineFull(D))}</b>` : `${plate(D.route)}<b>${esc(D.stops[0])} to ${esc(D.stops.at(-1))}</b>`;
    $("#load-body").innerHTML = `<div class="card chart-card">
        ${mode === "metro" ? `<p class="t-small muted">Airport Express and Aqua Line aren't in the gate data, so they have no crowding estimate.</p>` : ""}
        <p class="load-head t-body">${head}</p>
        ${mode === "metro" && !D.crowding ? notice("info", "Timetable only", "This line isn't in DMRC's station entry and exit data, so we can show its stations and trains but not how full they are.", IC.info) : ""}
        <div class="map-head"><h2 class="t-heading">Crowding at <span id="load-at"></span></h2></div>
        <div class="map" id="load-map" role="region" aria-label="Crowding map"></div>
        <p class="map-read t-small" id="load-read">${READ_HINT}</p>
        <label class="load-time"><span class="t-small-strong">Time of day</span><input type="range" id="load-time" min="0" max="${D.times.length - 1}" step="1" value="${D.now}" /></label>
        <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div>
        <p class="t-small load-sum" id="load-sum"></p>
        ${mapKey()}</div>
      <div class="card chart-card"><h2 class="t-heading">Crowding through the day</h2>
        <p class="t-small" id="heat-sum"></p>
        <div class="heat-wrap"><canvas id="load-heat" role="img" aria-label="Crowding by stretch and time of day. Use the time slider to move through the day."></canvas></div>
        <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div>
        <p class="t-caption muted">Each column is a half hour. Each row is a stretch, from the first stop at the top to the last stop at the bottom. Colours show the crowd index, as on the map. Tap a column to move the slider.</p>
        ${mapKey()}</div>
      <div class="card chart-card"><h2 class="t-heading">${mode === "bus" ? "People on a bus along the route" : "People on a train along the line"}</h2>
        <p class="t-small muted" id="chart-time"></p><div id="load-chart"></div></div>
      <div class="card chart-card"><h2 class="t-heading">Most crowded stretches</h2>
        <p class="t-small muted">The busiest stretch and time of each ${mode === "bus" ? "route" : "line"}, busiest first.</p>
        <div class="rows" id="load-top">${loading}</div></div>
      <div class="card chart-card"><h2 class="t-heading">Download the numbers</h2>
        <p class="t-small muted">Every stretch and half hour, as a CSV file you can open in a spreadsheet.</p>
        <p class="load-dl-row"><a class="load-dl" href="/api/load.csv?mode=${mode}&id=${enc(D.id)}&day=${state.day}" download>${mode === "bus" ? "Download this route as CSV" : "Download this line as CSV"}</a>${mode === "metro" ? ` <a class="load-dl" href="/api/load.csv?mode=metro&day=${state.day}" download>Download all metro lines as CSV</a>` : ""}</p></div>
      <div class="card chart-card"><h2 class="t-heading">${mode === "metro" ? "Stations on the line" : "Bus stops on the route"}</h2>
        <p class="t-small muted">Each stop is coloured by how full the bus or train is to the next one at the time shown.</p>
        ${stopsList(D.stops, D.index[D.now], D.keys, "load-stops")}</div>
      <p class="t-small muted">${mode === "metro"
        ? "Load comes from DMRC's hourly station entries and exits (Sep 2024 to Feb 2025). Each trip is placed on its quickest path, and the riders on a stretch are divided by the trains that hour."
        : "Load comes from October 2026 e-tickets. Each ticket counts on every stretch from the stop where the rider got on to the stop where they got off, in the half hour the bus passes it. E-tickets are a sample of riders, so the numbers show where and when buses fill up, not exact passenger counts."}</p>`;
    const slider = $("#load-time"), at = $("#load-at"), sum = $("#load-sum");
    const m = makeMap($("#load-map"));
    let ride = null;
    if (m) {
      const lay = L.featureGroup().addTo(m);
      // metro: stations wear the metro sign in their lines' colours, as on the other maps
      const mark = mode === "metro" ? (k) => { const c = D.colors[k] || []; return L.divIcon({ className: `mstn${c[1] ? " x" : ""}`, iconSize: null, html: `<span style="--lc:${c[0] || D.color}${c[1] ? `;--lc2:${c[1]}` : ""}">${IC.metro}</span>` }); } : null;
      ride = drawRide(lay, D.shape, D.index[D.now], D.stops, { keys: D.keys, map: m, readout: $("#load-read"), mark });
      fitTo(m, lay);
      fitControl(m, mode === "metro" ? "Show whole line" : "Show whole route", () => fitTo(m, lay));
    }
    const show = (i) => {
      // pick by load, not index: the index is capped at 100, so peak stretches tie
      const v = D.index[i], ld = D.load[i], k = ld.reduce((b, x, j) => (x != null && (b < 0 || x > ld[b]) ? j : b), -1), x = k < 0 ? null : ld[k];
      ride?.recolour(v);
      $("#load-stops").outerHTML = stopsList(D.stops, v, D.keys, "load-stops");
      // the list and the map point at each other
      if (ride) $$("#load-stops .st").forEach((el, j) => { el.onmouseenter = el.onfocus = () => ride.highlight(j, true); el.onmouseleave = el.onblur = () => ride.highlight(j, false); });
      at.textContent = clock(D.times[i]);
      slider.style.setProperty("--p", `${(100 * i) / (D.times.length - 1)}%`);
      slider.setAttribute("aria-valuetext", clock(D.times[i]));
      const pb = mode === "bus" && D.per_bus ? D.per_bus[i][k] : null;
      sum.innerHTML = k < 0 ? "Not running at this time." : `<span>Busiest stretch at ${clock(D.times[i])}</span><br>${stretchText(D.stops[k], D.stops[k + 1], v[k])}<br><span>${mode === "metro"
        ? `About ${inr(Math.round(x / 10) * 10)} people on each train.` : `About ${Math.round(x)} e-ticket riders on this stretch in the half hour.`}</span>${mode === "metro" && D.capacity
        ? `<br><span class="muted">${Math.round((x / D.capacity) * 100)}% of train capacity.</span>`
        : mode === "bus" ? (pb != null ? (D.pct_capacity[i][k] > 200 ? `<br><span>Over 200% of a bus's capacity, an estimate. The sample on this stretch is too thin for a number of people.</span>`
            : `<br><span>About ${Math.round(pb)} people per bus (${D.pct_capacity[i][k]}% of capacity), an estimate.</span><br><span class="muted">Estimate range: ${Math.round(D.per_bus_low[i][k])} to ${Math.round(D.per_bus_high[i][k])} people per bus.</span>`)
          : `<br><span class="muted">Not enough bus data for a capacity estimate.</span>`) : ""}`;
      if (heat) drawHeat(heat, D, i);
      $("#load-chart").innerHTML = loadChart(D, i);
      $("#chart-time").textContent = `At ${clock(D.times[i])}.`;
    };
    const heat = $("#load-heat"), hb = busiestCell(D);
    $("#heat-sum").textContent = hb ? `Busiest at ${clock(D.times[hb.t])} between ${D.stops[hb.k]} and ${D.stops[hb.k + 1]}.` : "No crowding data for this route.";
    heatRedraw = () => { if (heat.isConnected) drawHeat(heat, D, +slider.value); };
    heat.onclick = (e) => {
      const b = heat.getBoundingClientRect(), t = Math.max(0, Math.min(D.times.length - 1, Math.floor(((e.clientX - b.left) / b.width) * D.times.length)));
      const k = Math.max(0, Math.min(D.stops.length - 2, Math.floor(((e.clientY - b.top) / b.height) * (D.stops.length - 1))));
      slider.value = t; show(t);
      ride?.highlight(k, true); setTimeout(() => ride?.highlight(k, false), 1800);
    };
    slider.oninput = () => show(+slider.value);
    show(D.now);
    topList($("#load-top"), mode, go);
  } catch (e) { $("#load-body").innerHTML = errorBox(e.message); }
}

/* ---------- routes ---------- */
/* A metro line is shown the way a metro map shows it: a short stroke in the line's colour, then its name.
   lineChip: the short name ("Violet") beside routes and in trip cards; lineFull: "Violet Line" in headings. */
const lineFull = (l) => (l.name || l.line_name || "").replace("Rapid Metro Gurugram", "Rapid Metro");
const lineChip = (l) => `<span class="mline" style="--lc:${l.color}">${esc(lineFull(l).replace(/ Line$/, ""))}</span>`;
const lineBar = (color) => `<span class="mbar" style="--lc:${color}" aria-hidden="true"></span>`;
const modeSwitch = (mode, base) => `<div class="segmented mode-switch" role="tablist" aria-label="Bus or metro">
  <button type="button" role="tab" class="${mode === "bus" ? "on" : ""}" aria-selected="${mode === "bus"}" data-mode="bus">${IC.bus}Bus</button>
  <button type="button" role="tab" class="${mode === "metro" ? "on" : ""}" aria-selected="${mode === "metro"}" data-mode="metro">${IC.metro}Metro</button></div>`;
function wireModeSwitch(base) {
  $$(".mode-switch [data-mode]").forEach((b) => (b.onclick = () => { location.hash = `${base}${b.dataset.mode === "metro" ? "?mode=metro" : ""}`; }));
}
async function pageRoutes(params) {
  const mode = params.get("mode") === "metro" ? "metro" : "bus";
  if (mode === "metro") return pageMetroLines();
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">Find a route</h1><p class="t-small muted">Type the number on the front of the bus.</p></div></div>
    ${modeSwitch("bus")}
    <label class="field"><span class="t-small-strong">Route number</span><span class="input">${IC.search}<input id="route-q" placeholder="For example, 717A, 8 or 534" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search" value="${esc(params.get("q") || "")}" /></span></label>
    <div class="card rows" id="route-list">${loading}</div></div>`;
  wireModeSwitch("#/routes");
  const inp = $("#route-q"); let t;
  const load = async () => {
    try {
      const rs = await api(`/api/routes?q=${enc(inp.value)}&${q()}`);
      $("#route-list").innerHTML = rs.length ? rs.map((r) => `<a class="row" href="#/route/${enc(r.id)}" style="text-decoration:none;color:inherit">${plate(r)}
        <span class="row-main"><b>${esc(r.origin)} to ${esc(r.towards)}</b><small>${isLongRoute(r.number) ? `${esc(routeName(r.number))} · ` : ""}${plural(r.stops, "stop")}${r.low_data ? " · limited data" : ""}</small></span>
        <span class="row-value">${pill(r.level)}</span>${chev}</a>`).join("")
        : `<div class="empty-hint">No route starts with "${esc(inp.value)}". Check the number on the front of the bus.</div>`;
    } catch (e) { $("#route-list").innerHTML = errorBox(e.message); }
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", `#/routes${inp.value ? `?q=${enc(inp.value)}` : ""}`); load(); }, 160); };
  load();
}

/* ---------- metro ---------- */
const lvName = (lv) => lv ? lv[0].toUpperCase() + lv.slice(1) : "";
const onTrain = (per, full) => per != null ? `about ${inr(Math.round(per / 10) * 10)} on a train for ${inr(full)}` : "no trains at this hour";
const metroRow = (l) => `<a class="row mrow" href="#/metro/${enc(l.key)}" style="text-decoration:none;color:inherit">${lineBar(l.color)}
  <span class="row-main"><b>${esc(lineFull(l))}</b><small class="mrow-ends">${esc(l.ends[0][0].replace(" (Rapid Metro)", ""))} to ${esc(l.ends[0][1].replace(" (Rapid Metro)", ""))}</small><small>${plural(l.stations, "station")}${l.crowding && l.busiest ? ` · busiest ${esc(l.busiest.a)} to ${esc(l.busiest.b)}` : l.crowding ? "" : " · no crowding data"}</small></span>
  <span class="row-value">${l.crowd != null ? pill(lvName(l.level)) : `<small class="muted">${l.crowding ? "not running" : "timetable only"}</small>`}</span>${chev}</a>`;
async function pageMetroLines() {
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">Metro lines</h1><p class="t-small muted">How full trains usually are on each line ${state.live ? "right now" : `at ${clock(state.minute)}`}, on its busiest stretch.</p></div></div>
    ${modeSwitch("metro")}<div class="card rows" id="line-list">${loading}</div>
    <p class="t-small muted">Crowding comes from DMRC's hourly station entries and exits (Sep 2024 to Feb 2025) and where riders travel between stations. The Airport Express and the Aqua Line in Noida are run separately and aren't in that data, so they show their timetable only.</p></div>`;
  wireModeSwitch("#/routes");
  try {
    const ls = await api(`/api/metro/lines?${q()}`);
    $("#line-list").innerHTML = ls.map(metroRow).join("");
  } catch (e) { $("#line-list").innerHTML = errorBox(e.message); }
}
async function pageMetroLine(key, params) {
  view.innerHTML = `<div class="page">${loading}</div>`;
  try {
    const r = await api(`/api/metro/line/${enc(key)}?${q()}`);
    const di = Math.min(+(params.get("dir") || 0), r.directions.length - 1);
    const D = r.directions[di];
    const heat = r.hourly.slice(10, 46), now = Math.floor(state.minute / 30) - 10;
    const names = D.stops.map((x) => x.name), keys = D.stops.map((x) => x.key);
    view.innerHTML = `<div class="page">
      <div class="page-head">${backBtn("#/routes?mode=metro")}<div><p class="crumb">Metro</p></div></div>
      <div class="rd-head m-head">${lineBar(r.line.color)}<div><h1 class="t-heading">${esc(lineFull(r.line))} towards ${esc(D.towards)}</h1>
        <p class="t-small muted">From ${esc(D.origin)} · ${plural(D.stops.length, "station")}${r.every ? ` · a train about every ${r.every} min` : ""}</p></div></div>
      ${r.directions.length > 1 ? `<div class="segmented dir-switch" role="tablist" aria-label="Direction">${r.directions.map((x, i) => `<button type="button" role="tab" class="${i === di ? "on" : ""}" aria-selected="${i === di}" data-dir="${i}">Towards ${esc(x.towards)}</button>`).join("")}</div>` : ""}
      <div class="two-col"><div>
        ${r.line.crowding ? `<p class="t-small-strong muted">Busiest stretch at ${clock(toMin(r.slot))}, ${DAYS[state.day].toLowerCase()}</p>
        <div class="figure">${r.line.level ? crowdFig(lvName(r.line.level)) : `<span class="t-display">–</span>`}</div>
        <p class="figure-sub"><span class="t-small muted">${r.line.busiest ? `${esc(r.line.busiest.a)} to ${esc(r.line.busiest.b)}, ${onTrain(r.line.busiest.per_train, r.line.busiest.full)}` : ""}</span></p>
        <div class="card list-card">
          ${r.best_time ? `<div class="kv"><span>Calmest time</span><b class="tnum">${clock(toMin(r.best_time))} · ${CROWD[level(r.best_crowd)]}</b></div>` : ""}
          ${r.worst_time ? `<div class="kv"><span>Busiest time</span><b class="tnum">${clock(toMin(r.worst_time))} · ${CROWD[level(r.worst_crowd)]}</b></div>` : ""}
          <div class="kv"><span>Train length</span><b class="tnum">${r.line.coaches} coaches, about ${inr(r.line.coaches * 300)} people when full</b></div>
        </div>
        <div class="card chart-card"><h2 class="t-heading">Through the day</h2><p class="t-small muted">How full the busiest stretch of the line usually is. Slide to any time to see the whole line then.</p>
          ${slideHTML("rt-slide", heat.length, now, bands(heat.map(fillOf)))}
          <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div></div>`
        : notice("info", "Timetable only", "This line isn't in DMRC's station entry and exit data, so we can show its stations and trains but not how full they are.", IC.info)}
      </div><div class="card chart-card"><div class="map-head"><h2 class="t-heading">Along the line at <span id="route-at">${clock(toMin(r.slot))}</span></h2><button type="button" class="link t-small-strong" id="route-at-now" hidden>Back to ${state.live ? "now" : clock(state.minute)}</button></div>
        <p class="t-small muted">The line is drawn in its own colour. The list says where trains get fuller, and hovering or tapping a stretch or a station says how full.</p>
        <div class="map" id="route-map" role="region" aria-label="Map of the ${esc(r.line.name)}"></div>
        <p class="map-read t-small" id="route-map-read" aria-live="polite">${READ_HINT}</p>
        ${mapKey()}
        ${stopsList(names, D.segments, keys, "route-stops", [], r.line.color)}</div></div></div>`;
    $$(".dir-switch [data-dir]").forEach((b) => (b.onclick = () => { location.hash = `#/metro/${enc(key)}?dir=${b.dataset.dir}`; }));
    wireSlide("rt-slide", (i) => { const t = clock((i + 10) * 30), lv = level(heat[i]); return [`<b class="tnum cs-time">${t}</b>${crowdFig(lv)}`, `${t}, ${CROWD[lv]}`]; });
    const m = makeMap($("#route-map"));
    if (m) {
      const lay = L.featureGroup().addTo(m);
      const ride = drawRide(lay, D.shape, D.segments, names, { keys, map: m, readout: $("#route-map-read"), lineColor: r.line.color,
        stopInfo: (k) => ({ key: keys[k], name: names[k], lat: D.stops[k].lat, lon: D.stops[k].lon }) });
      fitTo(m, lay);
      fitControl(m, "Show whole line", () => fitTo(m, lay));
      $$("#route-stops .st").forEach((el, k) => { el.onmouseenter = el.onfocus = () => ride.highlight(k, true); el.onmouseleave = el.onblur = () => ride.highlight(k, false); });
      const title = $("#route-at"), back = $("#route-at-now");
      const showAt = (i) => {
        const vals = i == null ? D.segments : D.segments_by_slot[i + 10 - 10];
        ride.recolour(vals);
        $("#route-stops").outerHTML = stopsList(names, vals, keys, "route-stops", [], r.line.color);
        $$("#route-stops .st").forEach((el, k) => { el.onmouseenter = el.onfocus = () => ride.highlight(k, true); el.onmouseleave = el.onblur = () => ride.highlight(k, false); });
        title.textContent = clock(i == null ? toMin(r.slot) : (i + 10) * 30);
        back.hidden = i == null;
      };
      const sl = $("#rt-slide input");
      if (sl) {
        sl.addEventListener("input", () => showAt(+sl.value));
        back.onclick = () => { showAt(null); sl.value = Math.max(0, Math.min(heat.length - 1, now)); sl.oninput(); };
      } else back.onclick = () => showAt(null);
    }
  } catch (e) { view.innerHTML = `<div class="page">${errorBox(e.message)}</div>`; }
}
const trainSvg = (c) => `<svg viewBox="0 0 14 31" aria-hidden="true"><rect x="1" y="1" width="12" height="29" rx="5" fill="${c}"/><rect x="3" y="4" width="8" height="5" rx="1.5" fill="#0f172a" opacity=".75"/><rect x="3" y="13" width="8" height="2.5" rx="1" fill="#0f172a" opacity=".4"/><rect x="3" y="18" width="8" height="2.5" rx="1" fill="#0f172a" opacity=".4"/><rect x="3" y="23" width="8" height="2.5" rx="1" fill="#0f172a" opacity=".4"/></svg>`;
const inMin = (sec) => (sec < 30 ? "Due now" : `In ${Math.ceil(sec / 60)} min`);
/* Next trains at a station, by direction, from the DMRC timetable (DMRC publishes no live train positions, so this says "timetable", never "live").
   Tap a direction: the first train's run, riding the line by the clock like the bus schedule. */
function mountNextTrains(box, key) {
  let data = null, t0 = 0, open = -1, tl = null, timer = 0, poll = 0;
  const left = (sec) => Math.max(0, sec - Math.round((Date.now() - t0) / 1000));
  const stop = () => { clearInterval(timer); clearInterval(poll); tl?.stop(); };
  const times = (t) => {
    const n = t.next.map(left);
    return n.length ? `<b class="tnum">${inMin(n[0])}</b>${n.length > 1 ? `<small>then ${n.slice(1).map((x) => Math.ceil(x / 60)).join(", ")} min</small>` : ""}` : `<small>No more trains today</small>`;
  };
  const draw = () => {
    if (!data.trains.length) { box.innerHTML = `<div class="row-empty">No trains from this station.</div>`; return; }
    box.innerHTML = data.trains.map((t, i) => `<div class="nt${i === open ? " open" : ""}" data-i="${i}">
      <button type="button" class="row mrow nt-row" aria-expanded="${i === open}" ${t.run ? "" : "disabled"}>${lineBar(t.color)}
        <span class="row-main"><b>Towards ${esc(t.towards)}</b><small>${esc(lineFull({ name: t.line_name }))}</small></span>
        <span class="row-value nt-times">${times(t)}</span>${t.run ? chev : ""}</button>
      <div class="nt-run bp-sched"></div></div>`).join("") +
      `<p class="t-caption muted nt-note">${data.weekday ? "From the DMRC timetable, not live train positions." : "From the DMRC weekday timetable, not live positions. Weekend trains may run less often."}</p>`;
    $$(".nt-row", box).forEach((b) => (b.onclick = () => { open = open === +b.parentNode.dataset.i ? -1 : +b.parentNode.dataset.i; tl?.stop(); tl = null; draw(); }));
    if (open >= 0 && data.trains[open]?.run) {
      const t = data.trains[open];
      tl = mountTimeline($(".nt.open .nt-run", box), { icon: trainSvg(t.color), color: t.color, note: "The next train's run, from the timetable", empty: "No train on this stretch now." });
      tl.set(t.run);
    }
  };
  const load = async () => {
    try { data = await api(`/api/metro/board/${enc(key)}`); } catch (e) { if (!data) box.innerHTML = `<div class="row-empty">${esc(e.message)}</div>`; return; }
    t0 = Date.now();
    if (open >= data.trains.length) open = -1;
    draw();
  };
  const tick = () => {
    if (!box.isConnected) return stop();
    if (data) $$(".nt", box).forEach((el) => { const t = data.trains[+el.dataset.i]; if (t) $(".nt-times", el).innerHTML = times(t); });
  };
  load();
  timer = setInterval(tick, 1000);
  poll = setInterval(() => (document.hidden ? 0 : load()), 30000);      // the clock runs it between asks; this moves on to the next train
}
async function pageStation(key) {
  view.innerHTML = `<div class="page">${loading}</div>`;
  try {
    const s = await api(`/api/metro/station/${enc(key)}?${q()}`);
    const place = placeKey(s.lat, s.lon, `${s.name} metro station`);
    const hr = (h) => clock(h * 60);
    view.innerHTML = `<div class="page">
      <div class="page-head">${backBtn("#/stops")}<div><p class="crumb">Metro station</p></div></div>
      <div><h1 class="t-title">${esc(s.name)}</h1><p class="t-small muted">${s.lines.map((l, i) => lineChip({ name: s.line_names[i], color: s.line_colors[i] })).join(" ")}${s.daily ? ` · about ${inr(Math.round(s.daily / 100) * 100)} people enter on a ${DAYS[state.day].toLowerCase()}` : ""}</p>${takeMe([s.lat, s.lon], true, null, "btn secondary take-me-head")}</div>
      <div class="chips-row"><a class="chip" href="#/plan?from=${enc(place)}">Plan a trip from here</a><a class="chip" href="#/plan?to=${enc(place)}">Plan a trip to here</a></div>
      <div class="two-col"><div>
        ${s.entries ? `<div class="card list-card">
          <div class="kv"><span>Most people enter</span><b class="tnum">${hr(s.busiest_entry_hour)} to ${hr(s.busiest_entry_hour + 1)}</b></div>
          <div class="kv"><span>Most people leave</span><b class="tnum">${hr(s.busiest_exit_hour)} to ${hr(s.busiest_exit_hour + 1)}</b></div></div>
        <div class="card chart-card"><h2 class="t-heading">Through the day</h2><p class="t-small muted">Slide to see how many people enter and leave each hour, on a typical ${DAYS[state.day].toLowerCase()}.</p>
          ${slideHTML("st-slide", 19, Math.floor(state.minute / 60) - 5, bands(stnBusy(s).map((b) => `var(${FILL[LEVELS[b]]})`)))}
          <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div></div>` : ""}
        <div class="card map-card"><div class="map-head"><span class="t-small-strong">Where it is</span><a class="link t-small-strong" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lon}#map=17/${s.lat}/${s.lon}">Open in full map</a></div>
          <div class="map map-sm" id="stop-map" role="region" aria-label="Map around ${esc(s.name)}"></div></div>
      </div><div>
        <div class="section-title" style="margin-top:0!important"><h2 class="t-heading">Next trains</h2><span class="t-small muted">Timetable</span></div>
        <div class="card rows" id="next-trains"><div class="row-empty">Loading…</div></div>
        <div class="section-title"><h2 class="t-heading">Trains from here</h2><span class="t-small muted">${clock(toMin(s.slot))}</span></div>
        <div class="card rows">${s.trains.map((t) => `<a class="row mrow" href="#/metro/${enc(t.line)}" style="text-decoration:none;color:inherit">${lineBar(t.color)}
          <span class="row-main"><b>${esc(lineFull({ name: t.line_name }))} towards ${esc(t.towards)}</b><small>Next: ${esc(t.next)}${t.every ? ` · every ${t.every} min` : ""}${t.per_train != null ? ` · ${onTrain(t.per_train, t.full)}` : ""}</small></span>
          <span class="row-value">${t.crowd != null ? pill(lvName(t.level)) : ""}</span>${chev}</a>`).join("")}</div>
        ${s.bus_stops.length ? `<div class="section-title"><h2 class="t-heading">Bus stops nearby</h2></div>
        <div class="card rows">${s.bus_stops.map((b) => `<a class="row" href="#/stop/${enc(b.key)}" style="text-decoration:none;color:inherit"><span class="pin">${IC.pin}</span>
          <span class="row-main"><b>${esc(b.name)}</b><small>${b.walk_m} m away · ${plural(b.routes, "route")}</small></span>${chev}</a>`).join("")}</div>` : ""}
      </div></div></div>`;
    if (s.entries) {
      const en = s.entries.slice(5, 24), ex = s.exits.slice(5, 24);
      const busy = stnBusy(s);
      wireSlide("st-slide", (i) => { const w = BUSY[busy[i]], t = `${hr(i + 5)} to ${hr(i + 6)}`;
        return [`<b class="tnum cs-time">${t}</b><span class="cs-word lv-${LEVELS[busy[i]]}">${w}</span><small class="cs-sub">${inr(en[i])} in · ${inr(ex[i])} out</small>`, `${t}, ${w}`]; });
    }
    mountNextTrains($("#next-trains"), key);
    const m = makeMap($("#stop-map"), { center: [s.lat, s.lon], zoom: 15.5 });
    if (m) {
      stopsLayer(m).catch(() => {}); stationsLayer(m).catch(() => {});
      L.marker([s.lat, s.lon], { icon: vehPin("metro"), keyboard: false, zIndexOffset: 1000 }).bindTooltip(esc(s.name), { permanent: true, direction: "top", className: "map-label" }).addTo(m);
      spin3d();
      fitControl(m, "Back to this station", () => m.setView([s.lat, s.lon], 15.5));
    }
  } catch (e) { view.innerHTML = `<div class="page">${errorBox(e.message)}</div>`; }
}

async function pageRoute(id) {
  view.innerHTML = `<div class="page">${loading}</div>`;
  try {
    const r = await api(`/api/route/${enc(id)}?${q()}`);
    const heat = r.hourly.slice(10, 46), now = Math.floor(state.minute / 30) - 10;
    const dir = r.route.direction === "UP" ? "up" : r.route.direction === "DOWN" ? "down" : "";
    view.innerHTML = `<div class="page">
      <div class="page-head">${backBtn("#/routes")}<div><p class="crumb">Route ${esc(r.route.number)} ${dir}</p></div></div>
      <div class="rd-head">${plate(r.route, "lg")}<div><h1 class="t-heading">Towards ${esc(r.route.towards)}${hallmark(r.route)}</h1>
        <p class="t-small muted">From ${esc(r.stops[0].name)} · ${plural(r.stops.length, "stop")}</p></div></div>
      <div class="two-col"><div>
        <p class="t-small-strong muted">Crowding at ${clock(toMin(r.slot))}, ${DAYS[state.day].toLowerCase()}</p>
        <div class="figure">${crowdFig(r.level)}</div>
        <div class="card list-card">
          <div class="kv"><span>Calmest time</span><b class="tnum">${clock(toMin(r.best_time))} · ${CROWD[level(r.best_crowd)]}</b></div>
          <div class="kv"><span>Busiest time</span><b class="tnum">${clock(toMin(r.worst_time))} · ${CROWD[level(r.worst_crowd)]}</b></div>
          ${r.median_fare ? `<div class="kv"><span>Typical e-ticket fare</span><b class="tnum">₹${Number(r.median_fare).toFixed(2)}</b></div>` : ""}
          <div class="kv"><span>Tickets that agree with the stop order</span><b class="tnum">${(r.order_confidence * 100).toFixed(1)}%</b></div>
        </div>
        <div class="card chart-card"><h2 class="t-heading">Through the day</h2><p class="t-small muted">How full this route usually is. Slide to any time to see the whole route then.</p>
          ${slideHTML("rt-slide", heat.length, now, bands(heat.map(fillOf)))}
          <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div></div>
        ${r.route.low_data ? notice("warn", "Limited data", "This route had fewer than 600 e-tickets in October, so its crowding is less certain.", IC.alert) : ""}
      </div><div class="card chart-card"><div class="map-head"><h2 class="t-heading">Along the route at <span id="route-at">${clock(toMin(r.slot))}</span></h2><button type="button" class="link t-small-strong" id="route-at-now" hidden>Back to ${state.live ? "now" : clock(state.minute)}</button></div>
        ${r.live ? `<p class="t-small live-line"><i class="live-dot"></i>${r.live.length ? `${r.live.length} ${r.live.length === 1 ? "bus" : "buses"} on this route right now, shown on the map` : "No buses on this route in the live feed right now"}</p>` : ""}
        <p class="t-small muted">The line is coloured by how full the bus usually is on each stretch. Hover or tap a stretch or a stop for details, or slide "Through the day" to see the route at another time.</p>
        <div class="map" id="route-map" role="region" aria-label="Map of route ${esc(r.route.number)}"></div>
        <p class="map-read t-small" id="route-map-read" aria-live="polite">${READ_HINT}</p>
        ${mapKey(r.shape.approx ? `<span class="muted">Path approximate: straight between stops</span>` : "")}
        ${stopsList(r.stops.map((x) => x.name), r.segments, r.stops.map((x) => x.key), "route-stops", r.stops.flatMap((x, i) => x.misplaced ? [i] : []))}</div></div></div>`;
    wireSlide("rt-slide", (i) => { const t = clock((i + 10) * 30), lv = level(heat[i]); return [`<b class="tnum cs-time">${t}</b>${crowdFig(lv)}`, `${t}, ${CROWD[lv]}`]; });
    const m = makeMap($("#route-map"));
    if (m) {
      const lay = L.featureGroup().addTo(m);
      const ride = drawRide(lay, r.shape, r.segments, r.stops.map((x) => x.name), { keys: r.stops.map((x) => x.key), map: m, readout: $("#route-map-read") });
      fitTo(m, lay);
      fitControl(m, "Show whole route", () => fitTo(m, lay));
      if (r.live?.length) {                // buses on this route right now, from the live feed
        r.live.forEach((b) => L.marker([b.lat, b.lon], { icon: liveBusIcon(b), keyboard: false, zIndexOffset: 900 })
          .bindTooltip(`Bus ${esc(b.plate)}, at ${esc(r.stops[b.at].name)}<br><span class="muted">seen ${b.age < 60 ? `${b.age} s` : `${Math.round(b.age / 60)} min`} ago${paceText(b.behind) ? `, ${paceText(b.behind)}` : ""}</span>`, { direction: "top", offset: [0, -12] }).on("click", (e) => openBus(m, r.route.id, b.plate, e.target)).addTo(m));   // a card with this bus's stops ahead
      }
      // the list and the map point at each other
      $$("#route-stops .st").forEach((el, k) => { el.onmouseenter = el.onfocus = () => ride.highlight(k, true); el.onmouseleave = el.onblur = () => ride.highlight(k, false); });
      // sliding "Through the day" shows the route at that time (the app's time stays)
      const title = $("#route-at"), back = $("#route-at-now");
      const showAt = (i) => {
        const vals = i == null ? r.segments : r.segments_by_slot[i];
        ride.recolour(vals);
        $("#route-stops").outerHTML = stopsList(r.stops.map((x) => x.name), vals, r.stops.map((x) => x.key), "route-stops", r.stops.flatMap((x, i) => x.misplaced ? [i] : []));
        $$("#route-stops .st").forEach((el, k) => { el.onmouseenter = el.onfocus = () => ride.highlight(k, true); el.onmouseleave = el.onblur = () => ride.highlight(k, false); });
        title.textContent = clock(i == null ? toMin(r.slot) : (i + 10) * 30);
        back.hidden = i == null;
      };
      const sl = $("#rt-slide input");
      if (sl) {
        sl.addEventListener("input", () => showAt(+sl.value));
        back.onclick = () => { showAt(null); sl.value = Math.max(0, Math.min(heat.length - 1, now)); sl.oninput(); };
      } else back.onclick = () => showAt(null);
    }
  } catch (e) { view.innerHTML = `<div class="page">${errorBox(e.message)}</div>`; }
}

/* ---------- stops ---------- */
async function pageStops() {
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">Stops and stations</h1><p class="t-small muted">Find a bus stop or a metro station to see what calls there and how full it is.</p></div></div>
    <label class="field"><span class="t-small-strong">Stop name</span><span class="input">${IC.search}<input id="stop-q" placeholder="For example, Dhaula Kuan or Rajiv Chowk" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="search" /></span></label>
    <div class="section-title"><h2 class="t-heading" id="stops-title">Busiest stops</h2></div>
    <div class="card rows" id="stop-list">${loading}</div></div>`;
  const inp = $("#stop-q"); let t;
  const load = async () => {
    try {
      const typed = inp.value.trim();
      const [rs, ms] = await Promise.all([api(`/api/stops?q=${enc(inp.value)}&limit=20`), api(`/api/metro/stations?q=${enc(inp.value)}&limit=${typed ? 6 : 4}`).catch(() => [])]);
      $("#stops-title").textContent = typed ? "Matching stops and stations" : "Busiest stops and stations";
      const mrows = ms.map((s) => `<a class="row" href="#/station/${enc(s.key)}" style="text-decoration:none;color:inherit"><span class="pin metro">${IC.metro}</span>
        <span class="row-main"><b>${esc(s.name)}</b><small>Metro · ${s.line_names.map(esc).join(", ")}</small></span>${chev}</a>`).join("");
      const brows = rs.map((s) => `<a class="row" href="#/stop/${enc(s.key)}" style="text-decoration:none;color:inherit"><span class="pin">${IC.pin}</span>
        <span class="row-main"><b>${esc(s.name)}</b><small>${plural(s.routes, "route")}</small></span>${chev}</a>`).join("");
      $("#stop-list").innerHTML = mrows + brows || `<div class="empty-hint">No stop or station by that name. Try part of it, such as "Saket".</div>`;
    } catch (e) { $("#stop-list").innerHTML = errorBox(e.message); }
  };
  inp.oninput = () => { clearTimeout(t); t = setTimeout(load, 160); };
  load();
}

async function pageStop(key) {
  view.innerHTML = `<div class="page">${loading}</div>`;
  try {
    const s = await api(`/api/stop/${enc(key)}?${q()}`);
    const heat = s.hourly.slice(10, 46), now = Math.floor(state.minute / 30) - 10;
    view.innerHTML = `<div class="page">
      <div class="page-head">${backBtn("#/stops")}<div><p class="crumb">Stop</p></div></div>
      <div><h1 class="t-title">${esc(s.name)}</h1><p class="t-small muted">${plural(s.route_count, "route direction")}</p>${s.lat != null ? takeMe([s.lat, s.lon], false, null, "btn secondary take-me-head") : ""}</div>
      <div class="chips-row"><a class="chip" href="#/plan?from=${enc(s.key)}">Plan a trip from here</a><a class="chip" href="#/plan?to=${enc(s.key)}">Plan a trip to here</a></div>
      <div class="two-col"><div>
        <div class="card list-card"><div class="kv"><span>Buses usually calmest here</span><b class="tnum">${clock(toMin(s.best_time))}</b></div><div class="kv"><span>Buses usually busiest here</span><b class="tnum">${clock(toMin(s.worst_time))}</b></div></div>
        <div class="card chart-card"><h2 class="t-heading">Through the day</h2><p class="t-small muted">How full buses leaving this stop usually are. Slide to any time.</p>
          ${slideHTML("stop-slide", heat.length, now, bands(heat.map(fillOf)))}
          <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div></div>
        ${s.lat != null ? `<div class="card map-card"><div class="map-head"><span class="t-small-strong">Where it is</span><a class="link t-small-strong" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lon}#map=17/${s.lat}/${s.lon}">Open in full map</a></div>
          <div class="map map-sm" id="stop-map" role="region" aria-label="Map around ${esc(s.name)}"></div>
          <p class="t-caption muted map-hint">Tap a nearby stop to see its buses or plan a trip from it.</p></div>` : ""}
      </div><div>
        <div class="section-title" style="margin-top:0!important"><h2 class="t-heading">Buses at this stop</h2><span class="t-small muted">${clock(toMin(s.slot))}</span></div>
        <div class="card rows">${s.routes.map((r) => routeRow(r, r.terminus ? "Ends here" : `${r.ac ? "AC" : "Non-AC"} · ${plural(r.stops_left, "more stop")}`)).join("")}</div>
      </div></div></div>`;
    wireSlide("stop-slide", (i) => { const t = clock((i + 10) * 30), lv = level(heat[i]); return [`<b class="tnum cs-time">${t}</b>${crowdFig(lv)}`, `${t}, ${CROWD[lv]}`]; });
    const m = s.lat != null && makeMap($("#stop-map"), { center: [s.lat, s.lon], zoom: 15.5 });
    if (m) {
      stopsLayer(m).catch(() => {}); stationsLayer(m).catch(() => {});
      L.marker([s.lat, s.lon], { icon: vehPin("bus"), keyboard: false, zIndexOffset: 1000 }).bindTooltip(esc(s.name), { permanent: true, direction: "top", className: "map-label" })
        .on("click", (e) => openCard(m, stopPopup({ key: s.key, name: s.name, routes: s.route_count, lat: s.lat, lon: s.lon }), e.target)).addTo(m);
      spin3d();
      fitControl(m, "Back to this stop", () => m.setView([s.lat, s.lon], 15.5));
    }
  } catch (e) { view.innerHTML = `<div class="page">${errorBox(e.message)}</div>`; }
}

/* ---------- feeder bus plan (for planners) ---------- */
const FEED_COLORS = ["#1F7A8C", "#C2410C", "#7C3AED", "#15803D", "#B45309", "#0E7490", "#BE185D", "#4D7C0F", "#1D4ED8", "#9F1239"];
/* ---------- feeder buses near you (feeder site): each planned bus where its timetable puts it now ---------- */
async function pageNear() {
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">Feeder buses near you</h1>
    <p class="t-small muted">Where each feeder bus is right now, and the next one at your nearest stop.</p></div></div>
    <div class="card chart-card"><div class="map" id="near-map" role="region" aria-label="Map of feeder buses near you"></div>
      <p class="t-small muted" id="near-note" aria-live="polite">Finding where you are…</p></div>
    <div id="near-list">${loading}</div>
    <p class="hp-credit">Positions on the plan's timetable: these buses don't run yet.</p></div>`;
  const m = makeMap($("#near-map"), { zoom: 14 });
  if (!m) return;
  let at = [28.632896, 77.219574], here = true;              // no location: around Rajiv Chowk
  try { const c = inDelhiOnly(await whereAmI()); at = [c.latitude, c.longitude]; } catch { here = false; }
  if (!alive(m)) return;
  L.marker(at, { icon: dotIcon("me"), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(m);
  const lines = L.featureGroup().addTo(m), buses = L.layerGroup().addTo(m);
  let first = true, morning = null;                     // morning: when the "weekday morning" view began (its clock runs from 9 am)
  const load = async () => {
    const t = morning ? `&at=${(540 + (Date.now() - morning) / 60000).toFixed(2)}` : "";
    const d = await api(`/api/feeder/near?lat=${at[0].toFixed(3)}&lon=${at[1].toFixed(3)}${t}`).catch(() => null);   // ~100 m is plenty, and no closer
    if (!alive(m)) return;
    if (!d) { $("#near-list").innerHTML = `<div class="card"><div class="state"><b class="t-strong">Couldn't load the feeder buses</b><p>Check your connection and try again.</p></div></div>`; return; }
    const now = toMin(d.now), near = d.routes[0]?.km <= 1;
    $("#near-note").textContent = `${here ? "" : "Location is off, so this shows the buses around Rajiv Chowk. "}${near ? `${plural(d.routes.length, "feeder route")} within 1 km.` : "No feeder stop within 1 km. The nearest routes:"} ${morning ? `A weekday morning, ${clock(now)}.` : d.running ? `Updated ${clock(now)}.` : "Feeders run 6 am to 10 pm."}`;
    if (!d.running && !morning) { const b = document.createElement("button"); b.type = "button"; b.className = "link t-small-strong near-morning"; b.textContent = "Show a weekday morning";
      b.onclick = () => { morning = Date.now(); load(); }; $("#near-note").append(" ", b); }
    if (first) {                                          // the routes once; the buses on every update
      d.routes.forEach((r) => {
        L.polyline(r.line, { color: css("--brand"), tone: "--brand", weight: 3, opacity: 0.75, interactive: false }).addTo(lines);
        L.polyline(r.line_back, { color: css("--brand"), tone: "--brand", weight: 2, opacity: 0.5, dashArray: "4 6", interactive: false }).addTo(lines);
        L.marker([r.stop.lat, r.stop.lon], { icon: dotIcon("bg"), keyboard: false }).bindTooltip(`Feeder stop ${r.stop.n}, ${esc(r.route)}`, { direction: "top" }).addTo(lines);
      });
      m.fitBounds(L.latLngBounds([at, ...d.routes.map((r) => [r.stop.lat, r.stop.lon])]).pad(0.4), { maxZoom: 16 });
      first = false;
    }
    buses.clearLayers();
    d.routes.forEach((r) => r.buses.forEach((b) => L.marker([b.lat, b.lon], { icon: L.divIcon({ className: "bus-live", iconSize: null, html: IC.bus }), keyboard: false, zIndexOffset: 800 })
      .bindTooltip(`${esc(r.route)} to ${esc(b.to)}`, { direction: "top", offset: [0, -12] }).addTo(buses)));
    const when = (w) => w == null ? "" : w > 60 ? `at ${clock(now + w)}` : w > 0 ? `in ${w} min` : "due now";
    $("#near-list").innerHTML = d.routes.map((r, i) => `<button type="button" class="card near-row" data-i="${i}">
      <div class="hp-head">${veh("bus", "hp-veh")}<span><b>${esc(r.route)} to ${esc(r.station)} metro</b><small>Feeder stop ${r.stop.n}, ${metres(r.km * 1000)} from you · ${r.buses.length} ${r.buses.length === 1 ? "bus" : "buses"} on the road</small></span></div>
      <p class="hp-next"><b class="tnum">${when(r.to_station.wait).replace(/^./, (c) => c.toUpperCase())}</b><span>to ${esc(r.station)} metro · every ${r.to_station.every} min${r.from_station.wait != null ? ` · towards ${esc(r.towards)} ${when(r.from_station.wait)}` : ""}</span></p></button>`).join("");
    $$(".near-row").forEach((el) => (el.onclick = () => { const r = d.routes[+el.dataset.i]; m.fitBounds(L.latLngBounds([...r.line, ...r.line_back]).pad(0.1)); $("#near-map").scrollIntoView({ behavior: "smooth", block: "nearest" }); }));
  };
  await load();
  const t = setInterval(() => (alive(m) ? load() : clearInterval(t)), 10000);
}
async function pagePlanner(params) {
  view.innerHTML = `<div class="page">${loading}</div>`;
  try {
    const f = await api("/api/feeder"), S = f.summary, R = f.rules;
    const colorOf = {}; [...new Set(f.routes.map((r) => r.station_id))].forEach((id, i) => (colorOf[id] = FEED_COLORS[i % FEED_COLORS.length]));
    const ok = (b) => b ? `<span class="ok-tick" aria-label="Meets the rule">✓</span>` : `<span class="no-tick" aria-label="Fails the rule">✗</span>`;
    const wideShare = Math.round(100 * S.road_km_wide_enough / S.road_km_checked);
    const feasible = f.stations.filter((x) => x.feasible), served = new Set(f.routes.map((r) => r.station_id));
    view.innerHTML = `<div class="page planner">
      <div class="page-head"><div><p class="crumb">For planners</p><h1 class="t-title">Metro feeder bus plan</h1>
        <p class="t-small muted">${inr(S.buses)} electric buses on ${S.routes} routes from ${S.stations} metro stations, where many metro riders live beyond a DEVi stop. Every route is under ${R.max_km_each_way} km each way, on roads wider than ${R.min_side_m} m on each side, timed with real bus speeds at rush hour.</p></div></div>
      <div class="chips-row"><a class="chip" href="/api/feeder/gtfs" download>Download the plan as GTFS</a><a class="chip" href="/api/feeder" target="_blank" rel="noopener">Plan as JSON (API)</a></div>
      <div class="kpis">
        <div class="card kpi"><b class="tnum">${inr(S.buses)}</b><span>electric buses, 9 m</span></div>
        <div class="card kpi"><b class="tnum">${S.routes}</b><span>routes from ${S.stations} stations</span></div>
        <div class="card kpi"><b class="tnum">${inr(S.buildings_newly_served)}</b><span>buildings newly within ${R.walk_m} m of a stop</span></div>
        <div class="card kpi"><b class="tnum">${S.all_rules_met ? "All" : "Not all"}</b><span>routes meet every rule</span></div>
      </div>
      <div class="card pv-hero"><div><h2 class="t-heading">What riders would see</h2>
        <p class="t-small muted">Open the app as someone at a feeder stop in Paschim Vihar, 4 km from the metro: the next feeder in minutes, its ride to Janak Puri West, and the metro trip it joins. On the plan's timetable: these buses don't run yet.</p></div>
        <div class="pv-acts"><button type="button" class="btn primary" data-try="F-108-3">See it in the app</button><a class="btn secondary" href="#/near">Feeder buses near me</a></div></div>
      <div class="section-title"><h2 class="t-heading">By station</h2><span class="t-small muted">tap one to see only its feeders</span></div>
      <div class="chips-row fst" id="fstations" role="group" aria-label="Choose a station"><button type="button" class="chip on" data-st="">All ${S.stations} stations</button>${[...served].map((id) => { const r = f.routes.find((x) => x.station_id === id), n = f.routes.filter((x) => x.station_id === id).length;
        return `<button type="button" class="chip" data-st="${id}"><i class="fdot" style="background:${colorOf[id]}"></i>${esc(r.station)} <span class="muted">${n}</span></button>`; }).join("")}</div>
      <div class="two-col planner-cols"><div>
        <div class="card chart-card"><h2 class="t-heading">The routes</h2><p class="t-small muted">Each colour is one station's feeders; the dashed line is the way back where it takes other roads. Tap a route for its details.</p>
          <div class="map" id="feeder-map" role="region" aria-label="Map of the feeder routes"></div>
          <div class="feeder-pick t-small" id="feeder-pick" aria-live="polite">Tap a route on the map or in the table.</div></div>
        <div class="card chart-card"><h2 class="t-heading">What each extra bus buys</h2><p class="t-small muted">Buildings newly within ${R.walk_m} m of a feeder stop, as routes are added. Past the bend, buses do more good making routes more frequent than opening new ones.</p>
          <svg id="feeder-curve" class="chart" viewBox="0 0 340 120" preserveAspectRatio="none" role="img" aria-label="Buildings newly served against buses used"></svg>
          <div class="axis t-caption"><span>0 buses</span><span>${inr(f.curve[f.curve.length - 1].buses)} buses on routes</span></div></div>
      </div><div>
        <div class="card list-card"><h2 class="t-heading">How the rules are met</h2>
          <div class="kv"><span>Route length</span><b>at most ${R.max_km_each_way} km each way ${ok(f.routes.every((r) => r.checks.length_ok))}</b></div>
          <div class="kv"><span>Road width</span><b>over ${R.min_side_m} m on each side, every stretch ${ok(true)}</b></div>
          <div class="kv"><span>Road network checked</span><b class="tnum">${inr(S.road_km_checked)} km, ${inr(S.road_km_wide_enough)} km wide enough (${wideShare}%)</b></div>
          <div class="kv"><span>Width known from</span><b>${Object.entries(S.width_from).map(([k, v]) => `${esc(k)}: ${inr(v.wide_km)} km`).join("<br>")}</b></div>
          <div class="kv"><span>Traffic</span><b>each stretch at the speed buses really ran there, 8 to 10 am and 6 to 7 pm (GPS, Oct 2026); buses sized for the slowest hour</b></div>
          <div class="kv"><span>Demand</span><b>stations ranked by DMRC weekday entries and exits, and homes no DEVi stop reaches</b></div>
          <div class="kv"><span>Not where DEVi runs</span><b>buildings within ${R.devi_m} m of a DEVi stop count for nothing</b></div>
          <div class="kv"><span>Charging</span><b>${S.chargers} terminal chargers of ${R.bus.charger_kw} kW; every bus keeps charge all day ${ok(f.routes.every((r) => r.checks.charging_ok))}</b></div>
          <div class="kv"><span>The bus</span><b>9 m e-bus like DEVi's, over ${R.bus.range_km} km a charge (planned on ${Math.round(R.bus.usable * 100)}%), about ${R.bus.kwh_per_km} kWh/km</b></div>
        </div>
        <div class="card list-card"><h2 class="t-heading">Reach</h2>
          <div class="kv"><span>Metro riders at these stations, weekday</span><b class="tnum">${inr(S.metro_riders_at_these_stations)}</b></div>
          <div class="kv"><span>Riders from areas the feeders now reach (estimate)</span><b class="tnum">${inr(Math.round(S.metro_riders_in_reach / 1000) * 1000)}</b></div>
          <div class="kv"><span>Buildings around these stations that no DEVi stop reaches</span><b class="tnum">${inr(S.buildings_without_devi_near_these_stations)}</b></div>
        </div>
      </div></div>
      <div class="section-title"><h2 class="t-heading">Every route, checked</h2><span class="t-small muted">peak headway; off-peak is twice as long</span></div>
      <div class="card table-wrap"><table class="ftable froutes"><thead><tr><th>Route</th><th>From</th><th>Towards</th><th>Km out / back</th><th>Round trip at peak</th><th>Every</th><th>Buses</th><th>Buildings served</th><th>Km a bus a day</th><th>Rules</th></tr></thead>
        <tbody>${f.routes.map((r, i) => `<tr data-r="${i}" tabindex="0"><td><i class="fdot" style="background:${colorOf[r.station_id]}"></i>${esc(r.id)}</td><td>${esc(r.station)}</td><td>${esc(r.towards)}</td><td class="tnum">${r.km_out} / ${r.km_back}</td><td class="tnum">${r.cycle_peak_min} min</td><td class="tnum">${r.headway_peak} min</td><td class="tnum">${r.buses}</td><td class="tnum">${inr(r.buildings_served)}</td><td class="tnum">${r.charging.km_day}</td><td>${ok(Object.values(r.checks).every(Boolean))}</td></tr>`).join("")}</tbody></table></div>
      <div class="section-title"><h2 class="t-heading">Stations considered</h2><span class="t-small muted">the ${f.stations.length} Delhi stations that need feeders most</span></div>
      <div class="card table-wrap"><table class="ftable"><thead><tr><th>Station</th><th>Weekday riders</th><th>Area DEVi reaches</th><th>Buildings DEVi doesn't reach</th><th>Feeders</th></tr></thead>
        <tbody>${f.stations.map((x) => `<tr><td>${esc(x.name)}</td><td class="tnum">${inr(x.demand)}</td><td class="tnum">${Math.round(x.devi_covered_share * 100)}%</td><td class="tnum">${inr(x.buildings_without_devi)}</td><td>${served.has(x.id) ? `${f.routes.filter((r) => r.station_id === x.id).length} routes` : x.feasible ? `<span class="muted">others did more per bus</span>` : `<span class="muted">${esc(x.reason)}</span>`}</td></tr>`).join("")}</tbody></table></div>
      ${notice("info", "Method and assumptions", `Road widths come from OpenStreetMap: the width tag where there is one, else lanes at ${3.5} m, else the road type (a divided trunk, primary or secondary road counts as two lanes a side). Building counts stand in for homes; OpenStreetMap doesn't have population. Routes are chosen one at a time, each the one that brings the most unserved buildings per bus, first while a bus still adds at least 25 buildings; spare buses then make routes more frequent. Charging: buses leave the depot full; off-peak, when service halves, the resting half charges at the station. Feeder stops are about every ${R.stop_every_m} m and named after the nearest existing bus stop.`, IC.info)}
    </div>`;
    const curve = f.curve.map((c) => c.buildings);
    lineChart($("#feeder-curve"), [{ values: curve, color: "var(--brand)", fill: 0.08 }]);
    const m = makeMap($("#feeder-map"));
    if (!m) return;
    const lay = L.featureGroup().addTo(m), lines = [];
    const pick = $("#feeder-pick");
    const show = (i) => {
      const r = f.routes[i];
      lines.forEach((l, j) => l.forEach((pl) => pl.setStyle({ weight: j === i ? 7 : 4, opacity: j === i || i == null ? 1 : 0.35 })));
      pick.innerHTML = `<div class="fp-head"><b>${esc(r.id)}</b><span>${esc(r.station)} metro to ${esc(r.towards)}</span><button type="button" class="btn primary" data-try="${esc(r.id)}">See it in the app</button></div>
        <div class="kv"><span>A bus every</span><b class="tnum">${r.headway_peak} min at peak (7 to 11 am, 5 to 9 pm), ${r.headway_offpeak} min otherwise</b></div>
        <div class="kv"><span>Hours</span><b class="tnum">${clock(R.service_hours[0] * 60)} to ${clock(R.service_hours[1] * 60)}</b></div>
        <div class="kv"><span>Way out, way back</span><b class="tnum">${r.km_out} km, ${r.km_back} km · ${r.stops.length} and ${r.stops_back.length} stops</b></div>
        <div class="kv"><span>Round trip</span><b class="tnum">${r.cycle_peak_min} min at peak, ${r.cycle_offpeak_min} min otherwise</b></div>
        <div class="kv"><span>Buses</span><b class="tnum">${r.buses}, each about ${r.charging.km_day} km a day</b></div>
        <div class="kv"><span>Charging</span><b class="tnum">at the terminal; lowest ${r.charging.lowest_km} km of range left ${ok(r.checks.charging_ok)}</b></div>
        <div class="kv"><span>Newly served</span><b class="tnum">${inr(r.buildings_served)} buildings within ${R.walk_m} m of a stop</b></div>`;
      $$(".ftable tr[data-r]").forEach((tr) => tr.classList.toggle("on", +tr.dataset.r === i));
    };
    f.routes.forEach((r, i) => {
      const c = colorOf[r.station_id];
      const a = L.polyline(r.path, { color: c, weight: 4, opacity: 1, lineCap: "round" }).addTo(lay);
      const b = L.polyline(r.path_back, { color: c, weight: 3, opacity: 0.8, dashArray: "4 6" }).addTo(lay);
      [a, b].forEach((pl) => pl.on("click", () => show(i)).bindTooltip(`${esc(r.id)} · ${esc(r.station)} to ${esc(r.towards)}`, { sticky: true }));
      lines.push([a, b]);
    });
    const st = {}; f.routes.forEach((r) => (st[r.station_id] = st[r.station_id] || r));
    Object.values(st).forEach((r) => L.marker(r.path[0], { icon: dotIcon("board"), keyboard: false, zIndexOffset: 800 }).bindTooltip(`${esc(r.station)} metro`, { direction: "top", offset: [0, -8] }).addTo(lay));
    fitTo(m, lay);
    fitControl(m, "Show all routes", () => fitTo(m, lay));
    // a station chosen: only its feeders on the map and in the table
    $$("#fstations [data-st]").forEach((c) => (c.onclick = () => {
      const id = c.dataset.st, mine = (r) => !id || String(r.station_id) === id;
      $$("#fstations .chip").forEach((x) => x.classList.toggle("on", x === c));
      c.parentElement.scrollLeft = c.offsetLeft - c.parentElement.offsetLeft - 12;
      f.routes.forEach((r, j) => lines[j].forEach((pl) => mine(r) ? pl.addTo(lay) : pl.remove()));
      $$(".ftable tr[data-r]").forEach((tr) => (tr.hidden = !mine(f.routes[+tr.dataset.r])));
      const i = f.routes.findIndex(mine);
      if (id) show(i); else pick.textContent = "Tap a route on the map or in the table.";
      fitTo(m, id ? L.featureGroup(f.routes.flatMap((r, j) => mine(r) ? lines[j] : [])) : lay);
    }));
    // See it in the app: an example trip filled in on the plan page, from a stop on that feeder to the centre
    view.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-try]"); if (!b) return;
      b.disabled = true;
      const ask = (t) => api(`/api/feeder/preview?route=${enc(b.dataset.try)}${t ? `&time=${t}` : ""}`).catch(() => null);
      let d = await ask(), when = "";
      if (d && d.wait > 20) { d = await ask("09:00"); when = "&time=09:00&day=weekday"; }   // feeders not running now: show a weekday morning
      b.disabled = false;
      if (!d) return;
      // both ends ordinary places, named after the bus stop there (not one named after a station, which would misread as near the metro)
      const stops = (await allStops().catch(() => [])).filter((x) => !/metro/i.test(x.name));
      const named = async (x) => closest(stops, L.latLng(x.lat, x.lon), 500, 1)[0]?.[0].name || (await whereIs(x.lat, x.lon).catch(() => null)) || "Example place";
      const to = d.to ? [d.to.lat, d.to.lon, await named(d.to)] : [28.632896, 77.219574, "Rajiv Chowk metro station"];   // to: a stop only another feeder reaches
      location.hash = `#/plan?from=${enc(placeKey(d.stop.lat, d.stop.lon, await named(d.stop)))}&to=${enc(placeKey(...to))}&mode=metro&preview=any&try=1${when}`;
    });
    const want = f.routes.findIndex((r) => r.id === params?.get("r"));      // /feeder-service#/?r=F-108-3: open on that route
    if (want >= 0) { $(`#fstations [data-st="${f.routes[want].station_id}"]`)?.click(); show(want); fitTo(m, L.featureGroup(lines[want])); }
    $$(".ftable tr[data-r]").forEach((tr) => { tr.onclick = () => { show(+tr.dataset.r); fitTo(m, L.featureGroup(lines[+tr.dataset.r])); $("#feeder-map").scrollIntoView({ behavior: "smooth", block: "nearest" }); }; tr.onkeydown = (e) => { if (e.key === "Enter") tr.onclick(); }; });
  } catch (e) { view.innerHTML = `<div class="page">${errorBox(e.message)}</div>`; }
}

/* ---------- about / how we know ---------- */
async function pageAbout() {
  view.innerHTML = `<div class="page"><div class="page-head"><div><h1 class="t-title">How we know</h1><p class="t-small muted">The data and checks behind every number in Seat Signal. New here? <a class="link" href="#/" data-tour>Take the tour</a>. Planning buses? <a class="link" href="#/planner">See the feeder bus plan</a>. <a class="link" href="#" data-lang lang="hi">हिंदी</a></p></div></div><div id="about-body">${loading}</div></div>`;
  try {
    const v = await api("/api/validation"), m = v.meta, po = v.peak_offpeak, so = v.stop_order, dt = v.daytype_avg_daily_boardings;
    const date = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    const tr = v.travel || {}, sp = tr.speeds || {}, geo = tr.geometry || {}, cov = tr.tickets_timed_by_route_geometry || {};
    const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
    const top = v.top_routes[0], topName = top.route.replace(/(UP|DOWN)\d*$/, "").replace(/^0+(?=\d)/, "");
    const gpsDays = Object.keys(sp.per_day || {}).map((k) => date(k.replace(/_/g, "-")));
    const gpsBuses = Math.max(0, ...Object.values(sp.per_day || {}).map((d) => d.buses));
    const kmh = sp.weekday_city_kmh_by_hour || [];
    $("#about-body").innerHTML = `<div class="page" style="margin:0">
      <p class="t-body muted">Crowding comes from ${inr(m.rows_used)} ONDC e-tickets on Delhi buses, 1 to 31 October 2026. Travel times come from the real length of each route and from bus GPS: about ${inr(gpsBuses)} buses tracked on ${gpsDays.join(", ")}. These checks show how far each part can be trusted.</p>
      <div class="two-col"><div>
        <div class="section-title"><h2 class="t-heading">Rush hours</h2></div>
        <div class="card list-card">
          <div class="kv"><span>Morning, 8 to 11 am, compared with midday</span><b class="tnum">${po.am_peak_ratio.toFixed(1)} times busier</b></div>
          <div class="kv"><span>Evening, 5 to 9 pm, compared with midday</span><b class="tnum">${po.pm_peak_ratio.toFixed(1)} times busier</b></div>
          <div class="kv"><span>Busiest half hour on a weekday</span><b class="tnum">${clock(po.busiest_slot_weekday * 30)}</b></div></div>
        <div class="card chart-card"><div class="chart-head"><span class="t-small-strong">Boardings per half hour · drag to explore</span><span class="legend t-caption"><i class="lg-a"></i>Weekday <i class="lg-b"></i>Sunday or holiday</span></div>
          <svg id="about-chart" class="chart" viewBox="0 0 340 120" preserveAspectRatio="none" role="img" aria-label="Boardings per half hour"></svg>
          <div class="axis t-caption"><span>5 am</span><span>9 am</span><span>1 pm</span><span>5 pm</span><span>9 pm</span></div></div>
      </div><div>
        <div class="section-title"><h2 class="t-heading">Days of the week</h2></div>
        <div class="card list-card">
          <div class="kv"><span>Average weekday</span><b class="tnum">${inr(Math.round(dt[0]))} e-tickets</b></div>
          <div class="kv"><span>Average Saturday</span><b class="tnum">${inr(Math.round(dt[1]))} e-tickets</b></div>
          <div class="kv"><span>Average Sunday or holiday</span><b class="tnum">${inr(Math.round(dt[2]))} e-tickets</b></div>
          <div class="kv"><span>Holidays found from the data alone</span><b class="tnum">${m.holidays.map(date).join(", ")}</b></div></div>
        <div class="section-title"><h2 class="t-heading">Stop order</h2></div>
        <div class="card list-card">
          <div class="kv"><span>Routes lined up with the Delhi bus timetable (GTFS)</span><b class="tnum">${inr(so.routes_gtfs_order)} · ${pct(so.tickets_gtfs_order, 0)} of tickets</b></div>
          ${so.gtfs_independent_forward_share != null ? `<div class="kv"><span>Tickets between timetable stops that ride forwards</span><b class="tnum">${pct(so.gtfs_independent_forward_share)}</b></div>` : ""}
          <div class="kv"><span>All tickets that ride forwards</span><b class="tnum">${pct(so.weighted_consistency)}</b></div>
          <div class="kv"><span>Busiest route, ${esc(topName)}</span><b class="tnum">${pct(top.consistency)}</b></div></div>
      </div></div>
      ${kmh.length ? `<div class="two-col"><div>
        <div class="section-title"><h2 class="t-heading">Travel times</h2></div>
        <div class="card list-card">
          <div class="kv"><span>Tickets on routes with a measured length</span><b class="tnum">${pct((cov.gtfs || 0) + (cov.stops || 0))}</b></div>
          <div class="kv"><span>Average bus speed, weekday 6 pm</span><b class="tnum">${kmh[18]} km/h</b></div>
          <div class="kv"><span>Average bus speed, weekday 3 am</span><b class="tnum">${kmh[3]} km/h</b></div>
          ${v.schedule ? `<div class="kv"><span>Tickets on routes with timetable waiting times</span><b class="tnum">${pct(v.schedule.tickets_share)}</b></div>
          <div class="kv"><span>Scheduled departures used for waiting times</span><b class="tnum">${inr(v.schedule.departures)}</b></div>` : ""}
          ${v.fares ? `<div class="kv"><span>E-tickets whose price our fare table matches exactly</span><b class="tnum">${pct(v.fares.exact_share)}</b></div>
          <div class="kv"><span>Fare table, typical error per ticket</span><b class="tnum">${rupees(v.fares.mean_abs_error_rs)}</b></div>` : ""}
          ${v.runtimes ? `<div class="kv"><span>Tickets on routes timed from real bus trips</span><b class="tnum">${pct(v.runtimes.tickets_share)}</b></div>
          <div class="kv"><span>Ride times checked against ${inr(v.runtimes.new.n)} real rides on 16 October (a day left out of the model), typical error</span><b class="tnum">${v.runtimes.new.median_abs_min} min</b></div>
          <div class="kv"><span>Rides within 5 minutes of what the bus really took</span><b class="tnum">${pct(v.runtimes.new.within_5_min)}</b></div>
          <div class="kv"><span>The earlier speed-map method, same rides: typical error, within 5 minutes</span><b class="tnum">${v.runtimes.old.median_abs_min} min, ${pct(v.runtimes.old.within_5_min)}</b></div>` : ""}
          ${v.misplaced_stops && v.misplaced_stops.stops ? `<div class="kv"><span>Stops the timetable lists out of place, found from bus GPS</span><b class="tnum">${v.misplaced_stops.stops} on ${v.misplaced_stops.routes} routes</b></div>` : ""}
          ${v.eta_check ? `<div class="kv"><span>Transport Stack ETA Calculator on ${v.eta_check.same_route_answers} of the same real rides: typical error, within 5 minutes</span><b class="tnum">${v.eta_check.eta_api.median_abs_min} min, ${pct(v.eta_check.eta_api.within_5_min)}</b></div>
          <div class="kv"><span>Seat Signal on those rides: typical error, within 5 minutes, closer of the two</span><b class="tnum">${v.eta_check.ours.median_abs_min} min, ${pct(v.eta_check.ours.within_5_min)}, ${pct(v.eta_check.ours_closer_share)} of rides</b></div>
          <p class="kv-note t-small muted">Why trips still use the ETA Calculator: it is Transport Stack's own service, kept current for every route and every time of day, while our GPS times come from four days in October and age as traffic and timetables change. Our GPS times stay as the backup.</p>` : ""}
          ${sp.holdout ? `<div class="kv"><span>Speeds on ${date(sp.holdout.test_day.replace(/_/g, "-"))} predicted from earlier days, typical error</span><b class="tnum">${sp.holdout.median_abs_pct_error}%</b></div>` : ""}</div>
      </div><div>
        <div class="section-title"><h2 class="t-heading">Bus speed through the day</h2></div>
        <div class="card chart-card"><div class="chart-head"><span class="t-small-strong">Average weekday speed, km/h · drag to explore</span></div>
          <svg id="speed-chart" class="chart" viewBox="0 0 340 120" preserveAspectRatio="none" role="img" aria-label="Average weekday bus speed by hour"></svg>
          <div class="axis t-caption"><span>12 am</span><span>6 am</span><span>12 pm</span><span>6 pm</span><span>11 pm</span></div></div>
      </div></div>` : ""}
      ${v.stability ? (() => { const st = v.stability, pk = Object.values(st.busiest_slot_by_week), am = Object.values(st.am_peak_vs_midday_by_week);
        return `<div class="section-title"><h2 class="t-heading">Week to week</h2><span class="t-small muted">${st.full_weeks.length} full weeks of October weekdays, compared with each other</span></div>
        <div class="card list-card">
          <div class="kv"><span>Riders by route and half hour, how closely one week matches another</span><b class="tnum">correlation ${st.corr_min.toFixed(2)} or higher</b></div>
          <div class="kv"><span>Typical change in one route's half hour from one week to the next</span><b class="tnum">${Math.round(Math.min(...st.median_rel_change) * 100)} to ${Math.round(Math.max(...st.median_rel_change) * 100)}%</b></div>
          <div class="kv"><span>Busiest weekday half hour, each week</span><b class="tnum">${[...new Set(pk)].map((x) => clock(x * 30)).join(" or ")}</b></div>
          <div class="kv"><span>Morning rush compared with midday, each week</span><b class="tnum">${Math.min(...am).toFixed(1)} to ${Math.max(...am).toFixed(1)} times</b></div>
          <div class="kv"><span>Of the 20 busiest routes, how many stay in the top 20 the next week</span><b class="tnum">${Math.round(Math.min(...st.top20_route_overlap) * 20)} to ${Math.round(Math.max(...st.top20_route_overlap) * 20)}</b></div></div>`; })() : ""}
      ${v.metro ? (() => { const mt = v.metro;
        return `<div class="section-title"><h2 class="t-heading">Metro crowding</h2><span class="t-small muted">DMRC data, Sep 2024 to Feb 2025</span></div>
        <div class="card list-card">
          <div class="kv"><span>Metro stations and lines, from the DMRC timetable</span><b class="tnum">${mt.stations} stations · ${mt.lines} lines</b></div>
          <div class="kv"><span>Gate codes matched to stations</span><b class="tnum">${mt.gate_codes_matched} of ${mt.gate_codes}</b></div>
          <div class="kv"><span>Station entries counted, six months</span><b class="tnum">${inr(Math.round(mt.riders_six_months / 1e5) / 10)} crore</b></div>
          <div class="kv"><span>Riders on an average weekday</span><b class="tnum">${inr(Math.round(mt.avg_weekday_riders / 1e4) / 10)} lakh</b></div>
          <div class="kv"><span>Where April 2023's trips start, against 2024-25 station entries</span><b class="tnum">correlation ${mt.od2023_vs_entries_correlation.toFixed(2)}</b></div>
          <div class="kv"><span>Hourly exits predicted without using them, against the gate counts</span><b class="tnum">correlation ${mt.exits_blind_correlation.toFixed(2)} · typical error ${Math.round(mt.exits_blind_median_error * 100)}%</b></div>
          <div class="kv"><span>Hourly exits with the fitted model</span><b class="tnum">correlation ${mt.exits_hourly_correlation.toFixed(2)} · typical error ${Math.round(mt.exits_hourly_median_error * 100)}%</b></div>
          <div class="kv"><span>Average metro trip</span><b class="tnum">${Math.round(mt.mean_trip_minutes)} min</b></div></div>`; })() : ""}
      <div class="section-title"><h2 class="t-heading">How it works</h2></div>
      <div class="card method"><ol>
        <li><b>Stops in the right order.</b> Each route is lined up with the same route in the Delhi bus timetable (GTFS), matching stop names among that route's own stops. A stop the timetable doesn't list goes where its riders' tickets say it belongs. Routes the timetable doesn't know are ordered from millions of ticket start and end pairs, because people only ride forwards.</li>
        <li><b>Metro crowding from station gates.</b> DMRC counts people entering and leaving every station, every hour. April 2023's station-to-station trips say where each station's riders go; for each hour that pattern is fitted to the entries and to the exits a little later. Each trip then rides the quickest path (changing lines costs 5 minutes) and counts on every stretch it passes, in the hour it passes it. Riders per hour over trains per hour (from the DMRC timetable) gives people per train, against about 50 seats and 300 places per coach.</li>
        <li><b>Each ticket counts on every stretch it rides.</b> A ticket from stop A to stop F is one person on board from A all the way to F.</li>
        <li><b>Weekdays, Saturdays, and Sundays or holidays are kept apart.</b> Holidays are spotted as weekdays with much lower demand.</li>
        <li><b>A crowd index from 0 to 100.</b> It's calibrated across the whole network, so busy corridors and quiet hours both read clearly.</li>
        <li><b>Ride times from the Transport Stack ETA Calculator.</b> Every bus ride in a trip is timed by the Transport Stack ETA Calculator, asked for that route between the two stops at that time of day. When it doesn't answer in time, or only knows another route, that ride is timed from real bus trips instead, and the card says so.</li>
        <li><b>Backup ride times from real bus trips.</b> Every GPS-tracked bus trip on 14, 15, 16 and 18 October was followed along its route: when it reached and left each stop. Each stretch between two stops is timed by how long buses really took there at that hour, stops at signals and bus stops included. A stretch no bus was seen on falls back to the route's length and the area's measured bus speed.</li>
        <li><b>Nearby stops count as one place.</b> The same spot often has several names in the data ("Tilangpur Kotla" and "Tilang Pur Kotla"), and the stop across the road is another. Trips can start, end or change buses at any stop within a short walk, with the walk added to the time.</li>
        <li><b>Waiting from the live feed, else the timetable.</b> When the live bus feed shows the next bus coming, the wait is that bus's real arrival. Otherwise: the DTC timetable lists every scheduled departure. Shifted to each stop by its scheduled running time, it gives how often a bus comes there at that hour and the average wait for someone who turns up then. That wait is part of every trip time, and a change of bus adds a 3-minute walk plus the wait for the next bus.</li>
        <li><b>Fares from what riders paid.</b> For each route, the fare for riding a given number of stops is the price most October e-tickets paid for that ride. Fares come in fixed steps (the DTC fare less the 10% e-ticket discount), and a longer ride never costs less. A trip with a change of bus needs one ticket per bus.</li>
        <li><b>Live by default.</b> The site follows the current time in Delhi and moves on every half hour. Crowding is what's typical for that time, learned from October tickets, not a live count.</li>
      </ol></div>
      ${notice("warn", "What this can't tell you yet", `E-tickets are only some of the riders, so the index compares crowding rather than counting people. Women riding free on the Pink pass, and paper and pass tickets, aren't in the data at all, so real buses can be fuller than shown. Routes with fewer than 600 tickets are marked as limited data. A few routes (about 2% of tickets) aren't in the current timetable, so they are timed from their end stops only. Saturday speeds are the average of weekday and Sunday speeds, because no Saturday GPS was processed. Without a live bus to go on, waiting times follow the DTC timetable; real buses can bunch up or run late. Ride times are what buses took in October; a day with unusual traffic will differ.`, IC.alert)}
      <p class="t-small muted">Seat Signal is built for the Transport Stack Hackathon 2026, Delhi, Problem 2: crowdedness-aware journey planner. Data: ONDC bus e-ticketing from Transport Stack and IIIT Delhi. API documentation: <a class="link" href="/docs">/docs</a>.</p></div>`;
    const wkB = v.weekday_boardings_by_slot.slice(10, 47), suB = v.weekend_boardings_by_slot.slice(10, 47);
    iChart($("#about-chart"), [{ values: suB, color: "var(--silver-edge)", width: 1.5 }, { values: wkB, color: "var(--brand)", fill: 0.07, marker: true }], { max: Math.max(...wkB), index: 8,
      describe: (i) => `<b>${clock((i + 10) * 30)}</b> · weekday ${inr(Math.round(wkB[i]))} · Sunday ${inr(Math.round(suB[i]))}`,
      hint: "Boardings per half hour. Use the arrow keys to move through the day." });
    if (kmh.length && $("#speed-chart")) iChart($("#speed-chart"), [{ values: kmh, color: "var(--brand)", fill: 0.07, marker: true }], { max: Math.max(...kmh) * 1.1, index: 18,
      describe: (i) => `<b>${clock(i * 60)}</b> · ${kmh[i]} km/h on average`,
      hint: "Average weekday bus speed by hour. Use the arrow keys to move through the day." });
  } catch (e) { $("#about-body").innerHTML = errorBox(e.message); }
}

/* ================================================================= router */
const ROUTES_TABLE = [
  [/^\/?$/, "home", (m, p) => FEED ? pagePlanner(p) : pageHome()],     // /feeder-service opens on the feeder plan
  [/^\/plan$/, "plan", (_, p) => pagePlan(p)],
  [/^\/near$/, "near", () => FEED ? pageNear() : pageHome()],          // feeder site only
  [/^\/best$/, "best", (_, p) => pageBest(p)],
  [/^\/crowd$/, "home", () => pageCrowd()],
  [/^\/load$/, "load", (_, p) => pageLoad(p)],
  [/^\/routes$/, "routes", (_, p) => pageRoutes(p)],
  [/^\/route\/(.+)$/, "routes", (m) => pageRoute(decodeURIComponent(m[1]))],
  [/^\/stops$/, "stops", () => pageStops()],
  [/^\/stop\/(.+)$/, "stops", (m) => pageStop(decodeURIComponent(m[1]))],
  [/^\/metro\/(.+)$/, "routes", (m, p) => pageMetroLine(decodeURIComponent(m[1]), p)],
  [/^\/station\/(.+)$/, "stops", (m) => pageStation(decodeURIComponent(m[1]))],
  [/^\/about$/, "about", () => pageAbout()],
];
let lastPath = null;
function render({ quiet = false } = {}) {
  const raw = location.hash.replace(/^#/, "") || "/";
  const [path, qs] = raw.split("?");
  const params = new URLSearchParams(qs || "");
  const hit = ROUTES_TABLE.find(([re]) => re.test(path)) || ROUTES_TABLE[0];
  const m = path.match(hit[0]) || [];
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", a.dataset.nav === hit[1]));
  // Keep typed input on quiet refreshes of the plan / best pages: just re-run results.
  if (quiet && path === "/plan" && params.get("from") && params.get("to") && $("#results")) return runPlan(params.get("from"), params.get("to"));
  if (quiet && !(params.get("from") && params.get("to")) && ((path === "/plan" && $("#plan-form")) || (path === "/best" && $("#best-form")))) return;
  if (quiet && lastPath === raw && $("#home-map")) return homePulse();     // keep the map, the dot and the sheet where they are
  savePlanDraft();
  document.documentElement.classList.remove("home-map"); homeUI = null;
  const y = window.scrollY;
  picker?.close(true);
  dropMaps();
  hit[2](m, params);
  if (!quiet && lastPath !== raw) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); } else window.scrollTo(0, y);
  lastPath = raw;
}

// /feeder-service is a site of its own: its plan and the preview trip, no links into the main app's pages
if (FEED) {
  document.documentElement.classList.add("feed-site");
  $(".topbar .nav").innerHTML = `<a href="#/" data-nav="home">Feeder plan</a><a href="#/near" data-nav="near">Near me</a><a href="/">Seat Signal app</a>`;
  $(".brand span:last-child").textContent = "Seat Signal feeders";
}
window.addEventListener("hashchange", () => render());
// Home while on Home: back to how it opens (sheet at half, list at the top, no card); a new hash would do this by itself
document.addEventListener("click", (e) => { if (e.target.closest?.('a[data-nav="home"]') && /^#?\/?$/.test(location.hash)) { e.preventDefault(); render(); } });
setupWhen();
tick();                 // sets live time; renders once because the slot is new
setInterval(tick, 20000);

/* ---------- first-visit tour ----------
   A welcome card, then a spotlight that moves over the real parts of Home with a line about each.
   Starts by itself only on a first visit that lands on Home; "Take the tour" replays it. */
const TOUR_KEY = "ss-tour-done";
const TOUR_STEPS = [
  { sel: ".hs-search", title: "Plan a trip", body: "Tap here, or say where you're going. Your trip starts from the blue dot on the map. Every bus shows how long it takes, how long you'll wait, the fare and how full it's likely to be." },
  { sel: "#home-tip", title: "The map follows you", body: "Move the map under the blue dot. Hold it still for a moment and the nearest bus stops and metro stations float up. Tap one to start there." },
  { sel: "#live-card", title: "How busy buses are right now", body: "Delhi's crowd index for this half hour, learned from October's e-tickets. Drag across the chart to see other times of day." },
  { sel: "#when", title: "Live, or plan ahead", body: "Seat Signal follows the time in Delhi, and shows live buses from the DTC feed. Tap here to plan for another day or time." },
  { sel: ".hs-tiles", title: "Everything else is one tap away", body: "The calmest time for your trip, live buses on any route, every bus at a stop, and how we worked it all out. Tap the ? at the top to see this tour again." },
];
let tourEl = null;
function startTour() {
  if (tourEl) return;
  if (!/^#?\/?$/.test(location.hash.replace(/\?.*/, ""))) { location.hash = "#/"; return setTimeout(startTour, 700); }
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lv = ["Comfortable", "Moderate", "Busy", "Packed"];
  tourEl = document.createElement("div");
  tourEl.className = "tour";
  tourEl.innerHTML = `<div class="tour-hole" aria-hidden="true"></div>
    <div class="tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" tabindex="-1">
      <div class="tour-body" aria-live="polite"></div>
      <div class="tour-foot"><span class="tour-dots" aria-hidden="true">${TOUR_STEPS.map(() => "<i></i>").join("")}</span>
        <span class="tour-btns"><button type="button" class="btn quiet tour-skip">Skip</button><button type="button" class="btn secondary tour-back">Back</button><button type="button" class="btn primary tour-next">Next</button></span></div>
    </div>`;
  document.body.appendChild(tourEl);
  const hole = $(".tour-hole", tourEl), card = $(".tour-card", tourEl), body = $(".tour-body", tourEl);
  const before = document.activeElement;
  let i = -1, target = null, raf = 0;

  const place = () => {
    const vw = innerWidth, vh = innerHeight, phone = vw < 600;
    if (!target) { tourEl.classList.add("welcome"); return; }
    tourEl.classList.remove("welcome");
    const r = target.getBoundingClientRect(), pad = 8;
    const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad);
    const w = Math.min(vw - 8, r.right + pad) - x, h = Math.min(vh - 8, r.bottom + pad) - y;
    hole.style.transform = `translate(${x}px, ${y}px)`; hole.style.width = `${w}px`; hole.style.height = `${h}px`;
    if (phone) { card.style.left = card.style.top = ""; return; }      // docked at the bottom on phones
    const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
    let top = y + h + gap <= vh - ch - 16 ? y + h + gap : y - gap - ch >= 16 ? y - gap - ch : vh - ch - 16;
    let left = Math.min(Math.max(16, x), vw - cw - 16);
    card.style.left = `${left}px`; card.style.top = `${top}px`;
  };
  const follow = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };

  const show = (n) => {
    i = n;
    const s = TOUR_STEPS[i];
    target = s ? $(s.sel) : null;
    if (s && !target) return show(i + 1 < TOUR_STEPS.length ? i + 1 : -1);
    body.innerHTML = s
      ? `<p class="t-caption muted tour-count">${i + 1} of ${TOUR_STEPS.length}</p><h2 class="t-heading" id="tour-title">${s.title}</h2><p class="t-small">${s.body}</p>`
      : `<div class="tour-meter" aria-hidden="true">${lv.map((l, k) => `<span style="--k:${k}"><i class="f${k + 1}"></i><small>${l}</small></span>`).join("")}</div>
         <h2 class="t-title" id="tour-title">Know the crowd before you board</h2>
         <p class="t-small">Seat Signal shows how full a Delhi bus is likely to be, stretch by stretch, before you get on. It takes about 30 seconds to show you around.</p>`;
    $$(".tour-dots i", tourEl).forEach((d, k) => d.classList.toggle("on", k === i));
    $(".tour-back", tourEl).hidden = i < 0;
    $(".tour-next", tourEl).textContent = i < 0 ? "Show me around" : i === TOUR_STEPS.length - 1 ? "Start planning" : "Next";
    card.classList.remove("in"); void card.offsetWidth; card.classList.add("in");   // replay the card's entrance for each step
    if (target && target.closest(".hs") && homeUI?.reveal(target)) ;     // inside the phone's home sheet: scroll the sheet, not the page
    else if (target && target.closest(".topbar")) scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });    // the top bar never scrolls away
    else if (target) {
      const phone = innerWidth < 600, r = target.getBoundingClientRect();
      const top = phone ? r.top + scrollY - 72 : r.top + scrollY - Math.max(72, (innerHeight - r.height) / 2 - 80);
      scrollTo({ top: Math.max(0, top), behavior: still ? "auto" : "smooth" });
    }
    place(); card.focus({ preventScroll: true });
  };
  const end = (done) => {
    store.set(TOUR_KEY, true);
    removeEventListener("scroll", follow, true); removeEventListener("resize", follow); removeEventListener("keydown", keys, true);
    tourEl.classList.add("out");
    const el = tourEl; tourEl = null;
    setTimeout(() => el.remove(), still ? 0 : 200);
    homeUI?.rest(); dispatchEvent(new Event("ss-tour-end"));                             // Home asks for the location now
    if (done) { scrollTo({ top: 0, behavior: still ? "auto" : "smooth" }); setTimeout(() => $("#home-go")?.focus(), 350); }
    else before?.focus?.({ preventScroll: true });
  };
  const next = () => (i === TOUR_STEPS.length - 1 ? end(true) : show(i + 1));
  const back = () => show(i - 1);
  const keys = (e) => {
    if (e.key === "Escape") { e.preventDefault(); end(false); }
    else if (e.key === "ArrowRight") { e.preventDefault(); next(); }
    else if (e.key === "ArrowLeft" && i >= 0) { e.preventDefault(); back(); }
    else if (e.key === "Tab") {                                     // keep focus inside the tour
      const f = $$("button:not([hidden])", card); const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  };
  $(".tour-next", tourEl).onclick = next; $(".tour-back", tourEl).onclick = back; $(".tour-skip", tourEl).onclick = () => end(false);
  addEventListener("scroll", follow, { passive: true, capture: true }); addEventListener("resize", follow); addEventListener("keydown", keys, true);
  requestAnimationFrame(() => { tourEl?.classList.add("show"); show(-1); });
}
window.startTour = startTour;
document.addEventListener("click", (e) => { const t = e.target.closest("[data-tour]"); if (t) { e.preventDefault(); startTour(); } });
if (!store.get(TOUR_KEY, false) && /^#?\/?$/.test(location.hash)) setTimeout(() => { if ($("#home-sheet")) startTour(); }, 900);


/* ---------- day and night ----------
   Follows the phone or computer's own setting until someone picks; the pick is remembered.
   Switching repaints maps and charts in place (no reload), and night spreads out from the switch. */
const THEME_KEY = "ss-theme", sysDark = matchMedia("(prefers-color-scheme: dark)");
function paintTheme(t) {
  const root = document.documentElement;
  root.dataset.theme = t;
  document.dispatchEvent(new Event("ss-theme"));
  $('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0E131A" : "#FFFFFF");
  const b = $("#theme-btn");
  if (b) { b.setAttribute("aria-pressed", t === "dark"); b.setAttribute("aria-label", t === "dark" ? "Switch to day mode" : "Switch to night mode"); b.title = b.getAttribute("aria-label"); }
  mapConfig().then((cfg) => liveMaps.forEach((m) => {
    m.eachLayer((l) => { if (l instanceof L.Path && l.options.tone != null) l.setStyle({ color: typeof l.options.tone === "number" ? fillHex(l.options.tone) : css(l.options.tone), ...(l.options.fillTone ? { fillColor: css(l.options.fillTone) } : {}) }); });
    Basemap.retheme(m, cfg, () => alive(m));
  }));
}
function setTheme(t, from) {
  store.set(THEME_KEY, t);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || still || !from) return paintTheme(t);
  const r = from.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(() => paintTheme(t)).ready.then(() => {
    document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 560, easing: "cubic-bezier(0.77, 0, 0.175, 1)", pseudoElement: "::view-transition-new(root)" });
  }).catch(() => {});
}
/* ---------- assistant: say where you are going, in Hindi or English, by typing or voice; it fills in the Plan page ---------- */
const CHAT_IC = {
  chat: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"/><path d="M8.5 8.5h7M8.5 11.5h4.5"/></svg>`,
  send: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.5 2.5L10.5 13.5M21.5 2.5l-6.5 19-4.5-8-8-4.5z"/></svg>`,
  x: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>`,
  i: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.8v.2"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`,
  past: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4.2l2.8 1.8"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l.8 12h8.4L17 7M10.5 10.5v5.5M13.5 10.5v5.5"/></svg>`,
};
const SAA = {
  en: {
    mode: { bus: "bus", metro: "metro" }, lv: { Comfortable: "comfortable", Moderate: "moderate", Busy: "busy", Packed: "packed" },
    seat: ["Yes", "Probably", "Probably not", "No"],
    sayseat: (w, c, a, b, m, lv) => `${w}. About ${c}% chance of a seat on the ${m} trip, ${a} to ${b} (${lv}).`,
    crowd: (a, b, m, lv) => `The ${m} trip, ${a} to ${b}, is ${lv} at that time.`,
    duration: (min, at) => `About ${min} min door to door, arriving around ${at}.`,
    fare: (f) => `The fare is about ₹${f} per person.`,
    wait: (m, n) => (n ? `The next ${m} is due in about ${n} min.` : `The next ${m} is due now.`),
    calm: "This is already close to the calmest time to leave. The whole day is on the Best time page.", day: "See the whole day",
    none: "I couldn't find a trip between those places.", closed: (t) => `The metro isn't running then. It starts at about ${t}.`,
    notrip: "Tell me where you're going first, then ask again.", noloc: "I couldn't get your location. Allow location for this site, or tell me the starting place.", outside: "You're outside Delhi, so I can't start from your location. Tell me a starting place in Delhi.", nostation: "I couldn't find that metro station.",
    trains: (st, rows) => `Next trains at ${st}: ${rows}.`, row: (to, n) => `towards ${to} ${n ? `in ${n} min` : "now"}`, nomore: (st) => `No more trains today at ${st}.`,
  },
  hi: {
    mode: { bus: "बस", metro: "मेट्रो" }, lv: { Comfortable: "आरामदायक", Moderate: "मध्यम", Busy: "भीड़ वाली", Packed: "खचाखच भरी" },
    seat: ["हाँ", "शायद हाँ", "शायद नहीं", "नहीं"],
    sayseat: (w, c, a, b, m, lv) => `${w}। ${a} से ${b} की ${m} यात्रा में सीट मिलने की संभावना लगभग ${c}% है (${lv})।`,
    crowd: (a, b, m, lv) => `${a} से ${b} की ${m} यात्रा उस समय ${lv} रहेगी।`,
    duration: (min, at) => `घर से घर तक लगभग ${min} मिनट, लगभग ${at} तक पहुँचेंगे।`,
    fare: (f) => `किराया लगभग ₹${f} प्रति व्यक्ति है।`,
    wait: (m, n) => (n ? `अगली ${m} लगभग ${n} मिनट में आएगी।` : `अगली ${m} अभी आ रही है।`),
    calm: "यह पहले से ही निकलने का काफ़ी शांत समय है। पूरे दिन का हाल 'सबसे अच्छा समय' पेज पर है।", day: "पूरा दिन देखें",
    none: "इन जगहों के बीच कोई यात्रा नहीं मिली।", closed: (t) => `उस समय मेट्रो नहीं चलती। यह लगभग ${t} से शुरू होती है।`,
    notrip: "पहले बताइए कहाँ जाना है, फिर पूछिए।", noloc: "आपकी लोकेशन नहीं मिली। इस साइट के लिए लोकेशन की अनुमति दें, या शुरू करने की जगह बताइए।", outside: "आप दिल्ली से बाहर हैं, इसलिए आपकी लोकेशन से यात्रा शुरू नहीं हो सकती। दिल्ली में शुरू करने की जगह बताइए।", nostation: "वह मेट्रो स्टेशन नहीं मिला।",
    trains: (st, rows) => `${st} पर अगली ट्रेनें: ${rows}।`, row: (to, n) => `${to} की ओर ${n ? `${n} मिनट में` : "अभी"}`, nomore: (st) => `${st} पर आज और ट्रेनें नहीं हैं।`,
  },
};
const SAA_PAGES = { crowd_map: "#/load", metro_lines: "#/routes?mode=metro", routes: "#/routes", stops: "#/stops", about: "#/about", home: "#/" };
const SAA_FOLLOW = [
  { k: "seat", en: "Will I get a seat?", hi: "क्या सीट मिलेगी?" }, { k: "crowd", en: "How crowded is it?", hi: "कितनी भीड़ है?" },
  { k: "fare", en: "What's the fare?", hi: "किराया कितना है?" }, { k: "wait", en: "When is the next one?", hi: "अगली कब आएगी?" },
  { k: "best_time", en: "Best time to leave", hi: "निकलने का सबसे अच्छा समय" },
];
const pick = (t, r) => ({ t, r: { lang: "en", trip: null, ask: "none", page: null, place: null, ...r } });          // a tap-able question, already sorted: no model call
const SAA_TRY = [
  pick("Rajiv Chowk to Saket by metro", { intent: "plan", reply: "Filled in Rajiv Chowk to Saket. The trips are on the page.", trip: { start: "Rajiv Chowk", end: "Saket", mode: "metro", time: null, day: null } }),
  pick("Will I get a seat from CP to Dwarka by bus?", { intent: "plan", reply: "Checking Connaught Place to Dwarka…", ask: "seat", trip: { start: "Connaught Place", end: "Dwarka", mode: "bus", time: null, day: null } }),
  pick("Next train at Rajiv Chowk", { intent: "station", reply: "Looking up trains at Rajiv Chowk…", place: "Rajiv Chowk" }),
  pick("Best time to leave from Nehru Place to CP", { intent: "plan", reply: "Checking Nehru Place to Connaught Place…", ask: "best_time", trip: { start: "Nehru Place", end: "Connaught Place", mode: "bus", time: null, day: null } }),
  pick("Show the crowd map", { intent: "page", reply: "Opening the crowd map.", page: "crowd_map" }),
];
/* The answer to a question about a trip, from the trip the page has just worked out (its best one, or the one on screen) */
function tripAnswer(ask, p, o, lang) {
  const T = SAA[lang], m = T.mode[planMode], a = p.origin, b = p.destination;
  if (!o) return planMode === "metro" && p.service?.metro?.closed ? { text: T.closed(clock(toMin(p.service.metro.opens))) } : { text: T.none };
  if (ask === "seat") { const c = o.seat_chance ?? 0; return { text: T.sayseat(T.seat[c >= 70 ? 0 : c >= 40 ? 1 : c >= 15 ? 2 : 3], c, a, b, m, T.lv[o.level] || o.level) }; }
  if (ask === "crowd") return { text: T.crowd(a, b, m, T.lv[o.level] || o.level) };
  if (ask === "duration") return { text: T.duration(o.minutes, clock(toMin(o.arrive))) };
  if (ask === "fare") return { text: T.fare(Math.round(o.fare)) };
  if (ask === "wait") return { text: T.wait(m, o.live ? o.live.eta : o.wait) };
  if (ask === "best_time") {
    const href = planFT ? `#/best?from=${enc(planFT[0])}&to=${enc(planFT[1])}` : null;
    return p.tip && planMode === "bus" ? { text: p.tip.text, href, link: T.day } : { text: T.calm, href: planMode === "bus" ? href : null, link: T.day };
  }
  return null;
}
async function waitPlan(before) {          // the trips for what was just filled in
  for (let i = 0; i < 250 && !(lastPlan && lastPlan !== before && lastPlan.options && $("#results .opt, #results .state")); i++) await new Promise((r) => setTimeout(r, 80));
  return lastPlan !== before ? lastPlan : null;
}
async function applyTrip(t, lang = "en") {          // fill the Plan page's boxes and search, as if the rider had done it
  const here = () => location.hash.startsWith("#/plan") && typeof $("#plan-form")?.onsubmit === "function";
  const T = SAA[lang];
  const spot = async (name, key) => {        // a place to put in a box: MYLOCATION is where the phone says they are; a key from before is kept as it was
    if (name !== "MYLOCATION") return { name, key };
    const c = await myLocation().catch(() => { throw new Error(T.noloc); });
    if (!inDelhi(c)) throw new Error(T.outside);
    return { key: placeKey(c.latitude, c.longitude, "Your location"), name: (await fullAddress(c.latitude, c.longitude)) || "Your location" };
  };
  const [a, b] = await Promise.all([spot(t.start, t.sk), spot(t.end, t.ek)]);
  if (here() && planMode === t.mode) { /* already on it */ }
  else if (here()) chooseMode(t.mode);
  else location.hash = `#/plan?mode=${t.mode}`;
  for (let i = 0; i < 150 && !(here() && planMode === t.mode); i++) await new Promise((r) => setTimeout(r, 20));
  const fi = $("#p-from"), ti = $("#p-to");
  if (!fi || !ti || !here()) return false;
  fi.value = a.name; ti.value = b.name;
  a.key ? (fi.dataset.key = a.key) : delete fi.dataset.key; b.key ? (ti.dataset.key = b.key) : delete ti.dataset.key;      // no key: the search resolves the words, as for typing
  if (t.time) {
    $('#seg-when [data-v="later"]').click(); $("#p-time").value = t.time;
    if (t.day) $(`#seg-pday [data-v="${t.day}"]`)?.click();
  } else $('#seg-when [data-v="now"]').click();
  $("#plan-form").requestSubmit();
  return true;
}
function initChat() {
  if ($("#chat")) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, hist = [];
  const root = document.createElement("div"); root.id = "chat";
  root.innerHTML = `<button type="button" class="chat-fab" aria-label="Open Saathi, the trip helper" aria-expanded="false" aria-controls="chat-panel">${CHAT_IC.chat}</button>
    <section class="chat-panel glass" id="chat-panel" role="dialog" aria-label="Saathi" hidden>
      <header><span class="chat-title"><b>Saathi</b><small>Your trip helper</small></span>
        <button type="button" class="chat-b chat-add" aria-label="New chat" title="New chat">${CHAT_IC.plus}</button>
        <button type="button" class="chat-b chat-old" aria-label="Past chats" title="Past chats" aria-expanded="false">${CHAT_IC.past}</button>
        <button type="button" class="chat-i" aria-label="What can I ask?" aria-expanded="false">${CHAT_IC.i}</button>
        <button type="button" class="chat-x" aria-label="Close">${CHAT_IC.x}</button></header>
      <div class="chat-info" tabindex="-1" hidden>
        <h3>What Saathi can do</h3>
        <p>Plan a bus or metro trip: Saathi fills it in and shows the trips.</p>
        <p>Answer about a trip: will I get a seat, how crowded, how long, the fare, when the next bus or train comes, the calmest time to leave.</p>
        <p>Show the next trains at a metro station, and open the crowd map, metro lines, bus routes, and stops.</p>
        <h3>Try saying</h3>
        <ul><li>"Rajiv Chowk to Saket by metro"</li><li>"Will I get a seat from CP to Dwarka by bus?"</li><li>"CP se Dwarka bus, subah 8:30 baje"</li><li>"मुझे नेहरू प्लेस जाना है, कश्मीरी गेट से"</li><li>"Next train at Rajiv Chowk"</li></ul>
        <h3>Good to know</h3>
        <p>Type, or tap the mic and speak, in Hindi, English or a mix.</p>
        <p>Ask one question at a time. Saathi answers each one from the trip on your screen.</p>
        <p>Saathi only helps with bus and metro trips in Delhi and with this app. It doesn't answer other questions. Its answers come from the same data as the trip page.</p>
        <button type="button" class="chat-new">Start a new chat</button>
      </div>
      <div class="chat-past" hidden></div>
      <div class="chat-log" aria-live="polite"></div>
      <p class="chat-hint">One question at a time, please.</p>
      <form class="chat-form"><input type="text" class="chat-in" maxlength="500" autocomplete="off" placeholder="Ask in Hindi or English" aria-label="Your message">
        ${SR ? `<button type="button" class="chat-mic" aria-label="Speak" aria-pressed="false">${IC.mic}</button>` : ""}
        <button type="submit" class="chat-send" aria-label="Send">${CHAT_IC.send}</button></form>
    </section>`;
  document.body.appendChild(root);
  const past = $(".chat-past", root), pastBtn = $(".chat-old", root), fab = $(".chat-fab", root), panel = $(".chat-panel", root), log = $(".chat-log", root), info = $(".chat-info", root), infoBtn = $(".chat-i", root), input = $(".chat-in", root), mic = $(".chat-mic", root);
  /* Every chat with a question in it is kept on this device (localStorage), up to 20, newest first, so a reload or a later visit finds them;
     whether the panel is open is kept for the visit only. shortcut: two tabs open at once overwrite each other's list, one chat store per tab would need a server. */
  const KEY = "saathi-chats", MAX = 20, copy = (x) => JSON.parse(JSON.stringify(x));
  const keep = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } })() || {};
  let chats = (Array.isArray(keep.chats) ? keep.chats : []).filter((c) => c && c.id && Array.isArray(c.log) && Array.isArray(c.hist));
  const blank = () => ({ id: Date.now().toString(36), ts: Date.now(), title: "", hist: [], log: [], chips: null, trip: null });
  const mem = { ...copy(chats.find((c) => c.id === keep.cur) || blank()), open: sessionStorage.getItem("saathi-open") === "1" };
  const save = () => {
    try {
      const { open, ...c } = mem;
      c.hist = c.hist.slice(-8); c.log = c.log.slice(-40); c.title = (c.log.find((m) => m.who === "me")?.text || "").slice(0, 60);
      if (c.title) { c.ts = Date.now(); chats = [c, ...chats.filter((x) => x.id !== c.id)].slice(0, MAX); }      // a chat nobody has spoken in is not kept
      localStorage.setItem(KEY, JSON.stringify({ cur: mem.id, chats }));
      sessionStorage.setItem("saathi-open", open ? "1" : "0");
    } catch {}
  };
  hist.push(...mem.hist);
  const scrollEnd = () => { log.scrollTop = log.scrollHeight; };
  /* The trip on the go (both places, how, when), kept so every later question is about it. What is on the Plan page wins, so a
     trip the rider searched themselves is remembered too; where the phone put them is remembered as a key, not as words. */
  const mark = (t) => { mem.trip = t; save(); };
  const noteTrip = () => {
    const fi = $("#p-from"), ti = $("#p-to");
    if (!(location.hash.startsWith("#/plan") && lastPlan && planFT && fi?.value && ti?.value)) return;
    const later = $("#seg-when button.on")?.dataset.v === "later";
    mark({ start: fi.value, end: ti.value, sk: planFT[0], ek: planFT[1], mode: planMode, time: later ? $("#p-time")?.value || null : null, day: later ? $("#seg-pday button.on")?.dataset.v || null : null });
  };
  const hint = () => {                               // what the model is told about it: names only (the phone's spot is a word, not coordinates)
    const t = mem.trip, mine = (k) => /~Your location$/.test(k || "");
    return t ? { start: mine(t.sk) ? "MYLOCATION" : t.start, end: mine(t.ek) ? "MYLOCATION" : t.end, mode: t.mode, time: t.time, day: t.day } : null;
  };
  const add = (who, text, cls = "", link) => {
    const d = document.createElement("div"); d.className = `chat-msg ${who} ${cls}`; d.textContent = text;
    if (link) { const a = document.createElement("a"); a.href = link.href; a.className = "chat-link"; a.textContent = link.text; d.appendChild(a); }
    log.appendChild(d); scrollEnd(); return d;
  };
  const say = (who, text, cls = "", link) => {
    const d = add(who, text, cls, link);
    if (cls !== "wait") { mem.log.push({ who, text, cls, link }); save(); }
    return d;
  };
  const chips = (list) => {                                // what can be asked next, one tap away
    $$(".chat-chips", log).forEach((c) => c.remove());
    mem.chips = list && list.length ? list : null; save();
    if (!mem.chips) return;
    const d = document.createElement("div"); d.className = "chat-chips";
    mem.chips.forEach((q) => { const b = document.createElement("button"); b.type = "button"; b.textContent = q.t; b.onclick = () => send(q.t, q.r); d.appendChild(b); });
    log.appendChild(d); scrollEnd();
  };
  const follow = (lang, not) => SAA_FOLLOW.filter((f) => f.k !== not).map((f) => pick(f[lang], { intent: "this_trip", lang, ask: f.k, reply: "" })).slice(0, 4);
  const toggle = (open, focus = true) => {
    const opening = open && panel.hidden && focus;                  // a tap on the button, not a reload or a switch of chat
    panel.hidden = !open; root.classList.toggle("open", open);
    if (opening) { panel.classList.remove("pop"); void panel.offsetWidth; panel.classList.add("pop"); } fab.setAttribute("aria-expanded", open); fab.classList.toggle("on", open);
    mem.open = open; save();
    if (open) {
      if (!log.children.length) { say("bot", "Namaste! I'm Saathi. Tell me where you're going, in Hindi or English."); chips(SAA_TRY); }
      scrollEnd(); if (focus && !narrow()) input.focus();          // on a phone the keyboard would cover the answers
    }
  };
  mem.log.forEach((m) => add(m.who, m.text, m.cls, m.link));
  if (mem.chips) chips(mem.chips);
  if (mem.open) toggle(true, false);
  const show = (v) => {                                   // one view at a time: the talk, what can be asked, or the saved chats
    info.hidden = v !== "info"; past.hidden = v !== "past"; log.hidden = v !== "log";
    infoBtn.setAttribute("aria-expanded", v === "info"); infoBtn.classList.toggle("on", v === "info");
    pastBtn.setAttribute("aria-expanded", v === "past"); pastBtn.classList.toggle("on", v === "past");
    if (v === "past") renderPast();
  };
  const back = () => { if (!narrow()) input.focus(); };
  infoBtn.onclick = () => { show(info.hidden ? "info" : "log"); if (!info.hidden) info.focus(); else back(); };
  pastBtn.onclick = () => { show(past.hidden ? "past" : "log"); if (!past.hidden) past.focus(); else back(); };
  const loadChat = (c) => {                               // make c the chat on screen (a blank one starts over)
    Object.assign(mem, copy(c));
    hist.length = 0; hist.push(...mem.hist); mem.hist = hist;
    log.textContent = ""; mem.log.forEach((m) => add(m.who, m.text, m.cls, m.link));
    show("log"); toggle(true);
    if (mem.chips) chips(mem.chips);
    scrollEnd(); save();
  };
  const newChat = () => { if (!busy) loadChat(blank()); };
  $(".chat-new", root).onclick = newChat;
  $(".chat-add", root).onclick = newChat;
  const arm = (btn, ask, go) => {                         // a delete needs a second tap within 3 seconds
    if (btn.dataset.sure) return go();
    const was = btn.innerHTML; btn.dataset.sure = "1"; btn.textContent = ask; btn.classList.add("sure");
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.innerHTML = was; btn.classList.remove("sure"); } }, 3000);
  };
  const forget = (keepOnly) => {                          // drop the chats keepOnly says to drop; if the open one goes, start a blank one
    chats = chats.filter(keepOnly);
    if (!chats.some((c) => c.id === mem.id)) loadChat(blank()); else save();
    show("past");
  };
  const renderPast = () => {
    past.textContent = "";
    const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
    if (!chats.length) { past.append(el("p", "chat-empty", "No saved chats yet. Your chats with Saathi are kept here, on this device.")); return; }
    chats.forEach((c) => {
      const row = el("div", "chat-row" + (c.id === mem.id ? " cur" : "")), open = el("button", "chat-open"), del = el("button", "chat-del");
      open.type = del.type = "button";
      open.append(el("b", "", c.title), el("small", "", new Date(c.ts).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })));
      open.onclick = () => { if (!busy) loadChat(c); };
      del.setAttribute("aria-label", "Delete this chat"); del.innerHTML = CHAT_IC.trash;
      del.onclick = () => arm(del, "Tap again to delete", () => forget((x) => x.id !== c.id));
      row.append(open, del); past.append(row);
    });
    const all = el("button", "chat-del-all", "Delete all chats"); all.type = "button";
    all.onclick = () => arm(all, "Tap again to delete all", () => forget(() => false));
    past.append(all);
  };
  fab.onclick = () => toggle(panel.hidden);
  $(".chat-x", root).onclick = () => { toggle(false); fab.focus(); };
  root.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { toggle(false); fab.focus(); } });
  let busy = false;
  const toTrip = (el) => el?.scrollIntoView({ behavior: "smooth", block: narrow() ? "start" : "center" });      // the panel covers the lower half on a phone
  const send = async (text, sorted) => {
    text = text.trim();
    if (!text || busy) return;
    busy = true; input.value = ""; chips(null); noteTrip(); say("me", text); hist.push({ role: "user", content: text });
    const wait = add("bot", "…", "wait");
    try {
      let j = sorted;
      if (!j) {
        const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: hist.slice(-8), trip: hint() }) });
        j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.detail || "The assistant couldn't answer just now. Try again.");
      }
      wait.remove();
      const lang = j.lang === "hi" ? "hi" : "en", T = SAA[lang];
      const reply = j.reply || "…";
      if (j.intent !== "this_trip") say("bot", reply);              // "looking at your trip…" adds nothing before the answer
      hist.push({ role: "assistant", content: reply }); mem.hist = hist; save();
      const show = (a) => a && say("bot", a.text, "", a.href ? { href: a.href, text: a.link } : null);
      let next = null;                                                                   // the questions offered after this answer
      if (j.intent === "help" || j.intent === "other") next = SAA_TRY;
      else if (j.page) location.hash = SAA_PAGES[j.page] || "#/";                        // open a part of the app
      else if (j.place) {                                                                // the next trains at a station
        const [s] = await api(`/api/metro/stations?q=${enc(j.place)}&limit=1`).catch(() => []);
        if (!s) say("bot", T.nostation);
        else {
          location.hash = `#/station/${enc(s.key)}`;
          const b = await api(`/api/metro/board/${enc(s.key)}`).catch(() => null);
          const rows = (b?.trains || []).filter((x) => x.next.length).sort((x, y) => x.next[0] - y.next[0]).slice(0, 3).map((x) => T.row(x.towards, Math.ceil(x.next[0] / 60)));
          say("bot", rows.length ? T.trains(s.name, rows.join(", ")) : T.nomore(s.name));
        }
      } else if (j.trip) {                                                               // fill the trip in, then answer from its trips
        const before = lastPlan;
        if (await applyTrip(j.trip, lang)) {
          const p = await waitPlan(before);
          noteTrip();
          if (p && j.ask !== "none") show(tripAnswer(j.ask, p, p.options[0], lang));
          if (p?.options?.length) { toTrip($(".opt")); next = follow(lang, j.ask); }
        }
      } else if (j.intent === "this_trip") {                                             // about the trip on the go
        if (!mem.trip) say("bot", T.notrip);
        else {
          const t = mem.trip, onScreen = location.hash.startsWith("#/plan") && lastPlan && planFT?.[0] === t.sk && planFT?.[1] === t.ek && planMode === t.mode;
          if (!onScreen) { const before = lastPlan; if (await applyTrip(t, lang)) await waitPlan(before); }      // take them back to it
          const p = lastPlan, o = p?.options?.[Math.max(0, tripShown)];
          if (!o) say("bot", T.notrip);
          else { show(tripAnswer(j.ask, p, o, lang)); toTrip($$(".opt")[Math.max(0, tripShown)]); next = follow(lang, j.ask); }
        }
      }
      chips(next);
    } catch (e) {
      wait.remove(); hist.pop(); say("bot", e instanceof TypeError ? "You are offline. Check your connection and try again." : e.message, "err");
    }
    busy = false;
    if (!narrow()) input.focus();
  };
  $(".chat-form", root).onsubmit = (e) => { e.preventDefault(); send(input.value); };
  if (mic) mic.onclick = () => {
    const r = new SR(); let got = "";
    r.lang = "hi-IN"; r.interimResults = true; r.maxAlternatives = 1;      // Hindi's engine takes English words and Hinglish too
    r.onresult = (e) => { got = [...e.results].map((x) => x[0].transcript).join(" ").trim(); input.value = got; };
    r.onend = r.onerror = () => { mic.classList.remove("on"); mic.setAttribute("aria-pressed", "false"); input.placeholder = ph; if (got) send(got); got = ""; };
    const ph = input.placeholder;
    mic.classList.add("on"); mic.setAttribute("aria-pressed", "true"); input.placeholder = "Listening…";
    try { r.start(); } catch { mic.classList.remove("on"); }
  };
}
mapConfig().then((c) => c.chat && initChat());
paintTheme(store.get(THEME_KEY, null) || (sysDark.matches ? "dark" : "light"));
$("#theme-btn")?.addEventListener("click", (e) => setTheme(isDark() ? "light" : "dark", e.currentTarget));
sysDark.addEventListener?.("change", (e) => { if (!store.get(THEME_KEY, null)) paintTheme(e.matches ? "dark" : "light"); });
