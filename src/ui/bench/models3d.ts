// Realistic-looking 3D models for the bench, generated from the same board/module definitions as the flat view.
// Every hole, pin and socket is placed at the coordinates of its definition (mm; board x → 3D x, board y → 3D z),
// so what is drawn, what is picked and what is connected electrically coincide. Detail comes from textures drawn
// once into canvases and from a few low-polygon meshes (instanced where repeated): no shadow maps, no per-frame
// work, suitable for integrated graphics.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { BoardDef, HoleDef, MODULES, PITCH } from '../../bench/boards';

export type Bin = Array<{ dispose(): void }>;
export type MatFn = (color: string, opts?: { emissive?: string; ei?: number; rough?: number; metal?: number; transparent?: number }) => THREE.MeshStandardMaterial;

/** heights (mm) of the bench: the board's top surface is at BOARD_TOP for every board */
export const BOARD_TOP = 1.6;
/** a stand-alone solderless breadboard is 8.5 mm thick; it stands on the table */
export const BREADBOARD_T = 8.5;
export const TABLE_GENERIC = BOARD_TOP - BREADBOARD_T;
/** Arduino Uno: PCB 1.6 mm on 1.5 mm solder joints, female headers 8.5 mm */
const UNO_PCB = 1.6;
const UNO_LIFT = 1.5;
const HEADER_H = 8.5;
/** height of the top of the Uno's header sockets (where a jumper wire ends) */
export function unoHeaderTop(builtIn: boolean): number {
  return (builtIn ? 0 : TABLE_GENERIC) + UNO_LIFT + UNO_PCB + HEADER_H;
}
/** Raspberry Pi Pico on male headers: plastic spacer 2.5 mm, PCB 1 mm */
const PICO_SPACER = 2.5;
const PICO_PCB = 1;

/** small deterministic generator (stable textures between renders) */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function canvasTex(cv: HTMLCanvasElement, aniso = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

// ───────────── scene environment ─────────────

/** image-based lighting from a generated studio room (no files), a soft vertical background gradient */
export function environment(renderer: THREE.WebGLRenderer, scene: THREE.Scene): Bin {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  room.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mm = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mm)) mm.forEach((x) => x.dispose());
    else mm?.dispose();
  });
  scene.environment = env;
  scene.environmentIntensity = 0.55;
  const cv = document.createElement('canvas');
  cv.width = 4;
  cv.height = 256;
  const g = cv.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#3b4a5c');
  gr.addColorStop(0.55, '#26313e');
  gr.addColorStop(1, '#161d26');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 256);
  const bg = canvasTex(cv, 1);
  scene.background = bg;
  return [env, bg];
}

/** a soft dark patch under an object standing on a surface (fake contact shadow / ambient occlusion) */
export function contactShadow(bin: Bin, w: number, d: number, at: THREE.Vector3, strength = 0.55, spread = 14): THREE.Mesh {
  const cv = document.createElement('canvas');
  const s = 4; // px per mm
  cv.width = Math.ceil((w + 2 * spread) * s);
  cv.height = Math.ceil((d + 2 * spread) * s);
  const g = cv.getContext('2d')!;
  // the blur comes from the canvas shadow of a shape drawn outside the canvas (works in every browser)
  const off = cv.width * 2;
  g.shadowColor = `rgba(0,0,0,${strength})`;
  g.shadowBlur = spread * s * 0.9;
  g.shadowOffsetX = off;
  g.fillStyle = '#000';
  g.beginPath();
  g.roundRect(spread * s * 0.75 - off, spread * s * 0.75, cv.width - spread * s * 1.5, cv.height - spread * s * 1.5, spread * s * 0.5);
  g.fill();
  const tex = canvasTex(cv, 1);
  const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
  const geo = new THREE.PlaneGeometry(w + 2 * spread, d + 2 * spread);
  geo.rotateX(-Math.PI / 2);
  bin.push(tex, m, geo);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.copy(at);
  mesh.renderOrder = -1;
  return mesh;
}

