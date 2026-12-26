// 3D bench (Three.js). An original scene: the NI ELVIS II+ workstation deck (or a plain table for the generic
// breadboard), the prototyping board as a textured slab generated from the board definition, and parts, wires and
// modules generated from the bench document. Picking intersects the board plane and snaps to the nearest exact
// endpoint, so logical targets never depend on mesh detail. Rendering is on demand (no idle frame loop).
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { useStore } from '../store';
import { t, tr } from '../../i18n/i18n';
import { BOARDS, BoardDef, HoleDef, holeIndex, MODULES } from '../../bench/boards';
import { benchToCircuit, BenchDoc, BenchPart, picoHoles, terminalsOf } from '../../bench/benchdoc';
import { COMPONENT_BY_TYPE, defaultParams } from '../../catalog/components';
import { parseEng } from '../../core/units';
import * as B from './benchEdit';
import { ledLevel, segmentsLit } from '../results';
import { PlayChip } from './playback';
import { lessonTargetsBench } from '../lessons/targets';
import { benchClick, benchToolHint, deleteBenchSelection, endpointInfo, placementPreview, toggleSwitch } from './benchActions';
import { resistorBands, knobAngle, Cables } from './BoardView';
import { arduinoUno, bnc, BOARD_TOP, BREADBOARD_T, boardTexture, contactShadow, environment, picoModule, resistorBodyGeometry, TABLE_GENERIC, tableMaterial, unoHeaderTop, wireEnd, workstation, terminalStrip } from './models3d';

type Locale = 'mk' | 'en';
type V3 = THREE.Vector3;

const DECK_TOP = 0;
const BOARD_T = BOARD_TOP;

interface Ctx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  stat: THREE.Group;
  dyn: THREE.Group;
  over: THREE.Group;
  top: number;
  frame: number;
  mats: Map<string, THREE.MeshStandardMaterial>;
  trash: { stat: Array<{ dispose(): void }>; dyn: Array<{ dispose(): void }>; over: Array<{ dispose(): void }> };
  /** board id the camera was last framed for (a new context, e.g. after StrictMode or context loss, frames again) */
  viewKey?: string;
  /** the camera was moved by hand since it was last framed (a resized view is framed again only when it was not) */
  moved?: boolean;
  /** brightness setters of the LEDs in the scene (learner LEDs by part id, NI user LEDs as __led0…7): the replay of a
   *  slow circuit changes them without rebuilding the scene */
  leds: Map<string, (level: number) => void>;
  /** the same for the lit segments of the 7-segment displays, by part id */
  segs: Map<string, (lit: Set<string>) => void>;
}

function mat(c: Ctx, color: string, opts: { emissive?: string; ei?: number; rough?: number; metal?: number; transparent?: number } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.emissive ?? ''}|${opts.ei ?? 0}|${opts.rough ?? 0.6}|${opts.metal ?? 0}|${opts.transparent ?? 1}`;
  let m = c.mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.6, metalness: opts.metal ?? 0, emissive: opts.emissive ?? '#000000', emissiveIntensity: opts.ei ?? 0, transparent: opts.transparent !== undefined && opts.transparent < 1, opacity: opts.transparent ?? 1 });
    c.mats.set(key, m);
  }
  return m;
}

function textCanvas(text: string, px: number, color = '#111', bg: string | null = null, bold = false): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  const g = cv.getContext('2d')!;
  const font = `${bold ? 'bold ' : ''}${px}px "Noto Sans", "DejaVu Sans", Arial, sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + px * 0.6;
  cv.width = Math.max(4, w);
  cv.height = Math.ceil(px * 1.35);
  const g2 = cv.getContext('2d')!;
  if (bg) {
    g2.fillStyle = bg;
    g2.fillRect(0, 0, cv.width, cv.height);
  }
  g2.font = font;
  g2.fillStyle = color;
  g2.textBaseline = 'middle';
  g2.fillText(text, px * 0.3, cv.height / 2);
  return cv;
}

function sprite(c: Ctx, bin: Array<{ dispose(): void }>, text: string, at: V3, heightMm: number, color = '#111', bg: string | null = 'rgba(255,255,255,0.85)'): THREE.Sprite {
  const cv = textCanvas(text, 48, color, bg, true);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.set((heightMm * cv.width) / cv.height, heightMm, 1);
  s.position.copy(at);
  s.renderOrder = 2;
  bin.push(tex, m);
  return s;
}

