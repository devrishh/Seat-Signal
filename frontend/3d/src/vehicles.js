/* Seat Signal's 3D vehicles: a green non-AC DTC bus, a red AC bus and a Delhi Metro car, modelled
   in code (no model files to download). Built with three.js (MIT). Bundled to frontend/3d/vehicles.js
   with esbuild; see the README.

   window.Vehicles3D.mount(canvas, { kind })  ->  { setKind(kind), lift(on), destroy() }
   window.Vehicles3D.snapshot(kind, w, h)     ->  PNG data URL (used to make the still images)
   kind: "bus" (green, non-AC), "bus-ac" (red, AC) or "metro"; for the home tiles also "route" (a trip
   on a map tile), "map" (a folded crowding map), "clock" (best time) and "stop" (a bus shelter).  */
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Shape, ExtrudeGeometry, BoxGeometry, CylinderGeometry,
  PlaneGeometry, MeshStandardMaterial, MeshBasicMaterial, HemisphereLight, DirectionalLight, PMREMGenerator,
  CanvasTexture, Box3, Vector3, SRGBColorSpace, ACESFilmicToneMapping, MathUtils,
  TubeGeometry, CatmullRomCurve3, SphereGeometry, ConeGeometry, TorusGeometry,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/* ---------- materials ---------- */
const mat = (color, o = {}) => new MeshStandardMaterial({ color, roughness: 0.45, metalness: 0, ...o });
const M = () => ({
  glass: mat(0x18222b, { roughness: 0.08, metalness: 0.2, envMapIntensity: 1.4 }),
  frame: mat(0x15191c, { roughness: 0.6 }),
  tyre: mat(0x1d1f21, { roughness: 0.9 }),
  hub: mat(0xb9bec4, { roughness: 0.35, metalness: 0.6 }),
  light: mat(0xffffff, { emissive: 0xfff6dc, emissiveIntensity: 1.1, roughness: 0.2 }),
  amber: mat(0xffb020, { emissive: 0xff9a00, emissiveIntensity: 0.9 }),
  plate: mat(0xf2c200, { roughness: 0.5 }),
  under: mat(0x2b2f33, { roughness: 0.8 }),
});

/* A side profile, rounded and extruded across the vehicle's width: the body shell. */
function shell(points, width, bevel, material) {
  const g = new ExtrudeGeometry(points, { depth: width - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 18 });
  g.translate(0, 0, -(width - 2 * bevel) / 2);
  return new Mesh(g, material);
}
function slab(len, h, w, r, material) {        // a small rounded box (roof pods, AC units)
  const s = new Shape(), x = len / 2;
  s.moveTo(-x + r, 0); s.lineTo(x - r, 0); s.quadraticCurveTo(x, 0, x, r); s.lineTo(x, h - r); s.quadraticCurveTo(x, h, x - r, h);
  s.lineTo(-x + r, h); s.quadraticCurveTo(-x, h, -x, h - r); s.lineTo(-x, r); s.quadraticCurveTo(-x, 0, -x + r, 0);
  return shell(s, w, Math.min(0.08, w / 6), material);
}
const box = (w, h, d, material, x, y, z) => { const m = new Mesh(new BoxGeometry(w, h, d), material); m.position.set(x, y, z); return m; };
/* A panel on a side of the vehicle: x0..x1 along it, y0..y1 up, on the side at z. */
const side = (x0, x1, y0, y1, z, material, t = 0.03) => box(x1 - x0, y1 - y0, t, material, (x0 + x1) / 2, (y0 + y1) / 2, z);
function wheel(m, r, w, x, y, z) {
  const g = new Group();
  const t = new Mesh(new CylinderGeometry(r, r, w, 28), m.tyre); t.rotation.x = Math.PI / 2; g.add(t);
  const h = new Mesh(new CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 20), m.hub); h.rotation.x = Math.PI / 2; g.add(h);
  g.position.set(x, y, z); return g;
}