/** a wooden lab table top with a fine grain */
export function tableMaterial(bin: Bin): THREE.MeshStandardMaterial {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 512;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#6b5a47';
  g.fillRect(0, 0, 512, 512);
  const r = rng(7);
  for (let k = 0; k < 140; k++) {
    const y = r() * 512;
    g.strokeStyle = `rgba(${r() < 0.5 ? '40,28,18' : '150,128,100'},${0.05 + r() * 0.08})`;
    g.lineWidth = 1 + r() * 3;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin((x + k * 37) / 70) * 4);
    g.stroke();
  }
  const tex = canvasTex(cv, 4);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0 });
  bin.push(tex, m);
  return m;
}

// ───────────── the board's top surface ─────────────

/**
 * The board's top drawn once into a texture: plastic blocks with a faint moulding texture and soft edges, the
 * centre channel of every terminal block, recessed square sockets (dark opening, lit lower lip, shaded upper lip),
 * bus stripes with their polarity marks, and the printed labels. Positions come from the board definition only.
 */
export function boardTexture(board: BoardDef, maxAniso: number): { tex: THREE.CanvasTexture; scale: number } {
  const scale = Math.min(10, 3600 / Math.max(board.w + 4, board.h + 4));
  const cv = document.createElement('canvas');
  cv.width = Math.ceil((board.w + 4) * scale);
  cv.height = Math.ceil((board.h + 4) * scale);
  const g = cv.getContext('2d')!;
  const X = (x: number) => (x + 2) * scale;
  const S = (v: number) => v * scale;
  // base: NI prototyping board (cream PCB) or a breadboard's white plastic
  g.fillStyle = board.builtIn ? '#e6e0cf' : '#f1efe7';
  g.fillRect(0, 0, cv.width, cv.height);
  // faint moulding / laminate texture
  const r = rng(board.id.length * 977 + 13);
  for (let k = 0; k < (cv.width * cv.height) / 90; k++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.05)';
    g.fillRect(r() * cv.width, r() * cv.height, 1 + r() * 2, 1 + r() * 2);
  }
  // blocks: a soft shadow below each raised block
  for (const z of board.zones) {
    const plastic = z.kind === 'breadboard';
    g.save();
    if (plastic || z.kind === 'strip') {
      g.shadowColor = 'rgba(40,30,10,0.28)';
      g.shadowBlur = S(0.9);
      g.shadowOffsetY = S(0.35);
    }
    g.fillStyle = plastic ? '#f8f7f2' : z.kind === 'strip' ? '#ece9e0' : z.kind === 'leds' ? '#2f3237' : '#e4e4e0';
    g.beginPath();
    g.roundRect(X(z.x), X(z.y), S(z.w), S(z.h), S(0.8));
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(120,110,90,0.45)';
    g.lineWidth = S(0.18);
    g.stroke();
    // centre channel of a terminal block (between columns e and f)
    if (plastic && z.label && Math.abs(z.w - 13 * PITCH) < 0.5) {
      const cx = z.x + 1.5 + 5.5 * PITCH;
      const gr = g.createLinearGradient(X(cx - 0.9), 0, X(cx + 0.9), 0);
      gr.addColorStop(0, 'rgba(90,80,60,0.42)');
      gr.addColorStop(0.5, 'rgba(150,140,120,0.25)');
      gr.addColorStop(1, 'rgba(255,255,255,0.35)');
      g.fillStyle = gr;
      g.fillRect(X(cx - 0.9), X(z.y + 0.4), S(1.8), S(z.h - 0.8));
    }
    if (z.label && z.kind === 'strip') {
      g.fillStyle = '#2d3640';
      g.font = `bold ${S(1.6)}px sans-serif`;
      g.textAlign = 'center';
      g.fillText(z.label, X(z.x + z.w / 2), X(z.y - 0.8));
    }
  }
  // bus stripes and their polarity marks
  const byGroup = new Map<string, HoleDef[]>();
  for (const h of board.holes) {
    const gd = board.groups[h.group];
    if (gd?.kind !== 'bus') continue;
    if (!byGroup.has(gd.id)) byGroup.set(gd.id, []);
    byGroup.get(gd.id)!.push(h);
  }
  for (const [gid, hs] of byGroup) {
    const gd = board.groups[gid];
    const left = /:0(:|$)/.test(gid);
    const col = gd.tint === 'red' ? '#c62828' : '#1565c0';
    const x = hs[0].x + (left ? -1.35 : 1.35);
    const y0 = Math.min(...hs.map((h) => h.y)) - 0.8;
    const y1 = Math.max(...hs.map((h) => h.y)) + 0.8;
    g.strokeStyle = col;
    g.lineWidth = S(0.32);
    g.beginPath();
    g.moveTo(X(x), X(y0));
    g.lineTo(X(x), X(y1));
    g.stroke();
    g.fillStyle = col;
    g.font = `bold ${S(1.7)}px sans-serif`;
    g.textAlign = 'center';
    g.fillText(gd.tint === 'red' ? '+' : '−', X(x), X(y0 - 0.6));
    g.fillText(gd.tint === 'red' ? '+' : '−', X(x), X(y1 + 1.9));
  }
  // sockets: funnel, opening, lit lower lip (light from the upper left)
  for (const h of board.holes) {
    g.fillStyle = '#d2cdbf';
    g.fillRect(X(h.x - 0.68), X(h.y - 0.68), S(1.36), S(1.36));
    g.fillStyle = '#a49e90';
    g.fillRect(X(h.x - 0.56), X(h.y - 0.56), S(1.12), S(0.22));
    g.fillStyle = '#1d1e21';
    g.fillRect(X(h.x - 0.45), X(h.y - 0.45), S(0.9), S(0.9));
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(X(h.x - 0.45), X(h.y + 0.47), S(0.9), S(0.16));
    g.fillStyle = 'rgba(140,140,140,0.55)';
    g.fillRect(X(h.x - 0.25), X(h.y + 0.1), S(0.5), S(0.12)); // spring contact glint
  }
  g.fillStyle = '#2d3640';
  for (const l of board.labels) {
    g.font = `${(l.size ?? 1.6) * scale}px sans-serif`;
    g.textAlign = l.anchor === 'middle' ? 'center' : l.anchor === 'end' ? 'right' : 'left';
    g.fillText(l.text, X(l.x), X(l.y));
  }
  const tex = canvasTex(cv, maxAniso);
  return { tex, scale };
}

