// Objetos 3D dentro de la pizarra. Three.js se carga solo cuando hay un objeto 3D.
// Un único renderizador WebGL dibuja cada objeto a su tamaño y el resultado se copia
// a un mapa de bits por elemento, que el lienzo 2D pinta como una imagen más.
import type * as T from 'three';
import type { Asset, Model3DEl, Model3DSource } from '../model/types';
import { compile } from './expr';

type Three = typeof T;
let THREE: Three | null = null;
let loading: Promise<Three> | null = null;
let renderer: T.WebGLRenderer | null = null;
let webglFailed = false;
let onReady: () => void = () => {};
export function on3DReady(fn: () => void) { onReady = fn; }

interface Built { group: T.Object3D; radius: number; note?: string }
const built = new Map<string, Built | 'loading' | { error: string }>();
const bitmaps = new Map<string, { key: string; canvas: HTMLCanvasElement }>();

async function loadThree(): Promise<Three> {
  if (THREE) return THREE;
  if (!loading) loading = import('three').then((m) => { THREE = m; return m; });
  return loading;
}

function sourceKey(el: Model3DEl): string {
  return JSON.stringify([el.source, el.color, el.wire, el.axes]);
}

function label(three: Three, text: string, color: string): T.Sprite {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '500 44px "Atkinson Hyperlegible Mono", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color; g.fillText(text, 32, 34);
  const tex = new three.CanvasTexture(c);
  const s = new three.Sprite(new three.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.setScalar(0.34);
  return s;
}

/** Ejes en convención matemática (z hacia arriba): mate (x, y, z) → three (x, z, −y). */
function axes(three: Three, len: number, ink: string): T.Object3D {
  const g = new three.Group();
  const mat = new three.LineBasicMaterial({ color: ink });
  const dirs: [string, T.Vector3][] = [['x', new three.Vector3(1, 0, 0)], ['y', new three.Vector3(0, 0, -1)], ['z', new three.Vector3(0, 1, 0)]];
  for (const [name, d] of dirs) {
    const geo = new three.BufferGeometry().setFromPoints([d.clone().multiplyScalar(-len * 0.25), d.clone().multiplyScalar(len)]);
    g.add(new three.Line(geo, mat));
    const l = label(three, name, ink); l.position.copy(d.clone().multiplyScalar(len * 1.09)); g.add(l);
  }
  return g;
}

function solidGeometry(three: Three, solid: string): { geo: T.BufferGeometry; flat: boolean } {
  switch (solid) {
    case 'esfera': return { geo: new three.SphereGeometry(1, 48, 32), flat: false };
    case 'cilindro': return { geo: new three.CylinderGeometry(0.7, 0.7, 1.6, 48), flat: false };
    case 'cono': return { geo: new three.ConeGeometry(0.8, 1.7, 48), flat: false };
    case 'toro': return { geo: new three.TorusGeometry(0.75, 0.3, 24, 64), flat: false };
    case 'tetraedro': return { geo: new three.TetrahedronGeometry(1.15), flat: true };
    case 'octaedro': return { geo: new three.OctahedronGeometry(1.1), flat: true };
    case 'prisma': return { geo: new three.CylinderGeometry(0.85, 0.85, 1.5, 6), flat: true };
    default: return { geo: new three.BoxGeometry(1.3, 1.3, 1.3), flat: true };
  }
}

function buildSolid(three: Three, el: Model3DEl, ink: string): Built {
  const src = el.source as Extract<Model3DSource, { kind: 'solid' }>;
  const { geo, flat } = solidGeometry(three, src.solid);
  const g = new three.Group();
  const mat = new three.MeshStandardMaterial({ color: el.color, roughness: 0.62, metalness: 0.02, flatShading: flat, transparent: el.wire, opacity: el.wire ? 0.1 : 1, depthWrite: !el.wire, side: three.DoubleSide });
  const mesh = new three.Mesh(geo, mat);
  if (src.solid === 'toro') mesh.rotation.x = Math.PI / 2;
  g.add(mesh);
  const edges = new three.LineSegments(new three.EdgesGeometry(geo, flat ? 1 : 28), new three.LineBasicMaterial({ color: el.wire ? el.color : ink }));
  edges.rotation.copy(mesh.rotation);
  g.add(edges);
  if (!flat && el.wire) {
    const w = new three.LineSegments(new three.WireframeGeometry(geo), new three.LineBasicMaterial({ color: el.color, transparent: true, opacity: 0.35 }));
    w.rotation.copy(mesh.rotation); g.add(w);
  }
  return { group: g, radius: 1.25 };
}

function buildSurface(three: Three, el: Model3DEl, ink: string): Built {
  const src = el.source as Extract<Model3DSource, { kind: 'surface' }>;
  const f = compile(src.expr);
  const N = 56, r = src.range;
  const vals = new Float32Array((N + 1) * (N + 1));
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const v = f(-r + (2 * r * i) / N, -r + (2 * r * j) / N);
    vals[j * (N + 1) + i] = v;
    if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  if (!Number.isFinite(lo)) throw new Error('La función no da valores reales en ese rango');
  // recorte de valores extremos (asíntotas) para que la figura no se aplaste
  const span0 = hi - lo;
  const clampHi = span0 > r * 12 ? r * 3 : hi, clampLo = span0 > r * 12 ? -r * 3 : lo;
  const span = Math.max(1e-6, clampHi - clampLo);
  const zScale = span > 2 * r ? (2 * r) / span : 1; // z se ajusta a la caja solo si se sale
  const k = 1 / r; // normaliza a un cubo de lado 2
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cLow = new three.Color('#18327E'), cHigh = new three.Color(el.color), c = new three.Color();
  const ok: boolean[] = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const raw = vals[j * (N + 1) + i];
    const fin = Number.isFinite(raw);
    const v = fin ? Math.max(clampLo, Math.min(clampHi, raw)) : clampLo;
    ok.push(fin && raw >= clampLo - 1e-9 && raw <= clampHi + 1e-9);
    const x = -r + (2 * r * i) / N, y = -r + (2 * r * j) / N;
    const mid = (clampHi + clampLo) / 2;
    pos.push(x * k, (v - (zScale < 1 ? mid : 0)) * zScale * k, -y * k);
    c.copy(cLow).lerp(cHigh, (v - clampLo) / span); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, d = a + N + 1, e = d + 1;
    if (ok[a] && ok[b] && ok[d] && ok[e]) idx.push(a, d, b, b, d, e);
  }
  const geo = new three.BufferGeometry();
  geo.setAttribute('position', new three.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new three.Float32BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const g = new three.Group();
  g.add(new three.Mesh(geo, new three.MeshStandardMaterial({ vertexColors: true, side: three.DoubleSide, roughness: 0.7, metalness: 0, transparent: el.wire, opacity: el.wire ? 0.12 : 1, depthWrite: !el.wire, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  // malla de líneas cada 4 celdas, como el rayado de la hoja
  const lines: number[] = [];
  const P = (i: number, j: number) => { const o = (j * (N + 1) + i) * 3; return [pos[o], pos[o + 1], pos[o + 2]]; };
  for (let j = 0; j <= N; j += 4) for (let i = 0; i < N; i++) if (ok[j * (N + 1) + i] && ok[j * (N + 1) + i + 1]) lines.push(...P(i, j), ...P(i + 1, j));
  for (let i = 0; i <= N; i += 4) for (let j = 0; j < N; j++) if (ok[j * (N + 1) + i] && ok[(j + 1) * (N + 1) + i]) lines.push(...P(i, j), ...P(i, j + 1));
  const lg = new three.BufferGeometry(); lg.setAttribute('position', new three.Float32BufferAttribute(lines, 3));
  g.add(new three.LineSegments(lg, new three.LineBasicMaterial({ color: ink, transparent: true, opacity: el.wire ? 0.9 : 0.42 })));
  return { group: g, radius: 1.5, note: zScale < 1 ? 'z a escala' : undefined };
}

async function buildFile(three: Three, el: Model3DEl, assets: Record<string, Asset>, ink: string): Promise<Built> {
  const src = el.source as Extract<Model3DSource, { kind: 'file' }>;
  const asset = assets[src.asset];
  if (!asset) throw new Error('Falta el archivo del modelo');
  const buf = await (await fetch(asset.data)).arrayBuffer();
  let obj: T.Object3D;
  const plain = () => new three.MeshStandardMaterial({ color: el.color, roughness: 0.6, metalness: 0.05, side: three.DoubleSide, wireframe: el.wire });
  if (src.format === 'stl') {
    const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
    const geo = new STLLoader().parse(buf); geo.computeVertexNormals();
    obj = new three.Mesh(geo, plain());
    obj.rotation.x = -Math.PI / 2; // STL suele venir con z hacia arriba
  } else if (src.format === 'obj') {
    const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
    obj = new OBJLoader().parse(new TextDecoder().decode(buf));
    obj.traverse((o) => { if ((o as T.Mesh).isMesh) (o as T.Mesh).material = plain(); });
  } else {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    obj = gltf.scene;
    if (el.wire) obj.traverse((o) => { const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined; if (m && 'wireframe' in m) m.wireframe = true; });
  }
  const wrap = new three.Group(); wrap.add(obj);
  const box = new three.Box3().setFromObject(wrap);
  const size = box.getSize(new three.Vector3()), center = box.getCenter(new three.Vector3());
  const s = 2 / Math.max(size.x, size.y, size.z, 1e-6);
  obj.position.sub(center); wrap.scale.setScalar(s);
  void ink;
  return { group: wrap, radius: 1.35 };
}

function ensureBuilt(el: Model3DEl, assets: Record<string, Asset>, ink: string): Built | null | { error: string } {
  const key = sourceKey(el) + ink;
  const b = built.get(key);
  if (b === 'loading') return null;
  if (b) return b;
  built.set(key, 'loading');
  void loadThree().then(async (three) => {
    try {
      const made = el.source.kind === 'solid' ? buildSolid(three, el, ink) : el.source.kind === 'surface' ? buildSurface(three, el, ink) : await buildFile(three, el, assets, ink);
      if (el.axes) made.group.add(axes(three, made.radius * 1.05, ink));
      built.set(key, made);
    } catch (e) {
      built.set(key, { error: e instanceof Error ? e.message : 'No se pudo cargar el modelo' });
    }
    if (built.size > 40) { const first = built.keys().next().value!; if (first !== key) built.delete(first); }
    onReady();
  });
  return null;
}

function getRenderer(three: Three): T.WebGLRenderer | null {
  if (renderer || webglFailed) return renderer;
  try {
    renderer = new three.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setClearColor(0x000000, 0);
  } catch { webglFailed = true; }
  return renderer;
}

export interface Draw3DResult { canvas: HTMLCanvasElement | null; status: 'ok' | 'loading' | 'error'; message?: string }

/** Devuelve el mapa de bits del objeto a pw×ph píxeles, o su estado si aún no está. */
export function get3D(el: Model3DEl, assets: Record<string, Asset>, pw: number, ph: number, ink: string): Draw3DResult {
  pw = Math.max(16, Math.min(1600, Math.round(pw))); ph = Math.max(16, Math.min(1600, Math.round(ph)));
  const key = sourceKey(el) + ink + [el.theta.toFixed(3), el.phi.toFixed(3), el.dist.toFixed(3), pw, ph].join();
  const bm = bitmaps.get(el.id);
  if (bm && bm.key === key) return { canvas: bm.canvas, status: 'ok' };
  const b = ensureBuilt(el, assets, ink);
  if (!b || !THREE) return { canvas: bm?.canvas ?? null, status: 'loading' };
  if ('error' in b) return { canvas: null, status: 'error', message: b.error };
  const three = THREE;
  const r = getRenderer(three);
  if (!r) return { canvas: null, status: 'error', message: 'Este dispositivo no admite 3D (WebGL)' };

  const scene = new three.Scene();
  scene.add(b.group);
  scene.add(new three.HemisphereLight(0xffffff, 0x8a93a6, 1.15));
  const cam = new three.PerspectiveCamera(32, pw / ph, 0.05, 100);
  const d = b.radius * el.dist * 3.4;
  cam.position.set(d * Math.cos(el.phi) * Math.sin(el.theta), d * Math.sin(el.phi), d * Math.cos(el.phi) * Math.cos(el.theta));
  cam.lookAt(0, 0, 0);
  const key1 = new three.DirectionalLight(0xffffff, 1.9);
  key1.position.copy(cam.position).add(new three.Vector3(1.5, 3, 1));
  scene.add(key1);
  r.setSize(pw, ph, false);
  r.render(scene, cam);
  scene.remove(b.group);

  const canvas = bm?.canvas ?? document.createElement('canvas');
  canvas.width = pw; canvas.height = ph;
  canvas.getContext('2d')!.drawImage(r.domElement, 0, 0);
  bitmaps.set(el.id, { key, canvas });
  return { canvas, status: 'ok' };
}

/** Para exportar: espera a que el objeto esté listo. */
export async function ensure3D(el: Model3DEl, assets: Record<string, Asset>, ink: string): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const s = get3D(el, assets, 64, 64, ink).status;
    if (s !== 'loading') return;
    await new Promise((r) => setTimeout(r, 50));
  }
}

export function forget3D(id: string) { bitmaps.delete(id); }