/* ---------- the bus (Starbus-style low floor, 12 m) ---------- */
/* Its front is +x and its left side, where the doors are in Delhi, is -z. */
function bus(ac) {
  const m = M(), g = new Group();
  const paint = mat(ac ? 0xe3352b : 0x37b84a, { roughness: 0.42, metalness: 0.02, envMapIntensity: 0.7 });
  const trim = mat(ac ? 0xb82a22 : 0xe3e7e3, { roughness: 0.4 });
  const L = 6, y0 = 0.34, y1 = 3.0, W = 2.55, bv = 0.12, ar = 0.66, wy = 0.5;
  const axles = [-3.25, 3.35];
  const s = new Shape();
  s.moveTo(-L + 0.3, y0);
  for (const ax of axles) { s.lineTo(ax - ar, y0); s.lineTo(ax - ar, wy); s.absarc(ax, wy, ar, Math.PI, 0, true); s.lineTo(ax + ar, y0); }
  s.lineTo(L - 0.25, y0); s.quadraticCurveTo(L, y0, L, y0 + 0.25);
  s.lineTo(L, y1 - 0.55); s.quadraticCurveTo(L, y1, L - 0.6, y1);
  s.lineTo(-L + 0.35, y1); s.quadraticCurveTo(-L, y1, -L, y1 - 0.35);
  s.lineTo(-L, y0 + 0.3); s.quadraticCurveTo(-L, y0, -L + 0.3, y0);
  g.add(shell(s, W, bv, paint));
  const zs = W / 2 + 0.005, front = L + bv + 0.01;

  // windows: a black band with glass panes, doors on the left (-z) side
  const band = [1.28, 2.68];
  for (const z of [-zs, zs]) g.add(side(-L + 0.25, L - 0.55, band[0], band[1], z, m.frame, 0.02));
  const leftPanes = [[-5.55, -4.15], [-4.05, -2.65], [-2.55, -0.85], [0.85, 2.35], [2.45, 3.95]];
  const rightPanes = [[-5.55, -4.15], [-4.05, -2.65], [-2.55, -1.05], [-0.95, 0.55], [0.65, 2.15], [2.25, 3.75], [3.85, 5.3]];
  for (const [a, b] of leftPanes) g.add(side(a, b, band[0] + 0.1, band[1] - 0.08, -zs - 0.012, m.glass, 0.02));
  for (const [a, b] of rightPanes) g.add(side(a, b, band[0] + 0.1, band[1] - 0.08, zs + 0.012, m.glass, 0.02));
  for (const [a, b] of [[-0.7, 0.7], [4.2, 5.5]]) {           // doors: glass from the floor up, in a dark frame
    g.add(side(a, b, 0.42, 2.72, -zs - 0.01, m.frame, 0.03));
    g.add(side(a + 0.08, (a + b) / 2 - 0.03, 0.52, 2.62, -zs - 0.03, m.glass, 0.02));
    g.add(side((a + b) / 2 + 0.03, b - 0.08, 0.52, 2.62, -zs - 0.03, m.glass, 0.02));
  }
  // a thin line along the skirt, as on DTC buses
  for (const z of [-zs - 0.012, zs + 0.012]) g.add(side(-L + 0.3, L - 0.3, 0.95, 1.02, z, m.frame, 0.015));

  // front: windscreen in a black surround, route board, bumper, lights, plate
  g.add(box(0.04, 1.85, W - 0.28, m.frame, front, 1.86, 0));
  g.add(box(0.05, 1.42, W - 0.42, m.glass, front + 0.01, 1.68, 0));
  g.add(box(0.05, 0.22, W - 0.7, m.amber, front + 0.012, 2.6, 0));
  g.add(box(0.06, 0.48, W - 0.1, trim, front - 0.01, 0.6, 0));
  for (const z of [-0.92, 0.92]) { g.add(box(0.06, 0.13, 0.32, m.light, front + 0.02, 0.72, z)); g.add(box(0.06, 0.08, 0.1, m.amber, front + 0.02, 0.72, z * 1.18)); }
  g.add(box(0.06, 0.16, 0.42, m.plate, front + 0.03, 0.5, 0));
  // mirrors
  for (const z of [-1, 1]) g.add(box(0.12, 0.42, 0.08, m.frame, L + 0.28, 2.15, z * (W / 2 + 0.22)));

  // roof: the CNG or AC pod
  const pod = slab(ac ? 4.2 : 5.2, ac ? 0.42 : 0.34, ac ? 1.85 : 2.0, 0.16, paint);
  pod.position.set(ac ? -1.3 : -1.8, y1 + bv - 0.02, 0); g.add(pod);

  for (const ax of axles) for (const z of [-1, 1]) g.add(wheel(m, 0.5, 0.32, ax, 0.5, z * (W / 2 - 0.2)));
  return g;
}