// ───────────── NI ELVIS II+ workstation ─────────────

/** the workstation: a rounded slate-blue enclosure with a light top deck and a recessed bay holding the board */
export function workstation(bin: Bin, M: MatFn, x0: number, x1: number, z0: number, z1: number, height: number, board: BoardDef): THREE.Group {
  const grp = new THREE.Group();
  const W = x1 - x0;
  const D = z1 - z0;
  const body = new RoundedBoxGeometry(W, height - 1.2, D, 4, 6);
  bin.push(body);
  const bm = new THREE.Mesh(body, M('#2b3a52', { rough: 0.5, metal: 0.15 }));
  bm.position.set((x0 + x1) / 2, -1.2 - (height - 1.2) / 2, (z0 + z1) / 2);
  grp.add(bm);
  // top deck plate
  const top = new RoundedBoxGeometry(W - 8, 2.4, D - 8, 2, 1.1);
  bin.push(top);
  const tm = new THREE.Mesh(top, M('#c9cdd3', { rough: 0.62, metal: 0.25 }));
  tm.position.set((x0 + x1) / 2, -1.2, (z0 + z1) / 2);
  grp.add(tm);
  // bay around the prototyping board: a dark frame
  const fw = 3.2;
  const fh = 1.4;
  const frame = M('#39414d', { rough: 0.55, metal: 0.2 });
  const bw = board.w + 4;
  const bd = board.h + 4;
  const parts: Array<[number, number, number, number]> = [
    [board.w / 2, -2 - fw / 2, bw + 2 * fw, fw],
    [board.w / 2, board.h + 2 + fw / 2, bw + 2 * fw, fw],
    [-2 - fw / 2, board.h / 2, fw, bd],
    [board.w + 2 + fw / 2, board.h / 2, fw, bd],
  ];
  for (const [cx, cz, w, d] of parts) {
    const geo = new RoundedBoxGeometry(w, fh, d, 1, 0.5);
    bin.push(geo);
    const m = new THREE.Mesh(geo, frame);
    m.position.set(cx, fh / 2, cz);
    grp.add(m);
  }
  // four screws in the deck corners
  const sg = new THREE.CylinderGeometry(1.6, 1.6, 0.5, 20);
  bin.push(sg);
  const sm = M('#9aa1aa', { rough: 0.3, metal: 0.9 });
  for (const [x, z] of [
    [x0 + 9, z0 + 9],
    [x1 - 9, z0 + 9],
    [x0 + 9, z1 - 9],
    [x1 - 9, z1 - 9],
  ]) {
    const s = new THREE.Mesh(sg, sm);
    s.position.set(x, 0.15, z);
    grp.add(s);
  }
  return grp;
}