function haloTexture(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

function cylBetween(a: V3, b: V3, r: number, material: THREE.Material, bin: Array<{ dispose(): void }>, seg = 8): THREE.Mesh {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length() || 0.001;
  const geo = new THREE.CylinderGeometry(r, r, len, seg);
  bin.push(geo);
  const m = new THREE.Mesh(geo, material);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

const LED_COLORS: Record<string, string> = { RED: '#e53935', GREEN: '#43a047', YELLOW: '#fdd835', BLUE: '#1e88e5', WHITE: '#f5f5f5', ORANGE: '#fb8c00' };

function buildPart(c: Ctx, bin: Array<{ dispose(): void }>, part: BenchPart, P: Record<string, V3>, state: { lit: number | null; segs: Set<string> | null; halo: THREE.Texture }): THREE.Group {
  // (an LED registers its brightness setter in c.leds, a display its segments in c.segs)
  const grp = new THREE.Group();
  grp.userData.partId = part.id;
  const def = COMPONENT_BY_TYPE[part.type];
  const pkg = def?.pkg;
  const params = { ...(def ? defaultParams(def) : {}), ...part.params };
  const pts = Object.values(P);
  const ctr = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
  const leadM = mat(c, '#b8b8b8', { metal: 0.8, rough: 0.35 });
  const add = (o: THREE.Object3D) => grp.add(o);
  const lift = (p: V3, h: number) => new THREE.Vector3(p.x, p.y + h, p.z);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const axis = new THREE.Vector3().subVectors(last, first);
  const span = axis.length();
  if (span > 1e-6) axis.normalize();
  else axis.set(1, 0, 0);
  const yaw = Math.atan2(-axis.z, axis.x);
  if (!pkg) {
    for (const p of pts) add(cylBetween(p, lift(p, 2), 0.25, leadM, bin));
    return grp;
  }
  switch (pkg.kind) {
    case 'axial':
    case 'inductor': {
      const L = Math.min(Math.max(span - 1.6, 2.4), 6.4);
      const h = 1.6;
      const body = pkg.kind === 'axial' && pkg.body === 'resistor' ? resistorBodyGeometry(L) : new THREE.CylinderGeometry(1.05, 1.05, L, 16);
      bin.push(body);
      const color = pkg.kind === 'inductor' ? '#2e7d32' : pkg.body === 'resistor' ? '#d9c3a0' : pkg.body === 'zener' ? '#e0a96d' : '#222222';
      const m = new THREE.Mesh(body, mat(c, color));
      const mid = lift(ctr, h);
      m.position.copy(mid);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
      add(m);
      const along = (s: number) => mid.clone().addScaledVector(axis, s);
      if (pkg.kind === 'axial' && pkg.body === 'resistor') {
        const R = parseEng(String(params.R ?? ''), 'Ω');
        const bands = R.ok ? resistorBands(R.value) : [];
        bands.forEach((col, i) => {
          const g2 = new THREE.CylinderGeometry(1.08, 1.08, 0.42, 16);
          bin.push(g2);
          const bm = new THREE.Mesh(g2, mat(c, col));
          bm.position.copy(along(-L / 2 + 0.95 + i * ((L - 2.2) / 3.4) + (i === 3 ? 0.5 : 0)));
          bm.quaternion.copy(m.quaternion);
          add(bm);
        });
      } else if (pkg.kind === 'axial') {
        const kFirst = Object.keys(part.pins)[0] === 'K';
        const g2 = new THREE.CylinderGeometry(1.08, 1.08, 0.5, 16);
        bin.push(g2);
        const bm = new THREE.Mesh(g2, mat(c, pkg.body === 'zener' ? '#222' : '#d0d0d0'));
        bm.position.copy(along(kFirst ? -L / 2 + 0.6 : L / 2 - 0.6));
        bm.quaternion.copy(m.quaternion);
        add(bm);
      }
      for (const p of pts) {
        const end = along(p.distanceTo(first) < p.distanceTo(last) ? -L / 2 : L / 2);
        add(cylBetween(p, lift(p, h), 0.25, leadM, bin));
        add(cylBetween(lift(p, h), end, 0.25, leadM, bin));
      }
      break;
    }
    case 'radial': {
      const elec = pkg.body === 'electrolytic';
      const base = lift(ctr, 1.2);
      if (elec) {
        const g2 = new THREE.CylinderGeometry(2.5, 2.5, 6, 24);
        bin.push(g2);
        const m = new THREE.Mesh(g2, mat(c, '#1a3d7c'));
        m.position.copy(lift(ctr, 4.2));
        add(m);
        const neg = P['-'];
        if (neg) {
          const dir = new THREE.Vector3(neg.x - ctr.x, 0, neg.z - ctr.z).normalize();
          const sg = new THREE.BoxGeometry(0.9, 5.8, 0.9);
          bin.push(sg);
          const s = new THREE.Mesh(sg, mat(c, '#c9d6ee'));
          s.position.copy(lift(ctr, 4.2)).addScaledVector(dir, 2.25);
          add(s);
        }
      } else {
        const g2 = new THREE.SphereGeometry(2.1, 16, 12);
        bin.push(g2);
        const m = new THREE.Mesh(g2, mat(c, '#d98c2b'));
        m.scale.set(1, 1.1, 0.45);
        m.position.copy(lift(ctr, 3.2));
        m.rotation.y = yaw;
        add(m);
      }
      for (const p of pts) add(cylBetween(p, base, 0.25, leadM, bin));
      break;
    }
    case 'led': {
      const m = String(params.model ?? 'LED_RED').toUpperCase();
      const col = LED_COLORS[Object.keys(LED_COLORS).find((k) => m.includes(k)) ?? 'RED'];
      const lit = state.lit ?? 0;
      // its own material: the replay of a slow circuit changes the brightness without rebuilding the scene
      const lm = new THREE.MeshStandardMaterial({ color: col, roughness: 0.25, metalness: 0, emissive: col, emissiveIntensity: 0.02, transparent: true, opacity: 0.8 });
      bin.push(lm);
      const g2 = new THREE.CylinderGeometry(2.5, 2.5, 4.2, 24);
      const g3 = new THREE.SphereGeometry(2.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const g4 = new THREE.CylinderGeometry(2.9, 2.9, 0.8, 24);
      bin.push(g2, g3, g4);
      const body = new THREE.Mesh(g2, lm);
      body.position.copy(lift(ctr, 4.1));
      const dome = new THREE.Mesh(g3, lm);
      dome.position.copy(lift(ctr, 6.2));
      const rim = new THREE.Mesh(g4, lm);
      rim.position.copy(lift(ctr, 2.4));
      add(body);
      add(dome);
      add(rim);
      // flat on the cathode side: a dark tab on the rim
      const K = P['K'];
      if (K) {
        const dir = new THREE.Vector3(K.x - ctr.x, 0, K.z - ctr.z).normalize();
        const tg = new THREE.BoxGeometry(0.5, 0.85, 3);
        bin.push(tg);
        const tab = new THREE.Mesh(tg, mat(c, '#222'));
        tab.position.copy(lift(ctr, 2.4)).addScaledVector(dir, 2.75);
        tab.rotation.y = Math.atan2(-dir.z, dir.x);
        add(tab);
        add(sprite(c, bin, 'K', lift(K, 1.2).addScaledVector(dir, 1.6), 1.6, '#111', null));
      }
      if (P['A']) {
        const dirA = new THREE.Vector3(P['A'].x - ctr.x, 0, P['A'].z - ctr.z).normalize();
        add(sprite(c, bin, 'A', lift(P['A'], 1.2).addScaledVector(dirA, 1.6), 1.6, '#111', null));
      }
      const hm = new THREE.SpriteMaterial({ map: state.halo, color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      bin.push(hm);
      const halo = new THREE.Sprite(hm);
      halo.position.copy(lift(ctr, 6));
      // the glow never takes a click meant for the board or a part
      halo.raycast = () => undefined;
      add(halo);
      const setLevel = (lv: number) => {
        lm.emissiveIntensity = lv ? 0.4 + 1.8 * lv : 0.02;
        lm.opacity = lv ? 0.97 : 0.8;
        halo.visible = lv > 0;
        hm.opacity = 0.35 + 0.5 * lv;
        halo.scale.set(14 + 10 * lv, 14 + 10 * lv, 1);
      };
      setLevel(lit);
      c.leds.set(part.id, setLevel);
      for (const p of pts) add(cylBetween(p, lift(ctr, 2.2).lerp(lift(p, 2.2), 0.6), 0.25, leadM, bin));
      break;
    }
    case 'to92': {
      const w = Math.max(span + 2.2, 4.6);
      const g2 = new THREE.CylinderGeometry(w / 2, w / 2, 4.8, 24, 1, false, 0, Math.PI);
      bin.push(g2);
      const m = new THREE.Mesh(g2, mat(c, '#222'));
      m.position.copy(lift(ctr, 4.6));
      m.rotation.y = yaw + Math.PI / 2;
      add(m);
      const fg = new THREE.BoxGeometry(w, 4.8, 0.2);
      bin.push(fg);
      const f = new THREE.Mesh(fg, mat(c, '#2a2a2a'));
      f.position.copy(lift(ctr, 4.6));
      f.rotation.y = yaw;
      add(f);
      for (const [pin, p] of Object.entries(P)) {
        add(cylBetween(p, lift(p, 2.2), 0.22, leadM, bin));
        add(sprite(c, bin, pin, lift(p, 1.2).add(new THREE.Vector3(-axis.z, 0, axis.x).multiplyScalar(-1.8)), 1.5, '#111', null));
      }
      add(sprite(c, bin, String(params.model ?? pkg.label), lift(ctr, 7.8), 1.6, '#fff', 'rgba(20,20,20,0.7)'));
      break;
    }
    case 'pot': {
      const g2 = new THREE.BoxGeometry(9.2, 4, 9.2);
      const g3 = new THREE.CylinderGeometry(3, 3, 3, 24);
      bin.push(g2, g3);
      const m = new THREE.Mesh(g2, mat(c, '#1e5aa8'));
      m.position.copy(lift(ctr, 3));
      add(m);
      const k = new THREE.Mesh(g3, mat(c, '#eeeeee'));
      k.position.copy(lift(ctr, 6.5));
      k.rotation.y = -knobAngle(params.pos);
      add(k);
      const ig = new THREE.BoxGeometry(0.5, 0.4, 2.6);
      bin.push(ig);
      const ind = new THREE.Mesh(ig, mat(c, '#333'));
      ind.position.set(0, 1.6, -1.3);
      k.add(ind);
      for (const p of pts) add(cylBetween(p, lift(p, 1.2), 0.25, leadM, bin));
      break;
    }
    case 'switch': {
      const closed = part.type === 'switch.spdt' ? params.pos === 'B' : !!params.closed;
      const L = Math.max(span + 2, 6);
      const g2 = new THREE.BoxGeometry(L, 3.4, 3.6);
      bin.push(g2);
      const m = new THREE.Mesh(g2, mat(c, '#2b2b2b'));
      m.position.copy(lift(ctr, 2.6));
      m.rotation.y = yaw;
      m.userData.toggle = part.type === 'switch.spdt' ? 'pos' : 'closed';
      add(m);
      if (part.type === 'pushbutton') {
        const bg = new THREE.CylinderGeometry(1.4, 1.4, closed ? 0.8 : 2, 16);
        bin.push(bg);
        const b = new THREE.Mesh(bg, mat(c, closed ? '#e53935' : '#9e9e9e'));
        b.position.copy(lift(ctr, closed ? 4.7 : 5.3));
        b.userData.toggle = 'closed';
        add(b);
      } else {
        const lg = new THREE.BoxGeometry(1.8, 2.4, 1.6);
        bin.push(lg);
        const lv = new THREE.Mesh(lg, mat(c, '#eeeeee'));
        lv.position.copy(lift(ctr, 5)).addScaledVector(axis, closed ? 1 : -1);
        lv.userData.toggle = m.userData.toggle;
        add(lv);
      }
      for (const p of pts) add(cylBetween(p, lift(p, 1.2), 0.25, leadM, bin));
      break;
    }
    case 'dip': {
      const n = Object.keys(P).length;
      const p1 = P['1'];
      const pN = P[String(n)];
      const pH = P[String(n / 2)];
      if (!p1 || !pN || !pH) break;
      const xs = [p1.x, pN.x];
      const zs = [p1.z, pH.z];
      const x0 = Math.min(...xs) + 0.7;
      const x1 = Math.max(...xs) - 0.7;
      const z0 = Math.min(...zs) - 1.4;
      const z1 = Math.max(...zs) + 1.4;
      const dipsw = part.type === 'dipswitch8';
      const g2 = new THREE.BoxGeometry(x1 - x0, 3.3, z1 - z0);
      bin.push(g2);
      const body = new THREE.Mesh(g2, mat(c, dipsw ? '#c62828' : '#262626', { rough: 0.7 }));
      body.position.set((x0 + x1) / 2, p1.y + 2.6, (z0 + z1) / 2);
      add(body);
      // notch (pin-1 end) and pin-1 dot
      const notchTop = p1.z <= pH.z;
      const ng = new THREE.CylinderGeometry(1, 1, 0.3, 16, 1, false, 0, Math.PI);
      bin.push(ng);
      const notch = new THREE.Mesh(ng, mat(c, '#777'));
      notch.position.set((x0 + x1) / 2, p1.y + 4.3, notchTop ? z0 : z1);
      notch.rotation.y = notchTop ? Math.PI / 2 : -Math.PI / 2;
      add(notch);
      const dg = new THREE.CylinderGeometry(0.45, 0.45, 0.2, 12);
      bin.push(dg);
      const dot = new THREE.Mesh(dg, mat(c, '#cfcfcf'));
      dot.position.set(p1.x + (p1.x < (x0 + x1) / 2 ? 1.3 : -1.3), p1.y + 4.3, p1.z);
      add(dot);
      for (const p of pts) {
        const pg = new THREE.BoxGeometry(0.5, 2, 0.9);
        bin.push(pg);
        const pm = new THREE.Mesh(pg, leadM);
        pm.position.copy(lift(p, 1));
        add(pm);
      }
      if (dipsw) {
        for (let k = 1; k <= 8; k++) {
          const pa = P[String(k)];
          if (!pa) continue;
          const on = !!params[`s${k}`];
          const sg = new THREE.BoxGeometry(1.4, 1, 1.2);
          bin.push(sg);
          const s = new THREE.Mesh(sg, mat(c, '#f5f5f5'));
          s.position.set((x0 + x1) / 2 + (on ? 0.8 : -0.8), p1.y + 4.6, pa.z);
          s.userData.toggle = `s${k}`;
          add(s);
        }
      } else {
        const cv = textCanvas(pkg.label, 64, '#e8e8e8', '#262626', true);
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        const lm = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
        const len = Math.min(z1 - z0 - 3, ((x1 - x0 - 1) * cv.width) / cv.height);
        const lg = new THREE.PlaneGeometry(len, (len * cv.height) / cv.width);
        bin.push(tex, lm, lg);
        const lbl = new THREE.Mesh(lg, lm);
        lbl.rotation.x = -Math.PI / 2;
        lbl.rotation.z = -Math.PI / 2;
        lbl.position.set((x0 + x1) / 2, p1.y + 4.26, (z0 + z1) / 2);
        add(lbl);
      }
      break;
    }
    case 'sevenseg': {
      const xs = pts.map((p) => p.x);
      const zs = pts.map((p) => p.z);
      const x0 = Math.min(...xs) - 2.2;
      const x1 = Math.max(...xs) + 2.2;
      const z0 = Math.min(...zs) - 2.4;
      const z1 = Math.max(...zs) + 2.4;
      const g2 = new THREE.BoxGeometry(x1 - x0, 7, z1 - z0);
      bin.push(g2);
      const body = new THREE.Mesh(g2, mat(c, '#1b1b1b'));
      body.position.set((x0 + x1) / 2, first.y + 4.5, (z0 + z1) / 2);
      add(body);
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 240;
      const g = cv.getContext('2d')!;
      const seg: Record<string, [number, number, number, number]> = { a: [45, 30, 115, 30], b: [125, 40, 125, 110], c: [125, 130, 125, 200], d: [45, 210, 115, 210], e: [35, 130, 35, 200], f: [35, 40, 35, 110], g: [45, 120, 115, 120] };
      const draw = (lit: Set<string>) => {
        g.fillStyle = '#1b1b1b';
        g.fillRect(0, 0, 160, 240);
        g.lineCap = 'round';
        g.lineWidth = 18;
        for (const [s, [ax, ay, bx, by]] of Object.entries(seg)) {
          g.strokeStyle = lit.has(s) ? '#ff3b30' : '#3a2626';
          g.beginPath();
          g.moveTo(ax, ay);
          g.lineTo(bx, by);
          g.stroke();
        }
        g.fillStyle = lit.has('dp') ? '#ff3b30' : '#3a2626';
        g.beginPath();
        g.arc(145, 220, 9, 0, Math.PI * 2);
        g.fill();
      };
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const lm = new THREE.MeshBasicMaterial({ map: tex });
      const pg = new THREE.PlaneGeometry((x1 - x0) * 0.86, (z1 - z0) * 0.86);
      bin.push(tex, lm, pg);
      const face = new THREE.Mesh(pg, lm);
      face.rotation.x = -Math.PI / 2;
      face.position.set((x0 + x1) / 2, first.y + 8.02, (z0 + z1) / 2);
      add(face);
      const hm = new THREE.SpriteMaterial({ map: state.halo, color: '#ff3b30', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 });
      bin.push(hm);
      const h = new THREE.Sprite(hm);

      h.position.set((x0 + x1) / 2, first.y + 9, (z0 + z1) / 2);
      h.raycast = () => undefined;
      add(h);
      let shown = '-';
      const setSegs = (lit: Set<string>) => {
        const key = [...lit].sort().join('');
        if (key === shown) return;
        shown = key;
        draw(lit);
        tex.needsUpdate = true;
        h.visible = lit.size > 0;
        h.scale.setScalar(lit.size ? 22 : 1e-3); // an unlit glow does not widen the selection box
      };
      setSegs(state.segs ?? new Set());
      c.segs.set(part.id, setSegs);
      for (const p of pts) add(cylBetween(p, lift(p, 1.2), 0.25, leadM, bin));
      break;
    }
  }
  return grp;
}

export default function Bench3D() {
  const project = useStore((s) => s.project);
  const bench = project?.bench ?? null;
  const run = useStore((s) => s.run);
  const sel = useStore((s) => s.benchSel);
  const tool = useStore((s) => s.benchTool);
  const lesson = useStore((s) => s.lesson);
  const connOverlay = useStore((s) => s.connOverlay);
  const locale = useStore((s) => s.locale) as Locale;
  const S = useStore.getState;
  const mount = useRef<HTMLDivElement>(null);
  const ctx = useRef<Ctx | null>(null);
  const halo = useMemo(() => haloTexture(), []);
  const [hover, setHover] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const msgTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(msgTimer.current), []);
  const [lost, setLost] = useState(false);
  const [gen, setGen] = useState(0);
  const down = useRef<{ x: number; y: number } | null>(null);
  const board = bench ? BOARDS[bench.board] : null;
  const holeMap = useMemo(() => (board ? holeIndex(board) : new Map<string, HoleDef>()), [board]);
  const conv = useMemo(() => (bench ? benchToCircuit(bench) : null), [bench]);
  const res = run.target === 'bench' && run.result?.ok ? run.result : null;
  const hasUno = !!bench?.modules.some((m) => m.module === 'arduino-uno-r3');

  const endpoints = useMemo(() => {
    if (!bench || !board) return [] as Array<{ id: string; x: number; y: number }>;
    const list: Array<{ id: string; x: number; y: number }> = board.holes.map((h) => ({ id: h.id, x: h.x, y: h.y }));
    for (const tm of terminalsOf(board)) list.push({ id: tm.id, x: tm.x, y: tm.y });
    for (const m of bench.modules) {
      if (m.module === 'pico') continue;
      for (const p of MODULES[m.module].pins) {
        const q = B.endpointPos(bench, `M:${m.id}:${p.id}`, holeMap);
        if (q) list.push({ id: `M:${m.id}:${p.id}`, ...q });
      }
    }
    return list;
  }, [bench, board, holeMap]);

  /** height of an endpoint: board sockets at the board surface, instrument terminals on the deck, the Uno's header
   *  sockets on top of its headers. Drawing, overlay rings and picking all use it, so they coincide. */
  const endpointY = (id: string): number => (id.startsWith('T:') ? DECK_TOP + 4 : isModulePin(id) ? unoHeaderTop(!!board?.builtIn) : DECK_TOP + BOARD_T);
  /** an off-board module pin `M:<module>:<pin>`; the 830 board's own holes are `M:<col><row>` (block M) */
  function isModulePin(id: string): boolean {
    return !holeMap.has(id) && /^M:[^:]+:./.test(id);
  }

  const requestRender = () => {
    const c = ctx.current;
    if (!c || c.frame) return;
    c.frame = requestAnimationFrame(() => {
      c.frame = 0;
      c.renderer.render(c.scene, c.camera);
      // the camera as drawn, for diagnostics and the browser tests (board point (x, y) is at (x, surface, y))
      const wrap = mount.current?.parentElement;
      if (wrap) {
        const r = (v: number) => Math.round(v * 1e4) / 1e4;
        wrap.dataset.camera = JSON.stringify({ p: c.camera.position.toArray().map(r), t: c.controls.target.toArray().map(r), up: c.camera.up.toArray(), fov: c.camera.fov, surface: c.top });
      }
    });
  };

  /** x/z extent of what belongs to the bench: the board, the terminals beside it and (NI) the workstation's
   *  BNC connectors at the left, its power switches at the right and front, an Arduino beside the board */
  const footprint = (b: BoardDef) => {
    const tx = terminalsOf(b).map((tm) => tm.x);
    const x0 = Math.min(0, ...tx) - (b.builtIn ? 26 : 8);
    const x1 = b.w + (hasUno ? 92 : b.builtIn ? 30 : 8);
    return { x0, x1, z0: -6, z1: b.h + (b.builtIn ? 26 : 6) };
  };

  /**
   * Frame the bench from a direction (top: straight down; otherwise the default oblique view): the smallest camera
   * distance at which every corner of the footprint (and a little height above it for parts, wires and labels)
   * projects inside the band left free by the toolbars drawn over the view, then centred in that band.
   */
  const resetView = (top = false) => {
    const c = ctx.current;
    if (!c || !board) return;
    c.moved = false;
    const cam = c.camera;
    const fp = footprint(board);
    const el = c.renderer.domElement;
    const W = Math.max(1, el.clientWidth);
    const H = Math.max(1, el.clientHeight);
    const wrap = mount.current?.parentElement;
    // the bands the overlays cover, measured from the view's top and bottom edges (the read-out may sit above the
    // panel buttons on a narrow view)
    const wr = el.getBoundingClientRect();
    const fromTop = (e: Element | null | undefined) => {
      const r = (e as HTMLElement | null)?.getBoundingClientRect();
      return r && r.height ? r.bottom - wr.top : 0;
    };
    const fromBottom = (e: Element | null | undefined) => {
      const r = (e as HTMLElement | null)?.getBoundingClientRect();
      return r && r.height ? wr.bottom - r.top : 0;
    };
    const above = Math.min(H * 0.3, fromTop(wrap?.querySelector('.canvas-hud.top')) + 12);
    const below = Math.min(H * 0.25, Math.max(fromBottom(wrap?.querySelector('.canvas-hud.bottom')), fromBottom(wrap?.closest('.canvas')?.querySelector('.collapsers'))) + 12);
    const yTop = 1 - (2 * above) / H;
    const yBot = -1 + (2 * below) / H;
    const xLim = 1 - 24 / W;
    const corners: THREE.Vector3[] = [];
    for (const x of [fp.x0, fp.x1]) for (const z of [fp.z0, fp.z1]) for (const y of [c.top, c.top + 12]) corners.push(new THREE.Vector3(x, y, z));
    const dir = (top ? new THREE.Vector3(0, 1, 1e-4) : new THREE.Vector3(-0.15, 0.95, 0.95)).normalize();
    const target = new THREE.Vector3((fp.x0 + fp.x1) / 2, c.top, (fp.z0 + fp.z1) / 2);
    const place = (D: number) => {
      cam.position.copy(target).addScaledVector(dir, D);
      cam.lookAt(target);
      cam.updateMatrixWorld(true);
    };
    const box = () => {
      const q = corners.map((p) => p.clone().project(cam));
      return { x0: Math.min(...q.map((v) => v.x)), x1: Math.max(...q.map((v) => v.x)), y0: Math.min(...q.map((v) => v.y)), y1: Math.max(...q.map((v) => v.y)) };
    };
    let D = Math.max(board.w, board.h) * 1.35;
    for (let pass = 0; pass < 3; pass++) {
      // smallest distance at which the projected footprint is as wide and as tall as the band allows
      let lo = 10;
      let hi = 20000;
      for (let i = 0; i < 48; i++) {
        const m = (lo + hi) / 2;
        place(m);
        const b = box();
        if (b.x1 - b.x0 <= 2 * xLim && b.y1 - b.y0 <= yTop - yBot) hi = m;
        else lo = m;
      }
      D = hi;
      place(D);
      // centre it in the band: move the target across the view, then back onto the board plane along the view
      const b = box();
      const tanV = Math.tan((cam.fov * Math.PI) / 360);
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      const dist = cam.position.distanceTo(target);
      target.addScaledVector(right, ((b.x0 + b.x1) / 2) * dist * tanV * cam.aspect).addScaledVector(up, ((b.y0 + b.y1) / 2 - (yTop + yBot) / 2) * dist * tanV);
      const camPos = target.clone().addScaledVector(dir, dist);
      const s = (target.y - c.top) / dir.y;
      target.addScaledVector(dir, -s);
      D = camPos.distanceTo(target);
    }
    place(D);
    c.controls.target.copy(target);
    c.controls.update();
    requestRender();
  };

  // ───────────── init / dispose ─────────────
  useEffect(() => {
    const el = mount.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default', preserveDrawingBuffer: false });
      if (!renderer.getContext()) throw new Error('no WebGL context');
    } catch {
      S().set('webglFailed', true);
      S().setView('board');
      S().say(t('webglMissing'));
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setClearColor('#26313e');
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    el.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('data-testid', 'bench3d-canvas');
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, el.clientWidth / Math.max(1, el.clientHeight), 1, 6000);
    // light: a generated studio environment for soft reflections, a key light from the upper left and a fill
    const envBin = environment(renderer, scene);
    scene.add(new THREE.HemisphereLight('#ffffff', '#3a3f47', 0.55));
    const dl = new THREE.DirectionalLight('#fff6ea', 1.35);
    dl.position.set(-120, 300, 180);
    scene.add(dl);
    const fill = new THREE.DirectionalLight('#dfe9ff', 0.35);
    fill.position.set(220, 140, -160);
    scene.add(fill);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 15;
    controls.maxDistance = 1600;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    const stat = new THREE.Group();
    const dyn = new THREE.Group();
    const over = new THREE.Group();
    scene.add(stat, dyn, over);
    const c: Ctx = { renderer, scene, camera, controls, stat, dyn, over, top: DECK_TOP + BOARD_T, frame: 0, mats: new Map(), trash: { stat: [], dyn: [], over: [] }, leds: new Map(), segs: new Map() };
    ctx.current = c;
    controls.addEventListener('change', () => requestRender());
    controls.addEventListener('start', () => {
      c.moved = true;
    });
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return; // hidden (a phone showing another region): keep the last frame
      renderer.setSize(el.clientWidth, el.clientHeight);
      camera.aspect = el.clientWidth / Math.max(1, el.clientHeight);
      camera.updateProjectionMatrix();
      if (c.viewKey && !c.moved) resetView(false); // e.g. a phone switching between the bench and the guide below it
      requestRender();
    });
    ro.observe(el);
    const onLost = (e: Event) => {
      e.preventDefault();
      setLost(true);
    };
    const onRestored = () => {
      setLost(false);
      setGen((g) => g + 1);
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);
    const onFit = () => resetView(false);
    window.addEventListener('feit:fit', onFit);
    // an exact camera (position p, target t) for side-by-side comparisons and tests
    const onCamera = (e: Event) => {
      const d = (e as CustomEvent<{ p: number[]; t: number[] }>).detail;
      if (!d?.p || !d?.t) return;
      camera.position.fromArray(d.p);
      controls.target.fromArray(d.t);
      controls.update();
      requestRender();
    };
    window.addEventListener('feit:camera', onCamera);
    return () => {
      window.removeEventListener('feit:fit', onFit);
      window.removeEventListener('feit:camera', onCamera);
      envBin.forEach((d) => d.dispose());
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      ro.disconnect();
      if (c.frame) cancelAnimationFrame(c.frame);
      controls.dispose();
      for (const k of ['stat', 'dyn', 'over'] as const) c.trash[k].forEach((d) => d.dispose());
      c.mats.forEach((m) => m.dispose());
      renderer.dispose();
      renderer.forceContextLoss(); // browsers allow few WebGL contexts: give this one back now, not at some later GC
      renderer.domElement.remove();
      ctx.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gen]);

  // ───────────── static scene: deck / table, board slab, terminals, power switches ─────────────
  useEffect(() => {
    const c = ctx.current;
    if (!c || !board) return;
    c.trash.stat.forEach((d) => d.dispose());
    c.trash.stat = [];
    c.stat.clear();
    const bin = c.trash.stat;
    const ni = board.builtIn;
    const top = DECK_TOP + BOARD_T;
    c.top = top;
    // table
    const tg = new THREE.PlaneGeometry(4000, 4000);
    bin.push(tg);
    const tableY = ni ? -62 : TABLE_GENERIC;
    const table = new THREE.Mesh(tg, tableMaterial(bin));
    table.rotation.x = -Math.PI / 2;
    table.position.y = tableY;
    c.stat.add(table);
    const M = (color: string, o: Parameters<typeof mat>[2] = {}) => mat(c, color, o);
    if (ni) {
      // workstation (original simplified enclosure): rounded body, light deck plate, dark bay around the board
      const x0 = -52;
      const x1 = board.w + (hasUno ? 92 : 34);
      const z0 = -16;
      const z1 = board.h + 40;
      c.stat.add(contactShadow(bin, x1 - x0, z1 - z0, new THREE.Vector3((x0 + x1) / 2, tableY + 0.05, (z0 + z1) / 2), 0.6, 18));
      c.stat.add(workstation(bin, M, x0, x1, z0, z1, 62, board));
      c.stat.add(sprite(c, bin, 'NI ELVIS II+', new THREE.Vector3((x0 + x1) / 2, DECK_TOP + 4, z1 - 8), 6, '#e9eef3', 'rgba(37,48,60,0.95)'));
      // prototyping-board power switch and workstation power switch (clickable)
      const sw = (id: string, label: string, at: V3, on: boolean) => {
        const bg = new THREE.BoxGeometry(7, 3, 10);
        const rg = new THREE.BoxGeometry(5, 2.2, 4.5);
        const lg = new THREE.SphereGeometry(1.1, 12, 8);
        bin.push(bg, rg, lg);
        const base = new THREE.Mesh(bg, mat(c, '#1b1b1b'));
        base.position.copy(at);
        base.userData.control = id;
        const rocker = new THREE.Mesh(rg, mat(c, on ? '#2e7d32' : '#8d1f1f'));
        rocker.position.set(at.x, at.y + 2.2, at.z + (on ? -2.2 : 2.2));
        rocker.userData.control = id;
        const led = new THREE.Mesh(lg, mat(c, on ? '#66ff66' : '#2c3a2c', { emissive: on ? '#33ff33' : '#000000', ei: on ? 1.2 : 0 }));
        led.position.set(at.x, at.y + 1.2, at.z - 7.5);
        c.stat.add(base, rocker, led);
        c.stat.add(sprite(c, bin, label, new THREE.Vector3(at.x, at.y + 7, at.z + 8.5), 3, '#111'));
      };
      sw('power.board', locale === 'mk' ? 'Напојување на плочата' : 'Board power', new THREE.Vector3(board.w + 16, DECK_TOP + 1.5, board.h - 22), bench!.power.board);
      sw('power.workstation', locale === 'mk' ? 'Работна станица' : 'Workstation', new THREE.Vector3(board.w + 16, DECK_TOP + 1.5, board.h + 18), bench!.power.workstation);
      // BNC connectors of the workstation (scope CH0/CH1, FGEN): click cycles the cable target
      const bncs: Array<['SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC', string, number]> = [
        ['SCOPE_CH0', 'SCOPE CH0', 76],
        ['SCOPE_CH1', 'SCOPE CH1', 92],
        ['FGEN_BNC', 'FGEN', 108],
      ];
      for (const [id, label, z] of bncs) {
        const j = bnc(bin, M);
        j.position.set(-30, DECK_TOP, z);
        j.userData.control = `cable.${id}`;
        c.stat.add(j);
        const to = bench!.cables.find((x) => x.from === id)?.to;
        c.stat.add(sprite(c, bin, `${label}${to ? ` → ${to}` : ''}`, new THREE.Vector3(-30, DECK_TOP + 8, z + 5), 2.6, '#111'));
      }
    } else {
      // a stand-alone breadboard on the table: its soft shadow; the instruments' jacks on a terminal strip beside it
      c.stat.add(contactShadow(bin, board.w + 4, board.h + 4, new THREE.Vector3(board.w / 2, tableY + 0.05, board.h / 2), 0.5, 8));
      const tms = terminalsOf(board);
      if (tms.length) {
        const xs = tms.map((t) => t.x);
        const zs = tms.map((t) => t.y);
        c.stat.add(terminalStrip(bin, M, Math.min(...xs) - 22, Math.max(...xs) + 5, Math.min(...zs) - 7, Math.max(...zs) + 7, tableY));
      }
    }
    // board slab with the generated top texture
    const { tex } = boardTexture(board, c.renderer.capabilities.getMaxAnisotropy());
    // the NI prototyping board is a PCB on the deck; a breadboard is an 8.5 mm block standing on the table
    const thick = ni ? BOARD_T : BREADBOARD_T;
    const bg = new THREE.BoxGeometry(board.w + 4, thick, board.h + 4);
    const topM = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 });
    bin.push(tex, bg, topM);
    const edge = mat(c, ni ? '#d6cfba' : '#ebe9e1', { rough: 0.7 });
    const slab = new THREE.Mesh(bg, [edge, edge, topM, edge, edge, edge]);
    slab.position.set(board.w / 2, DECK_TOP + BOARD_T - thick / 2, board.h / 2);
    c.stat.add(slab);
    // instrument terminals (banana jacks / binding posts)
    for (const tm of terminalsOf(board)) {
      const g1 = new THREE.CylinderGeometry(2.2, 2.4, 4, 20);
      const g2 = new THREE.CylinderGeometry(0.8, 0.8, 4.2, 10);
      bin.push(g1, g2);
      const m1 = new THREE.Mesh(g1, mat(c, tm.color, { rough: 0.4 }));
      m1.position.set(tm.x, DECK_TOP + 2, tm.y);
      const m2 = new THREE.Mesh(g2, mat(c, '#d8d8d8', { metal: 0.8, rough: 0.3 }));
      m2.position.set(tm.x, DECK_TOP + 2.1, tm.y);
      c.stat.add(m1, m2);
      c.stat.add(sprite(c, bin, tm.label, new THREE.Vector3(tm.x - 9, DECK_TOP + 5, tm.y), 2.4, '#111'));
    }
    resetViewIfFirst();
    requestRender();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board, gen, hasUno, locale, bench?.power.board, bench?.power.workstation, bench?.cables]);

  const resetViewIfFirst = () => {
    const c = ctx.current;
    if (!c || !board) return;
    if (c.viewKey !== board.id) {
      c.viewKey = board.id;
      resetView(false);
    }
  };

  // ───────────── dynamic scene: parts, wires, modules, user LEDs ─────────────
  useEffect(() => {
    const c = ctx.current;
    if (!c || !bench || !board) return;
    c.trash.dyn.forEach((d) => d.dispose());
    c.trash.dyn = [];
    c.dyn.clear();
    c.leds.clear();
    c.segs.clear();
    const bin = c.trash.dyn;
    const P3 = (id: string): V3 | null => {
      const q = B.endpointPos(bench, id, holeMap);
      if (!q) return null;
      return new THREE.Vector3(q.x, endpointY(id), q.y);
    };
    for (const p of bench.parts) {
      const P: Record<string, V3> = {};
      let ok = true;
      for (const [pin, h] of Object.entries(p.pins)) {
        const q = P3(h);
        if (!q) ok = false;
        else P[pin] = q;
      }
      if (!ok) continue;
      const playT = useStore.getState().playT;
      const lit = p.type === 'led' ? ledLevel(res, p.id, playT) : null;
      const segs = p.type === 'display.7seg' && res ? segmentsLit(res, p.id, playT) : null;
      const g = buildPart(c, bin, p, P, { lit, segs, halo });
      c.dyn.add(g);
      if (sel.part === p.id) {
        const bh = new THREE.BoxHelper(g, '#00b0ff');
        bin.push(bh.geometry, bh.material as THREE.Material);
        c.dyn.add(bh);
      }
      const pts = Object.values(P);
      const ctr = pts.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / pts.length);
      c.dyn.add(sprite(c, bin, p.ref, new THREE.Vector3(ctr.x, ctr.y + 10, ctr.z), 2.2, '#0d3b66'));
    }
    for (const w of bench.wires) {
      const a = P3(w.a);
      const b = P3(w.b);
      if (!a || !b) continue;
      const L = a.distanceTo(b);
      const h = Math.min(16, 2.5 + 0.12 * L);
      // the arc keeps its control points (apex 2.5 + 0.12·L above the higher end, at most 16 mm); the insulation
      // starts 1 mm above each socket, where the tinned end goes down into it
      const STRIP = 1;
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(a.x, a.y + STRIP, a.z), new THREE.Vector3(a.x, a.y + h * 0.7, a.z), new THREE.Vector3((a.x + b.x) / 2, Math.max(a.y, b.y) + h, (a.z + b.z) / 2), new THREE.Vector3(b.x, b.y + h * 0.7, b.z), new THREE.Vector3(b.x, b.y + STRIP, b.z)]);
      const geo = new THREE.TubeGeometry(curve, Math.max(16, Math.min(64, Math.round(L))), sel.wire === w.id ? 0.55 : 0.42, 10, false);
      bin.push(geo);
      const m = new THREE.Mesh(geo, mat(c, w.color, { rough: 0.38, emissive: sel.wire === w.id ? '#00b0ff' : undefined, ei: sel.wire === w.id ? 0.5 : 0 }));
      m.userData.wireId = w.id;
      c.dyn.add(m);
      for (const e of [a, b]) {
        const end = wireEnd(bin, (col, o) => mat(c, col, o), e, 2.2, STRIP + 0.2);
        end.userData.wireId = w.id;
        c.dyn.add(end);
      }
    }
    // modules: the Pico stands in the board on its pins; the Uno lies beside it with its header sockets on top
    const M = (color: string, o: Parameters<typeof mat>[2] = {}) => mat(c, color, o);
    for (const m of bench.modules) {
      if (m.module === 'pico') {
        const holes = m.at ? picoHoles(board, m.at) : null;
        const g = holes ? picoModule(bin, M, holes, holeMap, c.top) : null;
        if (g) c.dyn.add(g);
        continue;
      }
      const def = MODULES[m.module];
      const o = B.moduleOrigin(bench, m.module);
      const high = new Set(def.pins.filter((p) => m.io[p.fn]?.mode === 'out' && !!m.io[p.fn]?.value).map((p) => p.id));
      c.dyn.add(arduinoUno(bin, M, o, board.builtIn, high));
    }
    // NI user LEDs
    if (board.builtIn) {
      for (let k = 0; k < 8; k++) {
        const row = board.holes.find((h) => board.groups[h.group]?.signal === `LED${k}`);
        if (!row) continue;
        const lv = ledLevel(res, `__led${k}`, useStore.getState().playT) ?? 0;
        const x = Math.max(...board.holes.filter((h) => h.group === row.group).map((h) => h.x)) + 10.5;
        const g = new THREE.BoxGeometry(2, 1.2, 1.4);
        bin.push(g);
        const um = new THREE.MeshStandardMaterial({ color: '#6d2b2b', roughness: 0.6, metalness: 0, emissive: '#ff1a1a', emissiveIntensity: 0 });
        bin.push(um);
        const lm = new THREE.Mesh(g, um);
        lm.position.set(x, c.top + 0.6, row.y);
        c.dyn.add(lm);
        const hm = new THREE.SpriteMaterial({ map: halo, color: '#ff3b30', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
        bin.push(hm);
        const h = new THREE.Sprite(hm);
        h.scale.set(8, 8, 1);
        h.position.set(x, c.top + 1.5, row.y);
        h.raycast = () => undefined;
        c.dyn.add(h);
        const setLevel = (v: number) => {
          um.color.set(v ? '#ff3b30' : '#6d2b2b');
          um.emissiveIntensity = v ? 0.6 + v : 0;
          h.visible = v > 0;
          hm.opacity = 0.5 * v;
        };
        setLevel(lv);
        c.leds.set(`__led${k}`, setLevel);
      }
    }
    requestRender();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bench, res, sel, gen, board, holeMap, halo]);

  // replay of a slow circuit (playback.tsx): only the LEDs and display segments change, without rebuilding the scene or
  // re-rendering this component
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (s.playT === prev.playT) return;
        const c = ctx.current;
        const r = s.run.target === 'bench' && s.run.result?.ok ? s.run.result : null;
        if (!c || !r || !(c.leds.size || c.segs.size)) return;
        for (const [id, setLevel] of c.leds) setLevel(ledLevel(r, id, s.playT) ?? 0);
        for (const [id, setSegs] of c.segs) setSegs(segmentsLit(r, id, s.playT));
        requestRender();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // ───────────── overlay: hover ring, group/net holes, targets, previews ─────────────
  const targets = useMemo(() => (lesson && bench ? lessonTargetsBench(bench, lesson).holes : []), [lesson, bench]);
  useEffect(() => {
    const c = ctx.current;
    if (!c || !bench || !board || !conv) return;
    c.trash.over.forEach((d) => d.dispose());
    c.trash.over = [];
    c.over.clear();
    const bin = c.trash.over;
    const y = c.top + 0.06;
    const square = new THREE.PlaneGeometry(1.5, 1.5);
    square.rotateX(-Math.PI / 2);
    bin.push(square);
    const putSquares = (ids: string[], color: string) => {
      const list = ids.map((id) => holeMap.get(id)).filter((h): h is HoleDef => !!h);
      if (!list.length) return;
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false });
      bin.push(m);
      const im = new THREE.InstancedMesh(square, m, list.length);
      const mx = new THREE.Matrix4();
      list.forEach((h, i) => im.setMatrixAt(i, mx.makeTranslation(h.x, y, h.y)));
      im.instanceMatrix.needsUpdate = true;
      bin.push(im);
      c.over.add(im);
    };
    const ring = (id: string, r: number, color: string, h = 0) => {
      const q = B.endpointPos(bench, id, holeMap);
      if (!q) return;
      const g = new THREE.RingGeometry(r * 0.72, r, 24);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
      bin.push(g, m);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(q.x, (id.startsWith('T:') ? DECK_TOP + 4.2 : isModulePin(id) ? endpointY(id) + 0.06 : y) + h, q.y);
      mesh.renderOrder = 3;
      c.over.add(mesh);
    };
    if (hover) {
      const gid = holeMap.get(hover)?.group;
      const net = conv.netOf(hover);
      if (connOverlay && net) putSquares(conv.holesOf(net).filter((id) => holeMap.get(id)?.group !== gid), '#00bcd4');
      if (gid) putSquares(board.holes.filter((h) => h.group === gid).map((h) => h.id), '#ffb300');
      ring(hover, 1.2, '#ff6d00', 0.02);
    }
    const sp = sel.part ? bench.parts.find((p) => p.id === sel.part) : undefined;
    if (sp) {
      const nets = new Set(Object.values(sp.pins).map((h) => conv.netOf(h)));
      putSquares(board.holes.filter((h) => nets.has(conv.netOf(h.id))).map((h) => h.id), '#40c4ff');
    }
    for (const tg of targets) ring(tg, 2, '#d500f9', 0.04);
    const ghost = placementPreview(bench, hover);
    if (ghost) for (const h of ghost.holes) ring(h, 1.1, ghost.ok ? '#00c853' : '#d50000', 0.03);
    // wire preview
    const from = tool.kind === 'wire' && tool.from ? tool.from : tool.kind === 'move-end' ? (() => { const w = bench.wires.find((x) => x.id === tool.wire); return w ? (tool.end === 'a' ? w.b : w.a) : null; })() : null;
    if (from && hover) {
      const a = B.endpointPos(bench, from, holeMap);
      const b = B.endpointPos(bench, hover, holeMap);
      if (a && b) {
        const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, y + 0.5, a.y), new THREE.Vector3((a.x + b.x) / 2, y + 8, (a.y + b.y) / 2), new THREE.Vector3(b.x, y + 0.5, b.y)]);
        const m = new THREE.LineDashedMaterial({ color: tool.kind === 'wire' ? tool.color : '#888', dashSize: 1.5, gapSize: 1 });
        bin.push(g, m);
        const line = new THREE.Line(g, m);
        line.computeLineDistances();
        c.over.add(line);
      }
    }
    requestRender();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, bench, sel, tool, targets, connOverlay, gen, conv, board, holeMap]);

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const st = S();
      if (e.key === 'Escape') {
        if (st.benchTool.kind !== 'select') st.setBenchTool({ kind: 'select' });
        else st.setBenchSel({});
        setMsg(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (deleteBenchSelection()) e.preventDefault();
      } else if (e.key === 'f' || e.key === 'F' || e.key === 'Home') resetView(false);
      else if (e.key === 't' || e.key === 'T') resetView(true);
      else if (e.key === 'w' || e.key === 'W') st.setBenchTool({ kind: 'wire', color: st.benchTool.kind === 'wire' ? st.benchTool.color : B.WIRE_PALETTE[0] });
      else if (e.key === 'v' || e.key === 'V' || e.key === 's' || e.key === 'S') st.setBenchTool({ kind: 'select' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board]);

  if (!bench || !board || !conv) return null;

  const pick = (e: React.PointerEvent): { hole: string | null; obj: THREE.Object3D | null } => {
    const c = ctx.current;
    if (!c) return { hole: null, obj: null };
    const r = c.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, c.camera);
    const hits = rc.intersectObjects([...c.dyn.children, ...c.stat.children], true);
    let obj: THREE.Object3D | null = null;
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.partId && !o.userData.wireId && !o.userData.control && !o.userData.toggle) o = o.parent;
      if (o) {
        obj = o;
        break;
      }
      if (h.object.type === 'Mesh' && !(h.object as THREE.Mesh).userData.partId) break;
    }
    // the endpoint nearest to the pointer's ray, each taken at its own height (a board socket, a deck terminal, a
    // header socket on top of the Uno): what is under the pointer on screen is what gets picked
    let hole: string | null = null;
    let bd = Infinity;
    const O = rc.ray.origin;
    const Dv = rc.ray.direction;
    for (const ep of endpoints) {
      const vx = ep.x - O.x;
      const vy = endpointY(ep.id) - O.y;
      const vz = ep.y - O.z;
      const t = vx * Dv.x + vy * Dv.y + vz * Dv.z;
      if (t <= 0) continue;
      const d2 = vx * vx + vy * vy + vz * vz - t * t;
      const r = Math.max(1.2, t * 0.0105);
      if (d2 < r * r && d2 < bd) {
        bd = d2;
        hole = ep.id;
      }
    }
    return { hole, obj };
  };

  const onDown = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY };
  };
  const onMove = (e: React.PointerEvent) => {
    if (down.current && e.buttons) return;
    const { hole } = pick(e);
    if (hole !== hover) setHover(hole);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || e.button !== 0) return;
    const { hole, obj } = pick(e);
    const st = S();
    if (obj?.userData.control) {
      const id = String(obj.userData.control);
      if (id === 'power.board') st.editBench((b) => B.setPower(b, { board: !b.power.board }));
      else if (id === 'power.workstation') st.editBench((b) => B.setPower(b, { workstation: !b.power.workstation }));
      else if (id.startsWith('cable.')) {
        const from = id.slice(6) as 'SCOPE_CH0' | 'SCOPE_CH1' | 'FGEN_BNC';
        const cur = bench.cables.find((x) => x.from === from)?.to ?? null;
        const next = cur === null ? 'BNC1' : cur === 'BNC1' ? 'BNC2' : null;
        st.editBench((b) => B.setCable(b, from, next));
        setMsg(`${from} → ${next ?? '—'}`);
      }
      return;
    }
    if (st.benchTool.kind === 'select' && obj) {
      let o: THREE.Object3D | null = obj;
      let toggleKey: string | undefined;
      while (o) {
        if (o.userData.toggle && !toggleKey) toggleKey = String(o.userData.toggle);
        if (o.userData.partId) {
          const p = bench.parts.find((x) => x.id === o!.userData.partId);
          if (p && toggleKey) toggleSwitch(p, toggleKey);
          else st.setBenchSel({ part: String(o.userData.partId) });
          return;
        }
        if (o.userData.wireId) {
          st.setBenchSel({ wire: String(o.userData.wireId) });
          return;
        }
        o = o.parent;
      }
    }
    const m = benchClick(hole);
    if (m) {
      window.clearTimeout(msgTimer.current);
      setMsg(m.text);
      st.say(m.text);
      // a progress note clears itself: it is drawn over the bench, where the learner clicks next
      if (m.transient) msgTimer.current = window.setTimeout(() => setMsg((cur) => (cur === m.text ? null : cur)), 2500);
    }
  };

  const powered = board.builtIn ? bench.power.workstation && bench.power.board : true;
  return (
    <div className="canvas-wrap bench3d" data-testid="bench3d">
      <div ref={mount} className="three-mount" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => setHover(null)} onContextMenu={(e) => e.preventDefault()} role="application" aria-label={`${tr(board.title, locale)} 3D. ${benchToolHint(locale, false)}`} />
      <div className="canvas-hud top">
        <span className="hud-hint">{benchToolHint(locale, false)}</span>
        <PlayChip locale={locale} />
        {board.builtIn ? <span className={`pill ${powered ? 'ok' : 'off'}`}>{powered ? (locale === 'mk' ? 'плочата е напојувана' : 'board powered') : locale === 'mk' ? 'плочата НЕ е напојувана' : 'board NOT powered'}</span> : null}
        <button className="mini" onClick={() => resetView(false)} data-testid="view-reset">
          {t('resetView')}
        </button>
        <button className="mini" onClick={() => resetView(true)} data-testid="view-top">
          {t('topView')}
        </button>
      </div>
      <Cables bench={bench} />
      {lost ? (
        <div className="canvas-hud msg" role="alert">
          {locale === 'mk' ? 'Графичкиот контекст е изгубен. Документот е зачуван.' : 'The graphics context was lost. The document is safe.'}
          <button className="mini" onClick={() => S().setView('board')}>
            {t('viewBoard')}
          </button>
        </div>
      ) : msg ? (
        <div className="canvas-hud msg" role="status">
          {msg}
          <button className="mini" onClick={() => setMsg(null)} aria-label={t('close')}>
            ×
          </button>
        </div>
      ) : null}
      <div className={`canvas-hud bottom mono${hover ? '' : ' idle'}`}>{hover ? endpointInfo(bench, conv, holeMap, hover, res, locale) : locale === 'mk' ? 'Лев клик: дејство · влечење: ротација · десно: поместување · тркалце: зум · T: одозгора' : 'Left click: act · drag: orbit · right: pan · wheel: zoom · T: top view'}</div>
    </div>
  );
}