/* ---------- a Delhi Metro car (standard gauge, shortened a little to sit in a small frame) ---------- */
function metro(stripe = 0xf2c230) {
  const m = M(), g = new Group();
  const body = mat(0xd5d8dc, { roughness: 0.32, metalness: 0.3, envMapIntensity: 0.9 });
  const doorM = mat(0xe8eaed, { roughness: 0.3, metalness: 0.2 });
  const band = mat(stripe, { roughness: 0.35 });
  const L = 8.6, y0 = 0.95, y1 = 3.9, W = 3.1, bv = 0.15;
  const s = new Shape();
  s.moveTo(-L, y0); s.lineTo(L - 0.5, y0); s.quadraticCurveTo(L, y0, L, y0 + 0.5);
  s.lineTo(L, y1 - 0.62); s.quadraticCurveTo(L, y1, L - 0.75, y1);
  s.lineTo(-L + 0.2, y1); s.quadraticCurveTo(-L, y1, -L, y1 - 0.2); s.lineTo(-L, y0);
  g.add(shell(s, W, bv, body));
  const zs = W / 2 + 0.005, front = L + bv;

  const doors = [-5.4, -0.6, 4.2];
  const wins = [[-7.9, -6.4], [-4.4, -1.6], [0.4, 3.2], [5.2, 6.6]];
  for (const z of [-zs, zs]) {
    const o = Math.sign(z);
    for (const [a, b] of wins) { g.add(side(a, b, 2.2, 3.12, z + o * 0.01, m.frame, 0.02)); g.add(side(a + 0.06, b - 0.06, 2.26, 3.06, z + o * 0.025, m.glass, 0.02)); }
    for (const d of doors) {
      g.add(side(d - 0.75, d + 0.75, 1.05, 3.4, z + o * 0.012, doorM, 0.02));
      for (const k of [-1, 1]) g.add(side(d + k * 0.38 - 0.25, d + k * 0.38 + 0.25, 2.3, 3.1, z + o * 0.03, m.glass, 0.02));
    }
    g.add(side(-L + 0.1, L - 0.4, 1.78, 1.98, z + o * 0.04, band, 0.015));   // the line's stripe
  }
  // front: a wide dark windscreen around a lighter centre door, lights low down
  g.add(box(0.05, 1.25, W - 0.5, m.frame, front + 0.01, 2.62, 0));
  g.add(box(0.05, 1.1, W - 0.62, m.glass, front + 0.02, 2.62, 0));
  g.add(box(0.06, 2.45, 0.9, doorM, front + 0.03, 2.2, 0));
  g.add(box(0.06, 1.0, 0.64, m.glass, front + 0.05, 2.62, 0));
  for (const z of [-1.08, 1.08]) { g.add(box(0.06, 0.18, 0.36, m.light, front + 0.02, 1.4, z)); g.add(box(0.06, 0.14, 0.36, m.amber, front + 0.04, 3.02, z * 0.98)); }
  g.add(box(0.3, 0.3, 0.5, m.under, front + 0.05, 0.9, 0));      // coupler

  // underframe, bogies and wheels
  g.add(box(L * 2 - 4, 0.42, W - 0.7, m.under, 0, y0 - 0.12, 0));
  for (const bx of [-L + 2.4, L - 2.4]) {
    g.add(box(2.6, 0.38, W - 0.5, m.under, bx, 0.55, 0));
    for (const wx of [-0.85, 0.85]) for (const z of [-1, 1]) g.add(wheel(m, 0.42, 0.18, bx + wx, 0.42, z * (W / 2 - 0.45)));
  }
  // roof: AC units and a pantograph
  for (const ax of [-5, 4.2]) { const u = slab(2.6, 0.26, 2.1, 0.1, doorM); u.position.set(ax, y1 + bv - 0.02, 0); g.add(u); }
  const rod = (len, x, y, rz) => { const r = new Mesh(new CylinderGeometry(0.035, 0.035, len, 8), m.frame); r.position.set(x, y, 0); r.rotation.z = rz; return r; };
  g.add(box(1.0, 0.12, 1.4, m.frame, -1.2, y1 + bv + 0.06, 0));
  g.add(rod(1.4, -1.0, y1 + 0.75, -0.7)); g.add(rod(1.2, -0.6, y1 + 1.3, 0.55));
  g.add(box(0.12, 0.08, 1.6, m.frame, -1.05, y1 + 1.72, 0));
  // the next car's gangway behind
  g.add(box(0.5, 2.6, W - 0.6, m.under, -L - bv - 0.25, 2.35, 0));
  return g;
}

