/* Seat Signal base maps: where the map background comes from, in one place.

   1. Google's road map (Maps JavaScript API), when a Google key is set
      - restyled in Seat Signal's own colours, by day and by night, so the crowd lines lead
      - sharp on phone screens (Google sends retina tiles itself)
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
  const TRAFFIC_KEY = "ss-traffic", KIND_KEY = "ss-map-kind";
  const kind = () => { try { return localStorage.getItem(KIND_KEY) === "sat" ? "sat" : "map"; } catch { return "map"; } };
  // satellite without Google: Esri World Imagery, with Esri's place names over it
  const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
  const ESRI_ATTR = "Imagery &copy; Esri, Maxar, Earthstar Geographics";
  const lang = () => (document.documentElement.lang === "hi" ? "hi" : "en");
  const theme = () => (isDark() ? "dark" : "light");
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

  /* Google's map comes through the Maps JavaScript API, shown under our Leaflet maps by GoogleMutant
     (vendor/googlemutant, Beer-ware licence). Both load only when a Google key is set. Google draws its own
     logo and copyright on the map, and its retina tiles on sharp screens. If Google refuses the key
     (gm_authFailure), every map steps down to CARTO or OpenStreetMap. */
  let gReady = null;
  const script = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.async = true; s.onload = ok; s.onerror = () => no(new Error(`load ${src}`)); document.head.appendChild(s); });
  function loadGoogle(key) {
    return (gReady ||= new Promise((ok, no) => {
      window.gm_authFailure = () => { googleDown = true; no(new Error("Google refused the key")); Basemap._stepDown?.(); };
      // Without billing (or with the API off or this site not on the key), Google still draws a map, but dimmed and
      // stamped "For development purposes only", and says why in the console. On those errors we use CARTO instead.
      const said = console.error;
      console.error = function (...a) {
        try { if (/(BillingNotEnabled|ApiNotActivated|ApiTargetBlocked|RefererNotAllowed|InvalidKey|ExpiredKey|DeletedApiProject)MapError/.test(a.join(" "))) { googleDown = true; no(new Error("Google map not usable")); Basemap._stepDown?.(); } } catch {}
        return said.apply(this, a);
      };
      window.__ssGoogleReady = ok;
      script(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&language=${lang() === "hi" ? "hi" : "en"}&region=IN&libraries=places&loading=async&callback=__ssGoogleReady`).catch(no);
    }).then(() => (L.gridLayer.googleMutant ? null : script("/vendor/googlemutant/Leaflet.GoogleMutant.js"))));
  }
  function googleLayer(cfg) {
    const sat = kind() === "sat";        // satellite with Google's labels over it ("hybrid"); our colours apply to the road map only
    const tl = L.gridLayer.googleMutant(sat ? { type: "hybrid", maxZoom: 19, zIndex: 1 } : { type: "roadmap", styles: STYLE[theme()], maxZoom: 19, zIndex: 1 });
    tl._base = "google";
    tl._cfg = cfg;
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

  function satelliteLayer() {
    const g = L.layerGroup([
      L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 18, zIndex: 1, attribution: ESRI_ATTR }),
      L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, maxNativeZoom: 18, zIndex: 2, opacity: 0.9 }),
    ]);
    g._base = "esri";
    return g;
  }

  async function pick(cfg) {
    if (cfg.google_key && !googleDown) {
      try { await loadGoogle(cfg.google_key); if (!googleDown) return googleLayer(cfg); } catch { googleDown = true; }
    }
    return kind() === "sat" ? satelliteLayer() : fallbackLayer(cfg);
  }

  function swapBase(map, cfg) {
    const old = [];
    map.eachLayer((l) => { if (l._base && !l._gone) old.push(l); });
    pick(cfg).then((n) => {
      if (!map._container?.isConnected) return;
      n.addTo(map);
      const traffic = old.some((l) => l._traffic);
      old.forEach((l) => { l._gone = true; setTimeout(() => map.hasLayer(l) && map.removeLayer(l), 300); });
      if (n._base === "google" && (traffic || Traffic.on())) Traffic.show(map);
      Layers.refresh(map);
    });
  }

  /* ---------- Live traffic: Google's traffic colours over the map, switched from a button ----------
     Shown only on Google maps. The choice is remembered. It sits under our crowd lines, so the two read
     together: a red road under a busy stretch explains why that bus is slow. */
  const Traffic = {
    on: () => { try { return localStorage.getItem(TRAFFIC_KEY) === "1"; } catch { return false; } },
    base: (map) => { let g = null; map.eachLayer((l) => { if (l._base === "google" && !l._gone) g = l; }); return g; },
    show(map) { const g = Traffic.base(map); if (g && !g._traffic) { g.addGoogleLayer("TrafficLayer"); g._traffic = true; } },
    hide(map) { const g = Traffic.base(map); if (g?._traffic) { g.removeGoogleLayer("TrafficLayer"); g._traffic = false; } },
    remove(map) { Layers.refresh(map); },
  };

  /* One glass "Layers" button, top right under "show the whole route": it opens a small glass menu with
     Map | Satellite and, on Google maps, Live traffic. One button instead of two pills keeps the map clear. */
  const LAYERS_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/></svg>`;
  const Layers = {
    add(map, cfg) {
      if (map._layersCtl) return;
      const Ctl = L.Control.extend({
        options: { position: "topright" },
        onAdd() {
          const d = L.DomUtil.create("div", "map-layers");
          d.innerHTML = `<button type="button" class="map-round glass" aria-expanded="false" aria-haspopup="true" title="Map layers" aria-label="Map layers"><span class="glass-warp" aria-hidden="true"></span>${LAYERS_ICON}</button>
            <div class="lyr-pop glass" role="dialog" aria-label="Map layers" hidden><span class="glass-warp" aria-hidden="true"></span>
              <div class="lyr-kinds" role="radiogroup" aria-label="Map style">
                <button type="button" role="radio" data-kind="map"><i class="lyr-thumb road"></i><span>Map</span></button>
                <button type="button" role="radio" data-kind="sat"><i class="lyr-thumb sat"></i><span>Satellite</span></button>
              </div>
              <button type="button" class="lyr-row" role="switch" aria-checked="false" data-traffic hidden><span>Live traffic</span><i class="lyr-switch"></i></button>
            </div>`;
          L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
          const btn = d.querySelector(".map-round"), pop = d.querySelector(".lyr-pop");
          const open = (v) => { pop.hidden = !v; btn.setAttribute("aria-expanded", v); btn.classList.toggle("on", v); };
          btn.onclick = () => open(pop.hidden);
          map.on("click movestart", () => open(false));
          d.addEventListener("keydown", (e) => { if (e.key === "Escape") { open(false); btn.focus(); } });
          d.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => {
            if (kind() === b.dataset.kind) return;
            try { localStorage.setItem(KIND_KEY, b.dataset.kind); } catch {}
            Layers.refresh(map); swapBase(map, cfg);
          }));
          d.querySelector("[data-traffic]").onclick = () => {
            const on = !Traffic.base(map)?._traffic;
            try { localStorage.setItem(TRAFFIC_KEY, on ? "1" : "0"); } catch {}
            on ? Traffic.show(map) : Traffic.hide(map);
            Layers.refresh(map);
          };
          return d;
        },
      });
      map._layersCtl = new Ctl().addTo(map);
      // order down the right edge: show-the-whole-route, layers, then zoom (desktop only)
      const el = map._layersCtl.getContainer(), zoom = el.parentNode.querySelector(".leaflet-control-zoom");
      if (zoom) el.parentNode.insertBefore(el, zoom);
      Layers.refresh(map);
    },
    refresh(map) {
      document.documentElement.classList.toggle("sat-view", kind() === "sat");   // glass controls frost up over photos
      const d = map._layersCtl?.getContainer(); if (!d) return;
      d.querySelectorAll("[data-kind]").forEach((b) => { const on = b.dataset.kind === kind(); b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
      const t = d.querySelector("[data-traffic]"), g = Traffic.base(map);
      t.hidden = !g;                                   // live traffic comes from Google only
      t.setAttribute("aria-checked", !!g?._traffic); t.classList.toggle("on", !!g?._traffic);
    },
  };

  const maps = new Set();                     // every map with a base layer, so a refused key can step them all down
  function stepDown() {
    maps.forEach((map) => {
      if (!map._container?.isConnected) return maps.delete(map);
      map.eachLayer((l) => {
        if (l._base !== "google" || l._gone) return;
        l._gone = true; Traffic.remove(map); (kind() === "sat" ? satelliteLayer() : fallbackLayer(l._cfg)).addTo(map); map.removeLayer(l);
      });
    });
  }

  /* Liquid glass (after liquid-glass-react, MIT, vendor/liquid-glass): the map behind each control is blurred,
     brightened and bent at the edges by an SVG displacement filter. The bending works in Chromium browsers;
     elsewhere the glass is frosted without it. */
  function glassFilter() {
    if (document.getElementById("ss-glass")) return;
    const ua = navigator.userAgent;
    if (/firefox/i.test(ua) || (/safari/i.test(ua) && !/chrome|chromium|crios|edg/i.test(ua))) return;
    if (matchMedia("(pointer: coarse)").matches) return;   // phones: re-bending the map under each control every frame makes panning stutter
    document.body.insertAdjacentHTML("beforeend", `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
      <filter id="ss-glass" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
        <feImage href="/vendor/liquid-glass/displacement.jpg" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="MAP"/>
        <feDisplacementMap in="SourceGraphic" in2="MAP" scale="-22" xChannelSelector="R" yChannelSelector="B"/>
      </filter></defs></svg>`);
    document.documentElement.classList.add("glass-bend");
  }

  async function attach(map, cfg, alive = () => true) {
    glassFilter();
    const tl = await pick(cfg);
    if (!alive()) return;
    tl.addTo(map); maps.add(map);
    if (tl._base === "google" && Traffic.on()) Traffic.show(map);
    Layers.add(map, cfg);
  }

  /* Day/night: Google's and CARTO's night looks are their own tiles, so the base layer is replaced (not
     redrawn: Leaflet's redraw asks for half-zoom tiles on maps at a half zoom). The old tiles stay until
     the new ones are in. OpenStreetMap's night look is CSS, and traffic is the same day or night. */
  function retheme(map, cfg, alive = () => true) {
    const old = [];
    map.eachLayer((l) => { if (l._base && l._base !== "osm" && l._base !== "esri" && !l._gone) old.push(l); });   // imagery is the same day or night
    old.forEach((l) => pick(cfg).then((n) => {
      if (!alive()) return;
      n.addTo(map);
      l._gone = true;
      if (l._traffic && n._base === "google") Traffic.show(map);      // traffic stays on through day and night
      Layers.refresh(map);
      setTimeout(() => alive() && map.removeLayer(l), 400);
    }));
  }

  /* Google's own JavaScript, for place search too: resolves to google.maps, or null without Google. */
  async function google(cfg) {
    if (!cfg?.google_key || googleDown) return null;
    try { await loadGoogle(cfg.google_key); return googleDown ? null : window.google?.maps || null; } catch { return null; }
  }
  const usable = () => !googleDown;

  return { attach, retheme, google, usable, _stepDown: stepDown };
})();