/** a BNC jack: knurled nickel shell, bayonet pins, white insulator, gold centre pin */
/** the classic bench's instrument terminal strip: a graphite panel standing on the table, its top at y = 0, where
 *  the banana jacks of the supply, generator, scope and DMM are mounted (the jacks keep their board coordinates) */
export function terminalStrip(bin: Bin, M: MatFn, x0: number, x1: number, z0: number, z1: number, tableY: number): THREE.Group {
  const g = new THREE.Group();
  const H = -tableY;
  const body = new RoundedBoxGeometry(x1 - x0, H, z1 - z0, 3, 1.6);
  const face = new RoundedBoxGeometry(x1 - x0 - 3, 0.6, z1 - z0 - 3, 1, 0.3);
  bin.push(body, face);
  const b = new THREE.Mesh(body, M('#2d343c', { rough: 0.55, metal: 0.15 }));
  b.position.set((x0 + x1) / 2, tableY + H / 2, (z0 + z1) / 2);
  const f = new THREE.Mesh(face, M('#3a434d', { rough: 0.7 }));
  f.position.set((x0 + x1) / 2, -0.25, (z0 + z1) / 2);
  g.add(b, f);
  g.add(contactShadow(bin, x1 - x0, z1 - z0, new THREE.Vector3((x0 + x1) / 2, tableY + 0.05, (z0 + z1) / 2), 0.5, 6));
  return g;
}

export function bnc(bin: Bin, M: MatFn): THREE.Group {
  const grp = new THREE.Group();
  const shell = new THREE.CylinderGeometry(2.7, 2.9, 5, 24);
  const nut = new THREE.CylinderGeometry(3.9, 3.9, 1.4, 6);
  const ins = new THREE.CylinderGeometry(1.7, 1.7, 5.05, 16);
  const pin = new THREE.CylinderGeometry(0.45, 0.45, 5.3, 8);
  const lug = new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8);
  bin.push(shell, nut, ins, pin, lug);
  const nickel = M('#c4c8cc', { metal: 0.95, rough: 0.28 });
  const s = new THREE.Mesh(shell, nickel);
  s.position.y = 2.5;
  const n = new THREE.Mesh(nut, nickel);
  n.position.y = 0.7;
  const i = new THREE.Mesh(ins, M('#f2f0ea', { rough: 0.5 }));
  i.position.y = 2.52;
  const p = new THREE.Mesh(pin, M('#d4a73a', { metal: 0.9, rough: 0.25 }));
  p.position.y = 2.6;
  grp.add(s, n, i, p);
  for (const a of [0, Math.PI]) {
    const l = new THREE.Mesh(lug, nickel);
    l.rotation.z = Math.PI / 2;
    l.position.set(Math.cos(a) * 3.1, 3.6, Math.sin(a) * 3.1);
    grp.add(l);
  }
  return grp;
}

// ───────────── Arduino Uno R3 ─────────────