/* ---------- a soft shadow under the vehicle ---------- */
function shadow(len, wid) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const x = c.getContext("2d"), gr = x.createRadialGradient(64, 64, 4, 64, 64, 64);
  gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(0.55, "rgba(0,0,0,0.22)"); gr.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  const p = new Mesh(new PlaneGeometry(len * 1.18, wid * 1.9), new MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  p.rotation.x = -Math.PI / 2; p.position.y = 0.01;
  return p;
}

/* ---------- the home tiles' objects, in the same materials and light ---------- */
const BLUE = 0x1f5fc4, CREAM = 0xf3efe4, ROAD = 0xc3ccd6;
function rrect(w, h, r) {
  const s = new Shape(), x = w / 2, y = h / 2;
  s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}
function flat(w, d, t, r, material, y = 0) {       // a rounded slab lying flat, its top at y + t
  const m = shell(rrect(w, d, r), t, Math.min(0.06, t / 3), material); m.rotation.x = -Math.PI / 2; m.position.y = y + t / 2; return m;
}
const cyl = (r, h, material, x, y, z, seg = 32) => { const m = new Mesh(new CylinderGeometry(r, r, h, seg), material); m.position.set(x, y, z); return m; };
function pin(color, y0) {                           // a map pin standing on y0
  const g = new Group(), m = mat(color, { roughness: 0.35 });
  const cone = new Mesh(new ConeGeometry(0.62, 1.5, 32), m); cone.rotation.x = Math.PI; cone.position.y = y0 + 0.75; g.add(cone);
  const head = new Mesh(new SphereGeometry(0.78, 32, 24), m); head.position.y = y0 + 1.75; g.add(head);
  const eye = new Mesh(new SphereGeometry(0.32, 24, 16), mat(0xffffff)); eye.position.set(0, y0 + 1.8, -0.6); g.add(eye);
  return g;
}
function person(color, x, z) {                     // a little standing figure: body and head
  const g = new Group(), m = mat(color, { roughness: 0.4 });
  const body = new Mesh(new CylinderGeometry(0.15, 0.2, 0.5, 18), m); body.position.y = 0.3; g.add(body);
  const head = new Mesh(new SphereGeometry(0.15, 18, 12), m); head.position.y = 0.72; g.add(head);
  g.position.set(x, 0.04, z); return g;
}
function route() {                                  // Plan a trip: a route drawn across a map tile, start dot to pin
  const g = new Group(), road = mat(ROAD);
  g.add(flat(6, 6, 0.36, 0.9, mat(0xe6ecf3)));
  g.add(box(5.4, 0.04, 0.55, road, 0, 0.38, 1.4)); g.add(box(0.55, 0.04, 5.4, road, -1.3, 0.38, 0)); g.add(box(0.55, 0.04, 5.4, road, 1.5, 0.38, 0));
  g.add(box(2.4, 0.05, 1.5, mat(0xbfe3c6), -0.1, 0.39, 1.6));             // a park
  const curve = new CatmullRomCurve3([[-2.1, 0.5, -2.1], [-1.3, 0.5, -1.0], [0.2, 0.5, -1.4], [1.5, 0.5, -0.4], [1.5, 0.5, 0.9], [2.0, 0.5, 1.9]].map((p) => new Vector3(...p)));
  g.add(new Mesh(new TubeGeometry(curve, 80, 0.17, 12), mat(BLUE, { roughness: 0.3 })));
  g.add(cyl(0.48, 0.22, mat(0xffffff), -2.1, 0.5, -2.1)); g.add(cyl(0.3, 0.26, mat(BLUE), -2.1, 0.5, -2.1));
  const p = pin(0xe0393e, 0.38); p.position.set(2.0, 0, 1.9); g.add(p);
  return g;
}
function crowdMap() {                               // Crowding map: a folded map with a route coloured green to red
  const g = new Group(), w = 2.3, a = 0.24, run = w * Math.cos(a), lift = w * Math.sin(a);
  const legs = [[0x2e9d57, 0x2e9d57], [0xe8b521, 0xe07b2a], [0xe07b2a, 0xd8343a]];
  const crowd = [[0x2e9d57, [[-0.4, -1.2], [0.5, 1.5]]],
    [0xe8a021, [[-0.6, -1.3], [0.1, -0.9], [0.6, -1.5], [-0.3, 1.5], [0.5, 1.4]]],
    [0xd8343a, [[-0.7, -1.5], [-0.1, -1.2], [0.5, -1.55], [0.75, -0.85], [-0.55, -0.6], [0.15, -0.45], [-0.6, 1.45], [0.05, 1.6], [0.6, 1.3]]]];
  for (let i = 0; i < 3; i++) {
    const p = new Group(); p.position.set((i - 1) * run, lift / 2 + 0.08, 0); p.rotation.z = i % 2 ? -a : a;
    p.add(box(w, 0.08, 4.2, mat(i % 2 ? 0xece8de : CREAM, { roughness: 0.7 }), 0, 0, 0));
    p.add(box(w, 0.03, 0.34, mat(ROAD), 0, 0.055, -1.2)); p.add(box(0.3, 0.03, 4.2, mat(ROAD), 0.4, 0.055, 0));
    p.add(box(w / 2, 0.09, 0.46, mat(legs[i][0]), -w / 4, 0.09, 0.7)); p.add(box(w / 2, 0.09, 0.46, mat(legs[i][1]), w / 4, 0.09, 0.7));
    p.add(box(w, 0.04, 0.6, mat(0xa9d3f0), 0, 0.06, -0.3)); p.add(box(0.9, 0.04, 1.1, mat(0xc4e4c9), -0.5, 0.06, 1.6));   // river, park
    p.add(cyl(0.22, 0.14, mat(0xffffff), -w / 2 + 0.25, 0.1, 0.7, 20));
    const [col, spots] = crowd[i];                   // people standing on the map: few and green where it's quiet, a red crowd where it's packed
    for (const [x, z] of spots) p.add(person(col, x, z));
    g.add(p);
  }
  return g;
}
function clock() {                                  // Best time to travel: a desk alarm clock at ten past ten
  const g = new Group(), body = mat(BLUE, { roughness: 0.3 }), dark = mat(0x1b2733), y = 2.5;
  const rim = new Mesh(new CylinderGeometry(2, 2, 1, 56), body); rim.rotation.x = Math.PI / 2; rim.position.set(0, y, 0); g.add(rim);
  const face = new Mesh(new CylinderGeometry(1.72, 1.72, 0.1, 56), mat(0xfbfbfa, { roughness: 0.5 })); face.rotation.x = Math.PI / 2; face.position.set(0, y, -0.48); g.add(face);
  for (let i = 0; i < 12; i++) {
    const t = (i / 12) * Math.PI * 2, big = i % 3 === 0, k = box(big ? 0.14 : 0.08, big ? 0.36 : 0.22, 0.05, dark, 0, 0, 0);
    k.position.set(Math.sin(t) * 1.42, y + Math.cos(t) * 1.42, -0.55); k.rotation.z = -t; g.add(k);
  }
  const hand = (len, wid, turn) => { const h = new Group(); h.position.set(0, y, -0.6); const m = box(wid, len, 0.05, dark, 0, len / 2 - 0.15, 0); h.add(m); h.rotation.z = -turn; g.add(h); };
  hand(0.95, 0.16, (10 / 12 + 10 / 720) * Math.PI * 2); hand(1.35, 0.11, (10 / 60) * Math.PI * 2);
  const cap = cyl(0.13, 0.1, mat(0xe0393e), 0, y, -0.66, 20); cap.rotation.x = Math.PI / 2; g.add(cap);
  for (const s of [-1, 1]) {
    const bell = new Mesh(new SphereGeometry(0.62, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), body); bell.position.set(s * 1.25, y + 1.62, 0); bell.rotation.z = -s * 0.55; g.add(bell);
    const foot = cyl(0.16, 0.7, dark, s * 1.15, 0.4, 0, 16); foot.rotation.z = s * 0.35; g.add(foot);
  }
  const arc = new Mesh(new TorusGeometry(0.75, 0.09, 10, 28, Math.PI), dark); arc.position.set(0, y + 1.85, 0); g.add(arc);
  return g;
}
function stop() {                                   // Stops and stations: a bus shelter with its stop sign
  const g = new Group(), steel = mat(0xb9bec4, { roughness: 0.35, metalness: 0.6 });
  g.add(flat(7.4, 3.4, 0.18, 0.3, mat(0xd9dde2)));
  for (const x of [-2.3, 2.3]) g.add(cyl(0.09, 3.2, steel, x, 1.78, 1.1, 16));
  g.add(flat(5.4, 2.5, 0.24, 0.25, mat(BLUE, { roughness: 0.35 }), 3.3));
  g.add(box(4.6, 2.1, 0.05, mat(0x9cc3ea, { transparent: true, opacity: 0.45, roughness: 0.05 }), 0, 1.95, 1.15));
  g.add(box(3.2, 0.14, 0.62, mat(0xc4894a, { roughness: 0.7 }), 0, 0.95, 0.65));
  for (const x of [-1.3, 1.3]) g.add(box(0.1, 0.78, 0.5, steel, x, 0.55, 0.65));
  g.add(cyl(0.08, 4.3, steel, 3.2, 2.3, -0.9, 16));
  const sign = new Group(); sign.position.set(3.2, 4.3, -0.9);
  const disc = new Mesh(new CylinderGeometry(0.72, 0.72, 0.1, 40), mat(0xe0393e)); disc.rotation.x = Math.PI / 2; sign.add(disc);
  const inner = new Mesh(new CylinderGeometry(0.5, 0.5, 0.12, 40), mat(0xffffff)); inner.rotation.x = Math.PI / 2; sign.add(inner);
  sign.add(box(0.52, 0.32, 0.05, mat(BLUE), 0, 0.02, -0.08)); sign.add(box(0.34, 0.1, 0.05, mat(0xffffff), 0, 0.08, -0.11));
  g.add(sign);
  return g;
}
const FEAT = { route: [route, 0.55, 0.85], map: [crowdMap, 0.4, 0.6], clock: [clock, 0.38, 0.18], stop: [stop, 0.42, 0.32] };   // model, yaw, camera height

