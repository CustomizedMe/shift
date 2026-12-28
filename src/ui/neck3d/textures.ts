/**
 * Every surface on the neck is generated here, in code, from layered noise: no image files,
 * nothing that tiles. One seeded generator, so the neck looks the same on every visit.
 */
import * as THREE from 'three';
import { X0, X1, fretX } from './layout';

function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export interface WoodMaps {
  colour: THREE.CanvasTexture;
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

/** Rosewood: big soft patches of dark and light, long streaks of grain, and fine open pores. */
export function wood(): WoodMaps {
  const rnd = seeded(7);
  const W = 2048;
  const H = 512;
  const [c, g] = canvas(W, H);
  // The same strokes are drawn into a height map, so the pores that look dark are also dents.
  const hg = canvas(W / 2, H / 2)[1];
  g.fillStyle = '#4a2d1b';
  g.fillRect(0, 0, W, H);
  hg.fillStyle = '#808080';
  hg.fillRect(0, 0, W / 2, H / 2);
  for (let i = 0; i < 40; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const r = 200 + rnd() * 500;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, rnd() < 0.5 ? 'rgba(20,10,4,.35)' : 'rgba(120,70,36,.22)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.save();
    g.scale(1, 0.25);
    g.fillRect(0, 0, W, H * 4);
    g.restore();
  }
  for (let i = 0; i < 2600; i++) {
    const y = rnd() * H;
    const x = rnd() * W;
    const l = 80 + rnd() * 700;
    const dark = rnd() < 0.62;
    const a = dark ? 0.08 + rnd() * 0.3 : 0.04 + rnd() * 0.14;
    const lw = 0.5 + rnd() * 1.6;
    const [c1, c2, y1, y2, y3] = [
      x + l * 0.3,
      x + l * 0.7,
      (rnd() - 0.5) * 5,
      (rnd() - 0.5) * 5,
      (rnd() - 0.5) * 7,
    ];
    g.strokeStyle = dark ? `rgba(14,7,3,${a})` : `rgba(150,96,54,${a})`;
    g.lineWidth = lw;
    g.beginPath();
    g.moveTo(x, y);
    g.bezierCurveTo(c1, y + y1, c2, y + y2, x + l, y + y3);
    g.stroke();
    hg.strokeStyle = dark ? `rgba(0,0,0,${a * 0.9})` : `rgba(255,255,255,${a * 0.5})`;
    hg.lineWidth = lw / 2 + 0.4;
    hg.beginPath();
    hg.moveTo(x / 2, y / 2);
    hg.bezierCurveTo(c1 / 2, (y + y1) / 2, c2 / 2, (y + y2) / 2, (x + l) / 2, (y + y3) / 2);
    hg.stroke();
  }
  for (let i = 0; i < 9000; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const l = 3 + rnd() * 10;
    const a = 0.2 + rnd() * 0.45;
    g.fillStyle = `rgba(8,4,2,${a})`;
    g.fillRect(x, y, l, 1);
    hg.fillStyle = `rgba(0,0,0,${a})`;
    hg.fillRect(x / 2, y / 2, l / 2, 1);
  }

  const colour = new THREE.CanvasTexture(c);
  colour.colorSpace = THREE.SRGBColorSpace;
  colour.anisotropy = 8;

  // Height to normal map: the slope at each pixel becomes the direction the surface faces.
  const hw = W / 2;
  const hh = H / 2;
  const src = hg.getImageData(0, 0, hw, hh).data;
  const [nc, ng] = canvas(hw, hh);
  const [rc, rg] = canvas(hw, hh);
  const nimg = ng.createImageData(hw, hh);
  const rimg = rg.createImageData(hw, hh);
  const at = (x: number, y: number): number => src[(((y + hh) % hh) * hw + ((x + hw) % hw)) * 4] / 255;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < hw; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * hw + x) * 4;
      nimg.data[i] = (-dx * inv * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = (dy * inv * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      nimg.data[i + 3] = 255;
      // Roughness lives in the green channel: open pores are dull, the polished ridges between
      // them a little shinier where fingers have worn the wood.
      const h = at(x, y);
      const rough = Math.max(0.35, Math.min(1, 1.25 - h * 0.75));
      rimg.data[i] = rimg.data[i + 1] = rimg.data[i + 2] = rough * 255;
      rimg.data[i + 3] = 255;
    }
  ng.putImageData(nimg, 0, 0);
  rg.putImageData(rimg, 0, 0);
  const normal = new THREE.CanvasTexture(nc);
  normal.anisotropy = 8;
  const roughness = new THREE.CanvasTexture(rc);
  return { colour, normal, roughness };
}

/**
 * Ambient occlusion, painted once: light does not reach the crease where a fret wire meets
 * the wood, the foot of the nut, or the edge under the binding. Doing this on the screen every
 * frame costs a phone dearly; these creases never move, so it is baked.
 */
export function occlusion(): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  const u = (x: number): number => ((x - X0) / (X1 - X0)) * W;
  const band = (x: number, half: number, dark: number): void => {
    const gr = g.createLinearGradient(u(x) - half, 0, u(x) + half, 0);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, `rgba(0,0,0,${dark})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(u(x) - half, 0, half * 2, H);
  };
  for (let n = 1; n <= 5; n++) band(fretX(n), 16, 0.6);
  band(0, 26, 0.7);
  for (const y of [0, H]) {
    const gr = g.createLinearGradient(0, y, 0, y ? H - 22 : 22);
    gr.addColorStop(0, 'rgba(0,0,0,.6)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(0, y ? H - 22 : 0, W, 22);
  }
  return new THREE.CanvasTexture(c);
}

/** Fine ridges across a wound string, as a normal map: the winding catches the light. */
export function winding(): THREE.CanvasTexture {
  const [c, g] = canvas(64, 4);
  const img = g.createImageData(64, 4);
  for (let x = 0; x < 64; x++) {
    const slope = Math.cos((x / 8) * Math.PI * 2) * 0.55;
    const inv = 1 / Math.hypot(slope, 1);
    for (let y = 0; y < 4; y++) {
      const i = (y * 64 + x) * 4;
      img.data[i] = (-slope * inv * 0.5 + 0.5) * 255;
      img.data[i + 1] = 128;
      img.data[i + 2] = (inv * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(220, 1);
  return t;
}

/** A letter, number or mark drawn onto a small square, for labels that lie on the neck. */
export function glyph(text: string, colour: string, weight = 700, size = 86): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = colour;
  g.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A ring: the mark for an open string. */
export function ringMark(colour: string): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.strokeStyle = colour;
  g.lineWidth = 12;
  g.beginPath();
  g.arc(64, 64, 34, 0, Math.PI * 2);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round blob that fades to nothing: contact shadows, haze and light shafts. */
export function blob(inner: string, stretch = 1): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.save();
  g.translate(64, 64);
  g.scale(1, stretch);
  g.translate(-64, -64);
  g.fillRect(0, 0, 128, 128 / stretch + 128);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