function unoTexture(): THREE.CanvasTexture {
  const def = MODULES['arduino-uno-r3'];
  const s = 12; // px per mm
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(def.w * s);
  cv.height = Math.ceil(def.h * s);
  const g = cv.getContext('2d')!;
  g.fillStyle = '#1d6f8c';
  g.fillRect(0, 0, cv.width, cv.height);
  const r = rng(31);
  for (let k = 0; k < 2500; k++) {
    g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`;
    g.fillRect(r() * cv.width, r() * cv.height, 2, 2);
  }
  // traces
  g.strokeStyle = 'rgba(120,200,225,0.25)';
  g.lineWidth = 3;
  for (let k = 0; k < 26; k++) {
    const y = (8 + r() * 36) * s;
    const x = (14 + r() * 40) * s;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (r() - 0.5) * 20 * s, y);
    g.lineTo(x + (r() - 0.5) * 20 * s, y + (r() - 0.5) * 12 * s);
    g.stroke();
  }
  // silkscreen: pin labels beside the headers, title
  g.fillStyle = '#f4f7f8';
  g.textAlign = 'center';
  g.font = `bold ${1.15 * s}px sans-serif`;
  for (const p of def.pins) {
    const top = p.y < def.h / 2;
    g.save();
    g.translate(p.x * s, (top ? p.y + 3.4 : p.y - 3.1) * s);
    g.rotate(-Math.PI / 2);
    g.textAlign = top ? 'right' : 'left';
    g.fillText(p.label.replace(/^PWR\d$/, ''), 0, 0.4 * s);
    g.restore();
  }
  g.font = `bold ${4.2 * s}px sans-serif`;
  g.textAlign = 'left';
  g.fillText('UNO', 33 * s, 24 * s);
  g.font = `${1.7 * s}px sans-serif`;
  g.fillText('R3 · виртуелни В/И', 33 * s, 27.4 * s);
  g.strokeStyle = '#f4f7f8';
  g.lineWidth = 0.25 * s;
  g.strokeRect(1.2 * s, 1.2 * s, (def.w - 2.4) * s, (def.h - 2.4) * s);
  return canvasTex(g.canvas, 4);
}

/**
 * An Arduino Uno R3 lying beside the board: PCB with silkscreen pin names, female headers whose socket tops are the
 * pins' endpoints, USB-B and DC jacks, the DIP microcontroller, crystal, reset button and status LEDs. Pins driven
 * high by the virtual I/O glow red in their socket.
 */
export function arduinoUno(bin: Bin, M: MatFn, o: { x: number; y: number }, builtIn: boolean, high: Set<string>): THREE.Group {
  const def = MODULES['arduino-uno-r3'];
  const grp = new THREE.Group();
  const base = builtIn ? 0 : TABLE_GENERIC;
  const pcbY = base + UNO_LIFT;
  const top = unoHeaderTop(builtIn);
  // PCB with its silkscreen on top
  const tex = unoTexture();
  const pcbGeo = new THREE.BoxGeometry(def.w, UNO_PCB, def.h);
  const side = M('#155a72', { rough: 0.6 });
  const topM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05 });
  bin.push(tex, pcbGeo, topM);
  const pcb = new THREE.Mesh(pcbGeo, [side, side, topM, side, side, side]);
  pcb.position.set(o.x + def.w / 2, pcbY + UNO_PCB / 2, o.y + def.h / 2);
  grp.add(pcb);
  // solder-joint feet
  const fg = new THREE.CylinderGeometry(1.2, 1.2, UNO_LIFT, 10);
  bin.push(fg);
  for (const [fx, fz] of [
    [3, 3],
    [def.w - 3, 3],
    [3, def.h - 3],
    [def.w - 3, def.h - 3],
  ]) {
    const f = new THREE.Mesh(fg, M('#3c3c3c'));
    f.position.set(o.x + fx, base + UNO_LIFT / 2, o.y + fz);
    grp.add(f);
  }
  // female headers: one black block per run of adjacent pins, a dark socket opening on top of each pin
  const runs: Array<{ y: number; xs: number[] }> = [];
  for (const p of [...def.pins].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(last.y - p.y) < 0.01 && Math.abs(p.x - last.xs[last.xs.length - 1] - PITCH) < 0.05) last.xs.push(p.x);
    else runs.push({ y: p.y, xs: [p.x] });
  }
  const hm = M('#18191b', { rough: 0.65 });
  for (const run of runs) {
    const x0 = run.xs[0] - PITCH / 2;
    const x1 = run.xs[run.xs.length - 1] + PITCH / 2;
    const geo = new RoundedBoxGeometry(x1 - x0, HEADER_H, 2.5, 1, 0.25);
    bin.push(geo);
    const m = new THREE.Mesh(geo, hm);
    m.position.set(o.x + (x0 + x1) / 2, top - HEADER_H / 2, o.y + run.y);
    grp.add(m);
  }
  const holeGeo = new THREE.PlaneGeometry(1, 1);
  holeGeo.rotateX(-Math.PI / 2);
  bin.push(holeGeo);
  const sockets = new THREE.InstancedMesh(holeGeo, M('#050505', { rough: 0.9 }), def.pins.length);
  const mx = new THREE.Matrix4();
  def.pins.forEach((p, i) => sockets.setMatrixAt(i, mx.makeTranslation(o.x + p.x, top + 0.02, o.y + p.y)));
  sockets.instanceMatrix.needsUpdate = true;
  grp.add(sockets);
  for (const p of def.pins) {
    if (!high.has(p.id)) continue;
    const gg = new THREE.PlaneGeometry(1.3, 1.3);
    gg.rotateX(-Math.PI / 2);
    bin.push(gg);
    const glow = new THREE.Mesh(gg, M('#ff5252', { emissive: '#ff1744', ei: 1.1 }));
    glow.position.set(o.x + p.x, top + 0.05, o.y + p.y);
    grp.add(glow);
  }
  const box = (w: number, h: number, d: number, x: number, z: number, y: number, m: THREE.Material, round = 0.3) => {
    const geo = round > 0 ? new RoundedBoxGeometry(w, h, d, 1, round) : new THREE.BoxGeometry(w, h, d);
    bin.push(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(o.x + x, y + h / 2, o.y + z);
    grp.add(mesh);
    return mesh;
  };
  const pcbTop = pcbY + UNO_PCB;
  const metal = M('#c9ced3', { metal: 0.9, rough: 0.3 });
  box(16, 11, 12, 6.3 - 6.3, 13.5, pcbTop, metal, 0.4); // USB-B, overhanging the left edge
  box(14, 11, 9, 4.5 - 6.3, 44, pcbTop, M('#1b1b1b', { rough: 0.5 }), 0.6); // DC jack
  box(35, 3.6, 7.6, 46, 35, pcbTop + 1, M('#202124', { rough: 0.6 }), 0.4); // microcontroller (DIP-28)
  const legGeo = new THREE.BoxGeometry(0.5, 1.8, 0.9);
  bin.push(legGeo);
  const legs = new THREE.InstancedMesh(legGeo, M('#b9bec4', { metal: 0.85, rough: 0.35 }), 28);
  for (let k = 0; k < 14; k++) {
    legs.setMatrixAt(k, mx.makeTranslation(o.x + 46 - 16.5 + k * PITCH, pcbTop + 0.9, o.y + 35 - 3.8 - 0.35));
    legs.setMatrixAt(14 + k, mx.makeTranslation(o.x + 46 - 16.5 + k * PITCH, pcbTop + 0.9, o.y + 35 + 3.8 + 0.35));
  }
  legs.instanceMatrix.needsUpdate = true;
  grp.add(legs);
  const xtal = new THREE.CylinderGeometry(1.8, 1.8, 3.4, 18);
  bin.push(xtal);
  const xm = new THREE.Mesh(xtal, metal);
  xm.scale.set(1.9, 1, 1);
  xm.position.set(o.x + 26, pcbTop + 1.7, o.y + 27);
  grp.add(xm);
  box(6, 1.6, 6, 9, 3.8, pcbTop, M('#d8d8d8', { metal: 0.7, rough: 0.35 }), 0.2); // reset switch
  const bt = new THREE.CylinderGeometry(1.4, 1.4, 1.2, 16);
  bin.push(bt);
  const btn = new THREE.Mesh(bt, M('#b71c1c', { rough: 0.4 }));
  btn.position.set(o.x + 9, pcbTop + 2.1, o.y + 3.8);
  grp.add(btn);
  // status LEDs (ON lit while the module is on the bench)
  const led = (x: number, z: number, color: string, on: boolean) => box(1.6, 0.6, 0.9, x, z, pcbTop, M(color, on ? { emissive: color, ei: 1.2 } : { rough: 0.4 }), 0);
  led(28, 10, '#43a047', true);
  led(23.5, 12.8, '#fbc02d', false);
  led(23.5, 15, '#fbc02d', false);
  led(23.5, 17.2, '#fbc02d', false);
  return grp;
}

// ───────────── Raspberry Pi Pico ─────────────

function picoTexture(): THREE.CanvasTexture {
  const s = 14;
  const W = 21;
  const H = 51;
  const cv = document.createElement('canvas');
  cv.width = W * s;
  cv.height = H * s;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#1e7a3c';
  g.fillRect(0, 0, cv.width, cv.height);
  const r = rng(5);
  for (let k = 0; k < 900; k++) {
    g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`;
    g.fillRect(r() * cv.width, r() * cv.height, 2, 2);
  }
  // castellated pads with holes: 20 per long edge, pin 1 at the top left
  const x0 = (W - 7 * PITCH) / 2;
  const y0 = (H - 19 * PITCH) / 2;
  for (let n = 0; n < 20; n++)
    for (const x of [x0, x0 + 7 * PITCH]) {
      const y = y0 + n * PITCH;
      g.fillStyle = '#d6aa45';
      g.beginPath();
      g.arc(x * s, y * s, 0.85 * s, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0d2614';
      g.beginPath();
      g.arc(x * s, y * s, 0.45 * s, 0, Math.PI * 2);
      g.fill();
    }
  g.fillStyle = '#e9f3ec';
  g.font = `bold ${1.5 * s}px sans-serif`;
  g.save();
  g.translate((W / 2 + 4.2) * s, (H / 2 + 5) * s);
  g.rotate(-Math.PI / 2);
  g.textAlign = 'center';
  g.fillText('Raspberry Pi Pico', 0, 0);
  g.restore();
  g.font = `${1.05 * s}px sans-serif`;
  g.textAlign = 'center';
  g.fillText('1', (x0 + 1.6) * s, (y0 + 0.4) * s);
  g.fillText('40', (x0 + 7 * PITCH - 1.8) * s, (y0 + 0.4) * s);
  return canvasTex(cv, 4);
}

/**
 * A Raspberry Pi Pico plugged into the breadboard on male headers: the pins go into the holes of the board
 * definition (pin n at picoHoles' hole), the PCB floats 2.5 mm above the board, USB at the pin-1 end.
 */
export function picoModule(bin: Bin, M: MatFn, holes: Record<string, string>, holeMap: Map<string, HoleDef>, top: number): THREE.Group | null {
  const p1 = holeMap.get(holes['1']);
  const p20 = holeMap.get(holes['20']);
  const p40 = holeMap.get(holes['40']);
  if (!p1 || !p20 || !p40) return null;
  const grp = new THREE.Group();
  const across = new THREE.Vector3(p40.x - p1.x, 0, p40.y - p1.y).normalize();
  const along = new THREE.Vector3(p20.x - p1.x, 0, p20.y - p1.y).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  // local frame: x across (pin 1 → pin 40), z along (pin 1 → pin 20), origin at the board centre
  const centre = new THREE.Vector3((p1.x + p40.x) / 2, 0, (p1.y + p40.y) / 2).addScaledVector(along, (19 * PITCH) / 2);
  const local = new THREE.Group();
  local.matrixAutoUpdate = false;
  local.matrix.makeBasis(across, up, along).setPosition(centre.x, top, centre.z);
  grp.add(local);
  const tex = picoTexture();
  const pcbGeo = new THREE.BoxGeometry(21, PICO_PCB, 51);
  const side = M('#17602f', { rough: 0.6 });
  const tm = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
  bin.push(tex, pcbGeo, tm);
  const pcb = new THREE.Mesh(pcbGeo, [side, side, tm, side, side, side]);
  pcb.position.set(0, PICO_SPACER + PICO_PCB / 2, 0);
  local.add(pcb);
  // header plastic under each pin row, gold pins through the PCB into the board
  const half = (7 * PITCH) / 2;
  const strip = new THREE.BoxGeometry(2.5, PICO_SPACER, 20 * PITCH);
  bin.push(strip);
  for (const x of [-half, half]) {
    const m = new THREE.Mesh(strip, M('#151515', { rough: 0.7 }));
    m.position.set(x, PICO_SPACER / 2, 0);
    local.add(m);
  }
  const pinGeo = new THREE.BoxGeometry(0.64, PICO_SPACER + PICO_PCB + 1.6, 0.64);
  bin.push(pinGeo);
  const pins = new THREE.InstancedMesh(pinGeo, M('#d4a73a', { metal: 0.9, rough: 0.3 }), 40);
  const mx = new THREE.Matrix4();
  for (let n = 0; n < 20; n++) {
    const z = -(19 * PITCH) / 2 + n * PITCH;
    pins.setMatrixAt(n, mx.makeTranslation(-half, (PICO_SPACER + PICO_PCB + 1.6) / 2 - 1.6, z));
    pins.setMatrixAt(20 + n, mx.makeTranslation(half, (PICO_SPACER + PICO_PCB + 1.6) / 2 - 1.6, z));
  }
  pins.instanceMatrix.needsUpdate = true;
  local.add(pins);
  const pcbTop = PICO_SPACER + PICO_PCB;
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    bin.push(geo);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    local.add(mesh);
    return mesh;
  };
  add(new RoundedBoxGeometry(7, 0.9, 7, 1, 0.15), M('#1c1c1e', { rough: 0.5 }), 0, pcbTop + 0.45, 1.5); // RP2040
  add(new RoundedBoxGeometry(4.5, 0.8, 5.5, 1, 0.12), M('#222224', { rough: 0.5 }), 4.2, pcbTop + 0.4, -9); // flash
  add(new RoundedBoxGeometry(8, 2.8, 5.6, 1, 0.4), M('#c9ced3', { metal: 0.9, rough: 0.3 }), 0, pcbTop + 1.4, -51 / 2 + 2.2); // micro-USB
  add(new RoundedBoxGeometry(3.6, 1.6, 4.2, 1, 0.3), M('#e9e9e9', { rough: 0.4 }), -4.8, pcbTop + 0.8, -14); // BOOTSEL
  add(new THREE.BoxGeometry(1.2, 0.5, 2), M('#66bb6a', { emissive: '#43a047', ei: 0.6 }), -5.2, pcbTop + 0.25, -21); // power LED
  return grp;
}