const make = (kind, o) => (FEAT[kind] ? FEAT[kind][0]() : kind === "metro" ? metro(o.stripe) : bus(kind === "bus-ac"));

/* One scene: the vehicle at a three-quarter view from the front left, as in the references. */
function stage(canvas, kind, o = {}) {
  const r = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!o.still });
  r.setPixelRatio(o.dpr || Math.min(2, window.devicePixelRatio || 1));
  r.outputColorSpace = SRGBColorSpace; r.toneMapping = ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  const scene = new Scene();
  const pm = new PMREMGenerator(r);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
  scene.add(new HemisphereLight(0xffffff, 0x8a8f96, 0.35));
  const sun = new DirectionalLight(0xffffff, 1.5); sun.position.set(5, 7, -9); scene.add(sun);
  const cam = new PerspectiveCamera(o.fov || 20, 1, 0.1, 200);
  const rig = new Group(); scene.add(rig);
  let car = null, shade = null, size = new Vector3();
  const yaw = o.yaw ?? FEAT[kind]?.[1] ?? (kind === "metro" ? 0.72 : 0.86);                   // turned to show the front and the left (door) side
  function load(k) {
    if (car) { rig.remove(car); rig.remove(shade); }
    car = make(k, o); const bb = new Box3().setFromObject(car); bb.getSize(size);
    const c = bb.getCenter(new Vector3()); car.position.x -= c.x; if (o.spin) car.position.z -= c.z;   // spin about its middle
    shade = shadow(size.x, size.z); rig.add(shade); rig.add(car);
    rig.rotation.y = yaw; fit();
  }
  function fit() {
    const w = canvas.clientWidth || canvas.width, h = canvas.clientHeight || canvas.height;
    r.setSize(w, h, false); cam.aspect = w / h;
    // aim from the front left, then pull in until the vehicle just fills the frame (pad = margin)
    rig.updateMatrixWorld(true);
    const bb = new Box3().setFromObject(car), c = bb.getCenter(new Vector3());
    const dir = new Vector3(0.18, o.elev ?? FEAT[kind]?.[2] ?? 0.3, -1).normalize(), pad = o.pad ?? 0.08;
    let dist = 40;
    if (o.spin) {                                     // turning: frame the whole sphere it sweeps, so no angle is cut off
      const rad = size.length() / 2, half = MathUtils.degToRad(cam.fov / 2); c.set(0, c.y + 0.15, 0);   // +0.15: it floats
      // across: the full sweep of its length; up and down: its height, plus the depth seen from above and the float
      const across = Math.atan(Math.tan(half) * cam.aspect), up = size.y / 2 + rad * 0.35 + 0.3;
      dist = Math.max(rad / Math.tan(across), up / Math.tan(half)) / (1 - pad);
      cam.position.copy(c).addScaledVector(dir, dist); cam.lookAt(c); cam.updateProjectionMatrix(); return;
    }
    for (let i = 0; i < 4; i++) {
      cam.position.copy(c).addScaledVector(dir, dist); cam.lookAt(c); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      let ext = 0;
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
        const v = new Vector3(x, y, z).project(cam); ext = Math.max(ext, Math.abs(v.x), Math.abs(v.y));
      }
      dist *= ext / (1 - pad);
    }
    cam.position.copy(c).addScaledVector(dir, dist); cam.lookAt(c); cam.updateProjectionMatrix();
  }
  load(kind);
  return { r, scene, cam, rig, get car() { return car; }, get shade() { return shade; }, load, fit, yaw };
}

