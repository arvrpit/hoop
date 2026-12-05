// The reward for finishing a piece (SPEC §14, 2026-12-05): a zip of it to keep and use elsewhere.
//   piece.glb            the stitches as a flat 3D patch at true size (colour with transparency,
//                        plus relief as a normal map), lying flat with the stitches facing up
//   piece.usdz           the same model for iPhone/iPad AR Quick Look and Mac Preview
//   piece.png            top view of the stitches only, on a transparent background
//   piece-on-fabric.png  top view of the piece in its hoop, on the fabric
//   normal.png           the stitches' relief as a normal map
//   README.txt           what each file is
// Made from the same bake the products used (render/bake/bakeStitches.ts), so no new dependencies.
import type { RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js';
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { camera } from '../../state/camera';
import { bakeStitches } from '../bake/bakeStitches';
import { stitchLayer } from '../hoop/layerStore';
import { guideUniforms } from '../hoop/uniforms';

/** The canvas's state, lent by a component inside it (like the swatch renderer). */
let canvasState: (() => RootState) | null = null;
export function setExportCanvas(get: (() => RootState) | null): void {
  canvasState = get;
}

const PX = 2048; // the bake's size

export interface ZipInfo {
  title: string;
  sizeMm: number; // the hoop square the bake covers
  verdict: string;
  total: number;
  perfectTechnique: boolean;
}

/** Build the zip. Needs the hoop view on screen (the stitches are baked from it). */
export async function buildPieceZip(info: ZipInfo): Promise<Uint8Array> {
  const state = canvasState?.();
  if (!state) throw new Error('The hoop is not on screen');
  const gl = state.gl;
  const bake = bakeStitches(gl, info.sizeMm);
  const colour = toCanvas(readMap(gl, bake.albedo, 'colour'));
  const normal = toCanvas(readMap(gl, bake.normal, 'normal'));
  const onFabric = captureHoop(state);

  const scene = patchScene(colour, normal, info.sizeMm, info.title);
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
  const usdz = await new USDZExporter().parseAsync(scene, { maxTextureSize: PX });
  disposeScene(scene);

  return zipSync(
    {
      'piece.glb': new Uint8Array(glb),
      'piece.usdz': usdz,
      'piece.png': await png(colour),
      'piece-on-fabric.png': await png(onFabric),
      'normal.png': await png(normal),
      'README.txt': strToU8(readme(info)),
    },
    { level: 0 }, // everything inside is compressed already
  );
}

/** Save bytes as a file (the browser's download). */
export function downloadBytes(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * A baked map as 8-bit RGBA rows, top row first. The bake is premultiplied by coverage:
 * colour comes out un-premultiplied in sRGB with coverage as alpha; normals come out
 * un-premultiplied and opaque, flat where there are no stitches.
 */
function readMap(gl: THREE.WebGLRenderer, tex: THREE.Texture, kind: 'colour' | 'normal'): Uint8ClampedArray {
  const rt = new THREE.WebGLRenderTarget(PX, PX, { depthBuffer: false });
  rt.texture.colorSpace = kind === 'colour' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader:
      kind === 'colour'
        ? `uniform sampler2D map; varying vec2 vUv;
           void main() {
             vec4 t = texture2D(map, vUv);
             gl_FragColor = vec4(t.a > 1e-3 ? t.rgb / t.a : vec3(0.0), clamp(t.a, 0.0, 1.0));
             #include <colorspace_fragment>
           }`
        : `uniform sampler2D map; varying vec2 vUv;
           void main() {
             vec4 t = texture2D(map, vUv);
             gl_FragColor = vec4(t.a > 1e-3 ? t.xyz / t.a : vec3(0.5, 0.5, 1.0), 1.0);
           }`,
    depthTest: false,
    depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const scene = new THREE.Scene().add(quad);
  const prev = gl.getRenderTarget();
  gl.setRenderTarget(rt);
  gl.render(scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
  const raw = new Uint8Array(PX * PX * 4);
  gl.readRenderTargetPixels(rt, 0, 0, PX, PX, raw);
  gl.setRenderTarget(prev);
  rt.dispose();
  mat.dispose();
  quad.geometry.dispose();
  // GL rows run bottom-up; images run top-down.
  const out = new Uint8ClampedArray(PX * PX * 4);
  const row = PX * 4;
  for (let y = 0; y < PX; y++) out.set(raw.subarray((PX - 1 - y) * row, (PX - y) * row), y * row);
  return out;
}

function toCanvas(px: Uint8ClampedArray): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  c.getContext('2d')!.putImageData(new ImageData(px as ImageDataArray, PX, PX), 0, 0);
  return c;
}

/** The hoop view framed on the whole hoop, without the design guide, as a square picture. */
function captureHoop(state: RootState): HTMLCanvasElement {
  const view = { zoom: camera.view.zoom, focus: { ...camera.view.focus } };
  const guide = guideUniforms.uGuideOn.value;
  camera.jumpTo({ zoom: 1, focus: { x: 0, y: 0 } });
  guideUniforms.uGuideOn.value = 0;
  stitchLayer.finishAnimations();
  state.advance(performance.now()); // one whole frame (shadow pass included), drawn now
  const src = state.gl.domElement;
  const side = Math.min(src.width, src.height);
  const out = document.createElement('canvas');
  out.width = out.height = side;
  out
    .getContext('2d')!
    .drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, side, side);
  camera.jumpTo(view);
  guideUniforms.uGuideOn.value = guide;
  state.invalidate();
  return out;
}

/** A flat square at true size (metres), lying on the ground with the stitches facing up. */
function patchScene(colour: HTMLCanvasElement, normal: HTMLCanvasElement, sizeMm: number, name: string) {
  const map = new THREE.CanvasTexture(colour);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = new THREE.CanvasTexture(normal);
  const mat = new THREE.MeshStandardMaterial({
    name: 'Embroidery',
    map,
    normalMap,
    transparent: true,
    alphaTest: 0.02,
    roughness: 0.6,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sizeMm / 1000, sizeMm / 1000), mat);
  mesh.name = name;
  mesh.rotation.x = -Math.PI / 2;
  const scene = new THREE.Scene();
  scene.add(mesh);
  return scene;
}

function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.map?.dispose();
    mat.normalMap?.dispose();
    mat.dispose();
  });
}

function png(c: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) =>
        b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('PNG failed')),
      'image/png',
    ),
  );
}

function readme(i: ZipInfo): string {
  const mm = Math.round(i.sizeMm);
  const perMm = Math.round((PX / i.sizeMm) * 10) / 10;
  return `${i.title}, stitched in Hoop
Verdict: ${i.verdict} (${Math.round(i.total * 10) / 10} out of 30)${i.perfectTechnique ? ', perfect technique' : ''}

piece.glb             The embroidery as a 3D patch at true size (${mm} x ${mm} mm), lying flat with the
                      stitches facing up. Colour with transparency, and the stitches' relief as a normal
                      map. Opens in Blender, Spline, three.js, Windows 3D Viewer and most web 3D viewers.
piece.usdz            The same model for iPhone and iPad (AR Quick Look: place it on a table) and Mac Preview.
piece.png             Top view of the stitches only, on a transparent background
                      (${PX} x ${PX} px, ${mm} mm across, ${perMm} px per mm).
piece-on-fabric.png   Top view of the piece in its hoop, on the fabric.
normal.png            The stitches' relief as a normal map (OpenGL convention), for your own material.
`;
}
