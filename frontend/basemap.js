/* Seat Signal base maps: where the map background comes from, in one place.

   1. Google's road map (Map Tiles API), when a Google key is set
      - restyled in Seat Signal's own colours, by day and by night, so the crowd lines lead
      - sharp on phone screens (double-resolution tiles where the screen has the pixels)
      - map labels in Hindi when the app is in Hindi
      - an optional live Traffic layer, switched from a button on the map
      - Google's logo and its copyright for the area on screen, as its terms require
   2. CARTO's light and dark maps, when a CARTO key is set
   3. OpenStreetMap's own tiles otherwise, quietened in CSS

   If one refuses (bad key, billing off, quota used up), the map steps down to the next on its own.
   app.js calls Basemap.attach(map, cfg) once per map and Basemap.retheme(map, cfg) when day or night
   changes. It uses isDark() and esc() from app.js, at call time. */
const Basemap = (() => {
  const OSM_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  const CARTO_ATTR = `${OSM_ATTR.replace(" contributors", "")} &copy; <a href="https://carto.com/attributions">CARTO</a>`;
  const G = "https://tile.googleapis.com";
  const TRAFFIC_KEY = "ss-traffic";
  const lang = () => (document.documentElement.lang === "hi" ? "hi" : "en");
  const theme = () => (isDark() ? "dark" : "light");
  const sharp = () => (window.devicePixelRatio || 1) >= 1.5;
  let googleDown = false;                     // refused once this visit: don't keep asking

  /* ---------- Google's map, in Seat Signal's colours ----------
     Water and parks in the app's blue-greys, main roads (where buses run) clear and white, side lanes
     faded, shops and businesses hidden, Google's own transit lines hidden (we draw our own), and metro
     station names kept in sign blue so riders can find their way by them. */
  const rule = (featureType, elementType, stylers) => ({ featureType, elementType, stylers });
  const STYLE = {
    light: [
      rule("all", "labels.text.fill", [{ color: "#5A6570" }]),
      rule("all", "labels.text.stroke", [{ color: "#FFFFFF" }, { weight: 3 }]),
      rule("landscape", "geometry", [{ color: "#ECEFF1" }]),
      rule("landscape.man_made", "geometry", [{ color: "#E6EAED" }]),
      rule("water", "geometry", [{ color: "#C9D9E8" }]),
      rule("water", "labels.text.fill", [{ color: "#5A7896" }]),
      rule("poi", "all", [{ visibility: "off" }]),
      rule("poi.park", "geometry", [{ visibility: "on" }, { color: "#DCE7DE" }]),
      rule("road", "labels.icon", [{ visibility: "off" }]),
      rule("road.highway", "geometry.fill", [{ color: "#FFFFFF" }]),
      rule("road.highway", "geometry.stroke", [{ color: "#C5CDD4" }]),
      rule("road.arterial", "geometry.fill", [{ color: "#FFFFFF" }]),
      rule("road.arterial", "geometry.stroke", [{ color: "#D5DBE0" }]),
      rule("road.local", "geometry", [{ color: "#F4F6F7" }]),
      rule("road.local", "labels.text.fill", [{ color: "#8D97A0" }]),
      rule("transit.line", "all", [{ visibility: "off" }]),
      rule("transit.station.bus", "all", [{ visibility: "off" }]),
      rule("transit.station.rail", "labels.text.fill", [{ color: "#1C4F9C" }]),
      rule("administrative", "geometry.stroke", [{ color: "#C5CDD4" }]),
      rule("administrative.locality", "labels.text.fill", [{ color: "#1D232B" }]),
    ],
    dark: [
      rule("all", "labels.text.fill", [{ color: "#93A0AD" }]),
      rule("all", "labels.text.stroke", [{ color: "#0A0E14" }, { weight: 3 }]),
      rule("landscape", "geometry", [{ color: "#0E131A" }]),
      rule("landscape.man_made", "geometry", [{ color: "#121922" }]),
      rule("water", "geometry", [{ color: "#0A1C2E" }]),
      rule("water", "labels.text.fill", [{ color: "#4F6B88" }]),
      rule("poi", "all", [{ visibility: "off" }]),
      rule("poi.park", "geometry", [{ visibility: "on" }, { color: "#10201A" }]),
      rule("road", "labels.icon", [{ visibility: "off" }]),
      rule("road.highway", "geometry.fill", [{ color: "#243041" }]),
      rule("road.highway", "geometry.stroke", [{ color: "#0A0E14" }]),
      rule("road.arterial", "geometry.fill", [{ color: "#1C2530" }]),
      rule("road.arterial", "geometry.stroke", [{ color: "#0A0E14" }]),
      rule("road.local", "geometry", [{ color: "#151C25" }]),
      rule("road.local", "labels.text.fill", [{ color: "#65707C" }]),
      rule("transit.line", "all", [{ visibility: "off" }]),
      rule("transit.station.bus", "all", [{ visibility: "off" }]),
      rule("transit.station.rail", "labels.text.fill", [{ color: "#8CB8FF" }]),
      rule("administrative", "geometry.stroke", [{ color: "#2A3542" }]),
      rule("administrative.locality", "labels.text.fill", [{ color: "#E8ECF1" }]),
    ],
  };

  /* A tile session is opened by the browser and kept for its two weeks: one per look
     (base map by theme, or the traffic overlay), language and sharpness. */
  async function session(key, kind) {
    const id = `ss-gt-${kind === "traffic" ? "traffic" : theme()}-${lang()}-${sharp() ? 2 : 1}-${key.slice(-6)}`;
    try { const c = JSON.parse(localStorage.getItem(id) || "null"); if (c && c.exp * 1000 > Date.now() + 3600e3) return c.s; } catch {}
    const body = { mapType: "roadmap", language: lang() === "hi" ? "hi-IN" : "en-IN", region: "IN" };
    if (sharp()) Object.assign(body, { scale: "scaleFactor2x", highDpi: true });
    if (kind === "traffic") Object.assign(body, { layerTypes: ["layerTraffic"], overlay: true, imageFormat: "png" });
    else body.styles = STYLE[theme()];
    const r = await fetch(`${G}/v1/createSession?key=${encodeURIComponent(key)}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`Google tiles: ${r.status}`);
    const j = await r.json();
    if (!j.session) throw new Error("Google tiles: no session");
    try { localStorage.setItem(id, JSON.stringify({ s: j.session, exp: +j.expiry || Date.now() / 1000 + 86400 })); } catch {}
    return j.session;
  }
  const forget = () => { try { Object.keys(localStorage).filter((k) => k.startsWith("ss-gt-")).forEach((k) => localStorage.removeItem(k)); } catch {} };
  const tileUrl = (s, key) => `${G}/v1/2dtiles/{z}/{x}/{y}?session=${s}&key=${encodeURIComponent(key)}`;

  // Google's logo, bottom left, on any map showing Google tiles
  const Logo = L.Control.extend({
    options: { position: "bottomleft" },
    onAdd() {
      const d = L.DomUtil.create("div", "g-logo");
      d.innerHTML = `<img src="https://maps.gstatic.com/mapfiles/api-3/images/${isDark() ? "google_white5" : "google4"}.png" alt="Google" width="66" height="26">`;
      d.firstChild.onerror = () => { d.textContent = "Google"; d.classList.add("g-logo-text"); };
      return d;
    },
  });

  function googleLayer(cfg, s, m) {
    const key = cfg.google_key;
    const tl = L.tileLayer(tileUrl(s, key), { maxZoom: 19, className: "google-tiles", attribution: "Google", zIndex: 1 });
    tl._base = "google";
    let bad = 0, timer = null, credit = "Google", logo = null, lastQ = "";
    const showCredit = (txt) => {
      const map = tl._map; if (!map || txt === credit) return;
      map.attributionControl.removeAttribution(credit); credit = txt; tl.options.attribution = txt; map.attributionControl.addAttribution(txt);
    };
    const askCredit = () => {             // the copyright line for what's on screen, from Google's viewport info
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const map = tl._map; if (!map) return;
        const b = map.getBounds(), la = (v) => Math.max(-89.9, Math.min(89.9, v)).toFixed(3), lo = (v) => Math.max(-179.9, Math.min(179.9, v)).toFixed(3);
        const qs = `zoom=${Math.round(map.getZoom())}&north=${la(b.getNorth())}&south=${la(b.getSouth())}&east=${lo(b.getEast())}&west=${lo(b.getWest())}`;
        if (qs === lastQ) return; lastQ = qs;
        try {
          const j = await (await fetch(`${G}/tile/v1/viewport?session=${s}&key=${encodeURIComponent(key)}&${qs}`)).json();
          if (j.copyright) showCredit(/google/i.test(j.copyright) ? esc(j.copyright) : `${esc(j.copyright)} · Google`);
        } catch {}
      }, 500);
    };
    tl.on("add", () => { tl._map.on("moveend", askCredit); askCredit(); logo = new Logo().addTo(tl._map); });
    tl.onRemove = function (map) { map.off("moveend", askCredit); logo?.remove(); logo = null; clearTimeout(timer); L.TileLayer.prototype.onRemove.call(this, map); };
    tl.on("tileerror", () => {                // refused after all (billing, quota): step down for good this visit
      if (tl._gone || ++bad < 3) return;
      tl._gone = true; googleDown = true; forget();
      const map = tl._map;
      if (map) { Traffic.remove(map); fallbackLayer(cfg).addTo(map); map.removeLayer(tl); }
    });
    return tl;
  }

  function fallbackLayer(cfg) {
    const key = cfg.carto_key;
    const url = key ? `https://{s}.basemaps.cartocdn.com/${isDark() ? "dark_all" : "light_all"}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}` : OSM_URL;
    const tl = L.tileLayer(url, { subdomains: "abcd", maxZoom: 19, zIndex: 1, className: key ? "carto-tiles" : "osm-tiles", attribution: key ? CARTO_ATTR : OSM_ATTR });
    tl._base = key ? "carto" : "osm";
    if (key) {
      let bad = 0;
      tl.on("tileerror", () => {
        if (tl._gone || ++bad < 3) return;
        tl._gone = true;
        const map = tl._map;
        if (map) { fallbackLayer({}).addTo(map); map.removeLayer(tl); }
      });
    }
    return tl;
  }

  async function pick(cfg, m) {
    if (cfg.google_key && !googleDown) {
      try { return googleLayer(cfg, await session(cfg.google_key, "base"), m); } catch { googleDown = true; }
    }
    return fallbackLayer(cfg);
  }

  /* ---------- Live traffic: Google's traffic colours over the map, switched from a button ----------
     Shown only on Google maps. The choice is remembered. It sits under our crowd lines, so the two read
     together: a red road under a busy stretch explains why that bus is slow. */
  const Traffic = {
    on: () => { try { return localStorage.getItem(TRAFFIC_KEY) === "1"; } catch { return false; } },
    async show(map, cfg) {
      if (map._traffic) return;
      try {
        const s = await session(cfg.google_key, "traffic");
        if (map._traffic || !map._container?.isConnected) return;
        map._traffic = L.tileLayer(tileUrl(s, cfg.google_key), { maxZoom: 19, zIndex: 2, className: "traffic-tiles", attribution: "" }).addTo(map);
      } catch { Traffic.button(map, false, true); }
    },
    hide(map) { if (map._traffic) { map.removeLayer(map._traffic); map._traffic = null; } },
    remove(map) { Traffic.hide(map); map._trafficBtn?.remove(); map._trafficBtn = null; },
    button(map, on, failed) {
      const b = map._trafficBtn?.getContainer()?.querySelector("button");
      if (!b) return;
      b.setAttribute("aria-pressed", on);
      b.classList.toggle("on", on);
      if (failed) { b.disabled = true; b.title = "Traffic isn't available right now"; }
    },
    add(map, cfg) {
      if (map._trafficBtn) return;
      const Btn = L.Control.extend({
        options: { position: "topright" },
        onAdd() {
          const d = L.DomUtil.create("div", "map-ctl");   // sits under "Show whole route", same look
          d.innerHTML = `<button type="button" class="map-btn map-chip" aria-pressed="false" title="Show live traffic from Google">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="2.5" width="8" height="19" rx="4"/><circle cx="12" cy="7.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="16.5" r="1.4"/></svg><span>Traffic</span></button>`;
          L.DomEvent.disableClickPropagation(d);
          d.firstElementChild.onclick = () => {
            const on = !map._traffic;
            try { localStorage.setItem(TRAFFIC_KEY, on ? "1" : "0"); } catch {}
            Traffic.button(map, on);
            on ? Traffic.show(map, cfg) : Traffic.hide(map);
          };
          return d;
        },
      });
      map._trafficBtn = new Btn().addTo(map);
      if (Traffic.on()) { Traffic.button(map, true); Traffic.show(map, cfg); }
    },
  };

  async function attach(map, cfg, alive = () => true) {
    const tl = await pick(cfg, map);
    if (!alive()) return;
    tl.addTo(map);
    if (tl._base === "google") Traffic.add(map, cfg);
  }

  /* Day/night: Google's and CARTO's night looks are their own tiles, so the base layer is replaced (not
     redrawn: Leaflet's redraw asks for half-zoom tiles on maps at a half zoom). The old tiles stay until
     the new ones are in. OpenStreetMap's night look is CSS, and traffic is the same day or night. */
  function retheme(map, cfg, alive = () => true) {
    const old = [];
    map.eachLayer((l) => { if (l._base && l._base !== "osm" && !l._gone) old.push(l); });
    old.forEach((l) => pick(cfg, map).then((n) => {
      if (!alive()) return;
      n.addTo(map);
      setTimeout(() => alive() && map.removeLayer(l), 400);
    }));
  }

  return { attach, retheme };
})();