// ───────────── jumper wires ─────────────

/** the stripped, tinned end of a jumper wire going down into its socket (drawn below the insulation) */
export function wireEnd(bin: Bin, M: MatFn, at: THREE.Vector3, depth: number, rise: number): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(0.3, 0.3, depth + rise, 8);
  bin.push(geo);
  const m = new THREE.Mesh(geo, M('#c8ccd0', { metal: 0.9, rough: 0.3 }));
  m.position.set(at.x, at.y + (rise - depth) / 2, at.z);
  return m;
}

/** a resistor body: a lathe profile with the end caps wider than the middle */
export function resistorBodyGeometry(L: number): THREE.LatheGeometry {
  const r0 = 0.25;
  const pts: THREE.Vector2[] = [];
  const prof: Array<[number, number]> = [
    [r0, -L / 2 - 0.15],
    [0.95, -L / 2],
    [1.18, -L / 2 + 0.45],
    [1.18, -L / 2 + 1.25],
    [1.0, -L / 2 + 1.7],
    [1.0, L / 2 - 1.7],
    [1.18, L / 2 - 1.25],
    [1.18, L / 2 - 0.45],
    [0.95, L / 2],
    [r0, L / 2 + 0.15],
  ];
  for (const [x, y] of prof) pts.push(new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 20);
}
