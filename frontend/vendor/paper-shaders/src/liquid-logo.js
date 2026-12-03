/* Seat Signal's logo with its signal bars and seat in patterned liquid chrome: Paper Shaders' Liquid Metal
   (github.com/paper-design/shaders, Apache-2.0) on the glyph's shape, over the logo's blue tile (drawn in CSS).
   Without WebGL 2 the SVG logo stays. Still (no motion) for people who ask for reduced motion. */
import { ShaderMount, liquidMetalFragmentShader, toProcessedLiquidMetal, getShaderColorFromString, ShaderFitOptions } from "@paper-design/shaders";

// the glyph alone, in the tile's own 48 x 48 frame, so the chrome lands exactly where the white glyph was
const MASK = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 48 48"><g fill="#000">
<rect x="9" y="27" width="6" height="10" rx="2"/><rect x="18" y="19" width="6" height="18" rx="2"/>
<path d="M27 12.6c0-1.4 1.2-2.4 2.6-2.2l2 .3c1.1.2 1.9 1.1 1.9 2.2V25H38c1.7 0 3 1.3 3 3s-1.3 3-3 3H29a2 2 0 0 1-2-2z"/></g>
<path d="M29.5 31v5M37 31v5" stroke="#000" stroke-width="2.6" stroke-linecap="round"/></svg>`;

async function start() {
  const spots = [...document.querySelectorAll(".lm")];
  if (!spots.length || !document.createElement("canvas").getContext("webgl2")) return;
  const { pngBlob } = await toProcessedLiquidMetal(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(MASK)}`);
  const img = new Image(); img.src = URL.createObjectURL(pngBlob); await img.decode();
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const el of spots) {
    new ShaderMount(el, liquidMetalFragmentShader, {
      u_image: img, u_isImage: true, u_shape: 0,
      u_colorBack: getShaderColorFromString("#00000000"), u_colorTint: getShaderColorFromString("#ffffff"),
      u_repetition: 5, u_softness: 0.05, u_shiftRed: 0.3, u_shiftBlue: 0.3, u_distortion: 0.07, u_contour: 0.4, u_angle: 70,
      u_fit: ShaderFitOptions.contain, u_scale: 1, u_rotation: 0, u_offsetX: 0, u_offsetY: 0,
      u_originX: 0.5, u_originY: 0.5, u_worldWidth: 0, u_worldHeight: 0,
    }, undefined, still ? 0 : 1, 0, 2, undefined, ["u_image"]);
    el.classList.add("on");
  }
}
(window.requestIdleCallback || setTimeout)(() => start().catch(() => {}));
