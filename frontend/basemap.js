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
  const TRAFFIC_KEY = "ss-traffic";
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
      script(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&language=${lang() === "hi" ? "hi" : "en"}&region=IN&loading=async&callback=__ssGoogleReady`).catch(no);
    }).then(() => (L.gridLayer.googleMutant ? null : script("/vendor/googlemutant/Leaflet.GoogleMutant.js"))));
  }
  function googleLayer(cfg) {
    const tl = L.gridLayer.googleMutant({ type: "roadmap", styles: STYLE[theme()], maxZoom: 19, zIndex: 1 });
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

  async function pick(cfg) {
    if (cfg.google_key && !googleDown) {
      try { await loadGoogle(cfg.google_key); if (!googleDown) return googleLayer(cfg); } catch { googleDown = true; }
    }
    return fallbackLayer(cfg);
  }

  /* ---------- Live traffic: Google's traffic colours over the map, switched from a button ----------
     Shown only on Google maps. The choice is remembered. It sits under our crowd lines, so the two read
     together: a red road under a busy stretch explains why that bus is slow. */
  const Traffic = {
    on: () => { try { return localStorage.getItem(TRAFFIC_KEY) === "1"; } catch { return false; } },
    base: (map) => { let g = null; map.eachLayer((l) => { if (l._base === "google" && !l._gone) g = l; }); return g; },
    show(map) { const g = Traffic.base(map); if (g && !g._traffic) { g.addGoogleLayer("TrafficLayer"); g._traffic = true; } },
    hide(map) { const g = Traffic.base(map); if (g?._traffic) { g.removeGoogleLayer("TrafficLayer"); g._traffic = false; } },
    remove(map) { map._trafficBtn?.remove(); map._trafficBtn = null; },
    button(map, on) {
      const b = map._trafficBtn?.getContainer()?.querySelector("button");
      if (b) { b.setAttribute("aria-pressed", on); b.classList.toggle("on", on); }
    },
    add(map) {
      if (map._trafficBtn) return;
      const Btn = L.Control.extend({
        options: { position: "topleft" },
        onAdd() {
          const d = L.DomUtil.create("div", "map-ctl");   // a pill, top left
          d.innerHTML = `<button type="button" class="map-btn map-chip" aria-pressed="false" title="Show live traffic from Google">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="2.5" width="8" height="19" rx="4"/><circle cx="12" cy="7.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="16.5" r="1.4"/></svg><span>Traffic</span></button>`;
          L.DomEvent.disableClickPropagation(d);
          d.firstElementChild.onclick = () => {
            const on = !Traffic.base(map)?._traffic;
            try { localStorage.setItem(TRAFFIC_KEY, on ? "1" : "0"); } catch {}
            Traffic.button(map, on);
            on ? Traffic.show(map) : Traffic.hide(map);
          };
          return d;
        },
      });
      map._trafficBtn = new Btn().addTo(map);
      if (Traffic.on()) { Traffic.button(map, true); Traffic.show(map); }
    },
  };

  const maps = new Set();                     // every map with a base layer, so a refused key can step them all down
  function stepDown() {
    maps.forEach((map) => {
      if (!map._container?.isConnected) return maps.delete(map);
      map.eachLayer((l) => {
        if (l._base !== "google" || l._gone) return;
        l._gone = true; Traffic.remove(map); fallbackLayer(l._cfg).addTo(map); map.removeLayer(l);
      });
    });
  }

  async function attach(map, cfg, alive = () => true) {
    const tl = await pick(cfg);
    if (!alive()) return;
    tl.addTo(map); maps.add(map);
    if (tl._base === "google") Traffic.add(map);
  }

  /* Day/night: Google's and CARTO's night looks are their own tiles, so the base layer is replaced (not
     redrawn: Leaflet's redraw asks for half-zoom tiles on maps at a half zoom). The old tiles stay until
     the new ones are in. OpenStreetMap's night look is CSS, and traffic is the same day or night. */
  function retheme(map, cfg, alive = () => true) {
    const old = [];
    map.eachLayer((l) => { if (l._base && l._base !== "osm" && !l._gone) old.push(l); });
    old.forEach((l) => pick(cfg).then((n) => {
      if (!alive()) return;
      n.addTo(map);
      l._gone = true;
      if (l._traffic && n._base === "google") Traffic.show(map);      // traffic stays on through day and night
      setTimeout(() => alive() && map.removeLayer(l), 400);
    }));
  }

  return { attach, retheme, _stepDown: stepDown };
})();