/* A live vehicle: sways gently, lifts while the map moves under it and settles when it stops. */
function mount(canvas, { kind = "bus", ...o } = {}) {
  const S = stage(canvas, kind, o);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let up = 0, target = 0, raf = 0, t0 = performance.now(), dead = false, lastDraw = 0;
  const frame = (t) => {
    raf = 0; if (dead) return;
    up += (target - up) * 0.18;
    const sway = still ? 0 : Math.sin((t - t0) / 1400) * 0.06, s = (t - t0) / 1000;
    S.rig.rotation.y = S.yaw + (o.spin && !still ? s * 0.5 : sway);          // spin: a slow turn, about 12 s a lap
    S.car.position.y = up * 0.9 + (still ? 0 : o.spin ? 0.25 + Math.sin(s * 1.6) * 0.12 : Math.sin((t - t0) / 600) * 0.03 * up);
    if (o.spin && !still) { const k = 1 - (S.car.position.y - 0.13) * 0.8; S.shade.scale.setScalar(k); S.shade.material.opacity = k; }
    else {
    S.shade.scale.setScalar(1 - up * 0.25); S.shade.material.opacity = 1 - up * 0.45; }
    if (t - lastDraw > 30 || Math.abs(target - up) > 0.002) { S.r.render(S.scene, S.cam); lastDraw = t; }
    if (!still || Math.abs(target - up) > 0.002) raf = requestAnimationFrame(frame);
  };
  const go = () => { if (!raf && !dead && !document.hidden) raf = requestAnimationFrame(frame); };
  const ro = new ResizeObserver(() => { S.fit(); S.r.render(S.scene, S.cam); }); ro.observe(canvas);
  const vis = () => (document.hidden ? (cancelAnimationFrame(raf), (raf = 0)) : go());
  document.addEventListener("visibilitychange", vis);
  S.r.render(S.scene, S.cam); go();
  return {
    setKind(k) { S.load(k); S.r.render(S.scene, S.cam); go(); },
    lift(on) { target = on ? 1 : 0; go(); },
    destroy() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener("visibilitychange", vis); S.r.dispose(); S.r.forceContextLoss?.(); },
  };
}

/* A still image of a vehicle, for icons and map pins. */
function snapshot(kind, w, h, o = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; c.style.width = `${w}px`; c.style.height = `${h}px`;
  document.body.appendChild(c);
  const S = stage(c, kind, { ...o, still: true, dpr: 1 });
  S.r.render(S.scene, S.cam);
  const url = c.toDataURL("image/png");
  S.r.dispose(); c.remove();
  return url;
}

window.Vehicles3D = { mount, snapshot };
