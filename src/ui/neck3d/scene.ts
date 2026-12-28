/**
 * The neck in real 3D. It is built in twelve layers, in the order a film or game scene is lit
 * and dressed, and `level` says how many of them are switched on: that is how each step can be
 * looked at alone, and how a slow phone can be given a cheaper picture.
 *
 *   1 procedural noise     rosewood grain made in code
 *   2 normal mapping       pores and string windings catch the light
 *   3 roughness            dull oiled wood, bright frets and strings
 *   4 ambient occlusion    creases at frets, nut and edges; contact shade under fingertips
 *   5 soft shadows         one warm light, 14 degrees over the horizon
 *   6 high poly            curved, tapered board, crowned frets, binding, shaped fingertips
 *   7 clear coat           lacquer on binding, headstock, neck and fingertips
 *   8 planar reflection    the neck mirrored, softly, in the stage floor
 *   9 volumetric fog       warm haze, thicker low down, with shafts of light
 *  10 motion blur          a ringing string smears; everything else stays sharp
 *  11 emissive bloom       only the lime marks glow
 *  12 ACES tone mapping    applied last, so bright things roll off softly
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { CHORDS, type ChordName } from '../../music/chords';
import {
  RADIUS,
  WIDEN,
  X0,
  X1,
  fovFor,
  fretX,
  halfWidth,
  padAt,
  shape,
  stringY,
  stringZ,
  type Press,
} from './layout';
import { blob, glyph, occlusion, ringMark, winding, wood } from './textures';

export interface NeckOptions {
  /** How many of the twelve layers to draw. */
  level?: number;
  leftHanded?: boolean;
  /** Less motion asked for: fingers jump, strings do not shake. */
  calm?: boolean;
  /** Called once if this device cannot keep up, so the caller can show the simple neck. */
  onSlow?: () => void;
  /** Never give up on a slow device: for taking still frames. */
  patient?: boolean;
}

const LIME = 0xc6f432;
const NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];
const GAUGE = [0.03, 0.025, 0.02, 0.014, 0.011, 0.009];
const FLOOR = -1.1;
const MID = (X0 + X1) / 2;
/** A fingertip's depth across the strings that looks round once the neck is drawn wider. */
const ROUND = 1.05 / WIDEN;

interface Finger {
  group: THREE.Group;
  pad: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  label: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  shade: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  to: THREE.Vector3;
  reach: number;
  on: number;
  want: number;
  key: string;
}
interface Wire {
  core: THREE.Mesh;
  smear: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null;
  amp: number;
  at: number;
}
interface Flash {
  ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  at: number;
}

export class NeckScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.PerspectiveCamera(40, 1.5, 0.1, 100);
  private readonly neck = new THREE.Group();
  private readonly level: number;
  private readonly hi: boolean;
  private readonly opts: NeckOptions;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private mirror: Reflector | null = null;
  private sun!: THREE.DirectionalLight;
  // Kept low and brought up by the exposure instead: the scene's brightest lit surface then
  // stays well under the lime marks, so the glow can single those out.
  private sunBase = 2.6;
  private readonly fingers: Finger[] = [];
  private readonly ghosts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly wires: Wire[] = [];
  private readonly marks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly flashes: Flash[] = [];
  private readonly labels: THREE.Object3D[] = [];
  private readonly openTex: THREE.Texture;
  private readonly muteTex: THREE.Texture;
  private frets: readonly number[] = [0, 0, 0, 0, 0, 0];
  private lifted = false;
  private raf = 0;
  private last = 0;
  private pulse = 0;
  private slow = 0;
  private tier = 2;
  private gone = false;
  private w = 300;
  private h = 200;

  constructor(canvas: HTMLCanvasElement, opts: NeckOptions = {}) {
    this.opts = opts;
    this.level = opts.level ?? 12;
    this.hi = this.level >= 6;
    const r = (this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    }));
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    // 12. Tone mapping last: without it the warm light clips to flat white on the frets.
    // (Before that step the same exposure is applied with a hard clip, to show what ACES fixes.)
    r.toneMapping = this.level >= 12 ? THREE.ACESFilmicToneMapping : THREE.LinearToneMapping;
    r.toneMappingExposure = this.level >= 12 ? 2.1 : 1.45;
    r.shadowMap.enabled = this.level >= 5;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color(0x0e0f0c);
    // Metal needs something to reflect, or frets and strings render black.
    if (this.level >= 3) {
      const pm = new THREE.PMREMGenerator(r);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.17;
      pm.dispose();
    }
    this.openTex = ringMark('#f2f3ee');
    this.muteTex = glyph('×', '#ff8a6a', 600, 110);

    this.build();
    this.light();
    if (this.level >= 8) this.reflect();
    if (this.level >= 9) this.haze();
    this.neck.scale.z = WIDEN;
    this.scene.add(this.neck);
    this.setLeftHanded(!!opts.leftHanded);
    if (this.level >= 11) this.post();
    this.resize(canvas.clientWidth || 300, canvas.clientHeight || 200);
  }

  // ---------------------------------------------------------------- building

  private crown = (z: number): number => (this.hi ? Math.sqrt(RADIUS * RADIUS - z * z) - RADIUS : 0);
  private half = (x: number): number => (this.hi ? halfWidth(x) : halfWidth(3));

  /** A material, with each physical property only where its layer is switched on. */
  private mat(p: {
    colour: number;
    rough: number;
    metal?: number;
    coat?: number;
    map?: THREE.Texture | null;
  }): THREE.MeshPhysicalMaterial {
    const L = this.level;
    return new THREE.MeshPhysicalMaterial({
      color: p.colour,
      map: p.map ?? null,
      // 3. Before the roughness layer everything is the same flat, chalky surface.
      roughness: L >= 3 ? p.rough : 0.85,
      metalness: L >= 3 ? (p.metal ?? 0) : 0,
      // 7. Lacquer is a second, glossy layer over the paint underneath.
      clearcoat: L >= 7 ? (p.coat ?? 0) : 0,
      clearcoatRoughness: 0.14,
    });
  }

  private build(): void {
    const L = this.level;
    const add = (m: THREE.Object3D): void => void this.neck.add(m);

    // The board. 6: curved across and tapered along; before that, a flat slab.
    const bg = new THREE.PlaneGeometry(X1 - X0, 2, this.hi ? 40 : 1, this.hi ? 24 : 1);
    bg.rotateX(-Math.PI / 2);
    bg.translate(MID, 0, 0);
    const p = bg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i) * this.half(x);
      p.setZ(i, z);
      p.setY(i, this.crown(z));
    }
    bg.computeVertexNormals();
    const maps = L >= 1 ? wood() : null;
    const boardMat = this.mat({
      colour: maps ? 0xffffff : 0x4a2d1b,
      rough: 0.7,
      coat: 0.18,
      map: maps?.colour,
    });
    if (maps && L >= 2) {
      boardMat.normalMap = maps.normal;
      boardMat.normalScale.set(0.9, 0.9);
    }
    if (maps && L >= 3) boardMat.roughnessMap = maps.roughness;
    if (L >= 4) {
      boardMat.aoMap = occlusion();
      boardMat.aoMapIntensity = 1;
    }
    const board = new THREE.Mesh(bg, boardMat);
    board.receiveShadow = true;
    add(board);

    if (this.hi) {
      // The neck behind the board, the binding along both edges, the start of the headstock.
      const back = new THREE.Mesh(
        new THREE.CylinderGeometry(1, 1, X1 - X0, 32, 1, false, Math.PI, Math.PI),
        this.mat({ colour: 0x5a3a1e, rough: 0.35, coat: 1 }),
      );
      back.rotation.z = Math.PI / 2;
      back.scale.set(0.55, 1, 0.93);
      back.position.set(MID, -0.1, 0);
      back.castShadow = true;
      add(back);
      for (const side of [-1, 1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 20; i++) {
          const x = X0 + ((X1 - X0) * i) / 20;
          const z = side * halfWidth(x);
          pts.push(new THREE.Vector3(x, this.crown(z) - 0.045, z));
        }
        const edge = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.05, 8),
          this.mat({ colour: 0xe8dcc0, rough: 0.3, coat: 1 }),
        );
        edge.castShadow = true;
        add(edge);
      }
      const hg = new THREE.PlaneGeometry(1.1, 2, 4, 24);
      hg.rotateX(-Math.PI / 2);
      hg.translate(X0 + 0.55, 0, 0);
      const hp = hg.attributes.position;
      for (let i = 0; i < hp.count; i++) {
        const z = hp.getZ(i) * halfWidth(-1);
        hp.setZ(i, z);
        hp.setY(i, this.crown(z) + 0.004);
      }
      hg.computeVertexNormals();
      const head = new THREE.Mesh(hg, this.mat({ colour: 0x6b4526, rough: 0.3, coat: 1 }));
      head.receiveShadow = true;
      add(head);
    }

    // Frets: round wires with a crown that follow the board's curve; before 6, thin bars.
    const fretMat = this.mat({ colour: 0xd9d6cc, rough: 0.22, metal: 1 });
    for (let n = 1; n <= 5; n++) {
      const x = fretX(n);
      const w = this.half(x) - 0.03;
      let geo: THREE.BufferGeometry;
      if (this.hi) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 12; i++) {
          const z = -w + (2 * w * i) / 12;
          pts.push(new THREE.Vector3(x, this.crown(z) + 0.012, z));
        }
        geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.045, 10);
      } else geo = new THREE.BoxGeometry(0.07, 0.05, 2 * w).translate(x, 0.025, 0);
      const f = new THREE.Mesh(geo, fretMat);
      f.castShadow = f.receiveShadow = true;
      add(f);
    }
    const nut = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, this.hi ? 0.17 : 0.1, 2 * this.half(0) - 0.04),
      this.mat({ colour: 0xf1ead6, rough: 0.45, coat: 0.4 }),
    );
    nut.position.set(-0.1, this.hi ? 0.02 : 0.05, 0);
    nut.castShadow = nut.receiveShadow = true;
    add(nut);
    for (const n of [3, 5]) {
      const dot = new THREE.Mesh(
        new THREE.CircleGeometry(0.12, 32).scale(1, 1 / WIDEN, 1),
        this.mat({ colour: 0xe9e4d4, rough: 0.25, coat: 1 }),
      );
      dot.rotation.x = -Math.PI / 2;
      dot.position.set((fretX(n - 1) + fretX(n)) / 2, 0.004, 0);
      add(dot);
    }

    // Strings: three wound in bronze, three plain steel.
    const wound = L >= 2 ? winding() : null;
    for (let s = 0; s < 6; s++) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const x = X0 + ((X1 - X0) * i) / 8;
        pts.push(new THREE.Vector3(x, this.sy(s, x), stringZ(s, x)));
      }
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, GAUGE[s], this.hi ? 8 : 4);
      const m = this.mat(
        s < 3 ? { colour: 0xc9965a, rough: 0.42, metal: 1 } : { colour: 0xe6e6e0, rough: 0.18, metal: 1 },
      );
      if (s < 3 && wound) {
        m.normalMap = wound;
        m.normalScale.set(0.8, 0.8);
      }
      const core = new THREE.Mesh(geo, m);
      core.castShadow = true;
      add(core);
      // 10. The smear: the same string, see-through, swelling where it swings.
      let smear: Wire['smear'] = null;
      if (L >= 10) {
        smear = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({
            color: s < 3 ? 0xe0b070 : 0xffffff,
            transparent: true,
            opacity: 0,
            depthWrite: false,
          }),
        );
        smear.visible = false;
        add(smear);
      }
      this.wires.push({ core, smear, amp: 0, at: 0 });

      // String name on the headstock side, and the open or muted mark beside the nut.
      const name = this.flat(0.44, glyph(NAMES[s], '#f2f3ee', 700, 88), 1);
      name.position.set(X0 + 0.28, this.sy(s, X0) + 0.06, stringZ(s, X0 + 0.3));
      add(name);
      this.labels.push(name);
      const mark = this.flat(0.36, this.openTex, 0);
      mark.position.set(-0.52, this.sy(s, -0.5) + 0.07, stringZ(s, -0.5));
      add(mark);
      this.labels.push(mark);
      this.marks.push(mark);
    }

    // Fingertips, and the rings that show where they go next.
    for (let g = 1; g <= 4; g++) {
      const group = new THREE.Group();
      const padMat = this.mat({ colour: 0x6f9a00, rough: 0.5, coat: 0.6 });
      padMat.transparent = true;
      // Mostly lit from within, so the brand lime survives the warm light and the tone mapping.
      padMat.emissive.set(0x8fc010);
      padMat.emissiveIntensity = this.level >= 12 ? 0.42 : 0.6;
      const pad = new THREE.Mesh(
        this.hi ? new THREE.SphereGeometry(0.3, 32, 20) : new THREE.CylinderGeometry(0.3, 0.3, 0.16, 12),
        padMat,
      );
      pad.scale.set(1.05, 0.5, ROUND);
      pad.castShadow = true;
      const label = this.flat(0.5, glyph(String(g), '#16190a'), 1);
      label.position.y = this.hi ? 0.165 : 0.09;
      this.labels.push(label);
      // 4. Where a fingertip presses the board it blocks the light around itself.
      let shade: Finger['shade'] = null;
      if (L >= 4) {
        shade = this.flat(0.95, blob('rgba(0,0,0,.75)'), 1);
        shade.position.y = -0.1;
        shade.renderOrder = 1;
        group.add(shade);
      }
      group.add(pad, label);
      group.visible = false;
      add(group);
      this.fingers.push({
        group,
        pad,
        label,
        shade,
        to: new THREE.Vector3(3, 1, 0),
        reach: 0,
        on: 0,
        want: 0,
        key: '',
      });

      const ghost = new THREE.Mesh(
        new THREE.RingGeometry(0.25, 0.31, 40).scale(1, 1 / WIDEN, 1),
        new THREE.MeshBasicMaterial({
          color: this.glow(2.4),
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      ghost.rotation.x = -Math.PI / 2;
      ghost.visible = false;
      add(ghost);
      this.ghosts.push(ghost);
    }

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({
        color: 0x0b0c09,
        roughness: 0.6,
        transparent: L >= 8,
        opacity: L >= 8 ? 0.88 : 1,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR;
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  private sy(s: number, x: number): number {
    return this.hi ? stringY(s, x) : 0.07 + 0.02 * (x / 7);
  }

  /** Lime, brighter than white once the glow layer is on, so that only it blooms. */
  private glow(k: number): THREE.Color {
    return new THREE.Color(LIME).multiplyScalar(this.level >= 11 ? k : Math.min(1, k));
  }

  /** A small picture lying flat on the neck, drawn at its true shape despite the widening. */
  private flat(
    size: number,
    map: THREE.Texture,
    opacity: number,
  ): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size / WIDEN),
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, fog: false }),
    );
    m.rotation.x = -Math.PI / 2;
    return m;
  }

  private light(): void {
    if (this.level < 5) {
      // Before the light is designed: flat, from above, no shadows. Everything looks pasted on.
      this.scene.add(new THREE.AmbientLight(0xffffff, 1.0));
      const top = new THREE.DirectionalLight(0xffffff, 0.9);
      top.position.set(2, 8, 3);
      this.scene.add(top);
      this.sun = top;
      this.sunBase = 0.9;
      return;
    }
    // 5. One warm sun, 14 degrees over the horizon, from the headstock side: long soft shadows
    // from every fret, the nut and each fingertip.
    const sun = (this.sun = new THREE.DirectionalLight(0xffc98a, this.sunBase));
    const away = Math.hypot(10, 3.2);
    sun.position.set(-7, away * Math.tan((14 * Math.PI) / 180), -3.2);
    sun.target.position.set(3, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.radius = 6;
    sun.shadow.blurSamples = 12;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 0.5, far: 30 });
    this.scene.add(sun, sun.target);
    this.scene.add(new THREE.HemisphereLight(0x8fa0b8, 0x1a120a, 0.25));
    const rim = new THREE.DirectionalLight(LIME, 0.22);
    rim.position.set(6, 3, 6);
    this.scene.add(rim);
  }

  /** 8. The floor as a dim mirror. Rendered small on purpose: the low resolution is the blur. */
  private reflect(): void {
    const mirror = (this.mirror = new Reflector(new THREE.PlaneGeometry(40, 40), {
      textureWidth: 384,
      textureHeight: 384,
      color: 0x8c8c8c,
    }));
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = FLOOR - 0.01;
    this.scene.add(mirror);
  }

  /** 9. Haze that hugs the floor and takes the colour of the light, with shafts coming through it. */
  private haze(): void {
    this.scene.fog = new THREE.FogExp2(0x1c160c, 0.03);
    const soft = blob('rgba(255,196,130,.5)');
    for (let i = 0; i < 3; i++) {
      const layer = new THREE.Mesh(
        new THREE.PlaneGeometry(26, 14),
        new THREE.MeshBasicMaterial({
          map: soft,
          transparent: true,
          opacity: 0.085 - i * 0.02,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        }),
      );
      layer.rotation.x = -Math.PI / 2;
      layer.position.set(2.5 - i, FLOOR + 0.15 + i * 0.3, -1.5 + i * 0.8);
      this.scene.add(layer);
    }
    const shaft = blob('rgba(255,205,150,.55)', 0.16);
    for (let i = 0; i < 4; i++) {
      const ray = new THREE.Mesh(
        new THREE.PlaneGeometry(16, 3.4),
        new THREE.MeshBasicMaterial({
          map: shaft,
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          fog: false,
        }),
      );
      // Laid along the light's own direction, fanned a little, standing up from the floor.
      ray.position.set(-3 + i * 2.6, 0.2, -4.6 + i * 0.4);
      ray.rotation.set(-0.5, 0.32 + i * 0.05, 0.19);
      this.scene.add(ray);
    }
  }

  /** 11. Bloom over everything brighter than white, which by design is only the lime marks. */
  private post(): void {
    // Its own drawing surface keeps edge smoothing, which a plain one would lose: thin strings
    // turn into staircases without it.
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    const c = (this.composer = new EffectComposer(this.renderer, target));
    c.addPass(new RenderPass(this.scene, this.cam));
    // The threshold sits above the brightest glint the warm light can raise on a fret, so the
    // only pixels that pass it are the ones made brighter than white on purpose.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.3, 2.0);
    c.addPass(this.bloom);
    c.addPass(new OutputPass());
  }

  // ---------------------------------------------------------------- driving

  setLeftHanded(on: boolean): void {
    this.neck.scale.x = on ? -1 : 1;
    this.neck.position.x = on ? 2 * MID : 0;
    // Letters and numbers must not read backwards in the mirror image.
    for (const l of this.labels) l.scale.x = on ? -1 : 1;
    this.kick();
  }

  setLifted(on: boolean): void {
    this.lifted = on;
    this.kick();
  }

  setChord(name: ChordName | null): void {
    this.frets = name ? CHORDS[name].frets : [0, 0, 0, 0, 0, 0];
    const presses = shape(name);
    for (let g = 1; g <= 4; g++) {
      const f = this.fingers[g - 1];
      const p: Press | undefined = presses[g];
      if (!p) {
        f.want = 0;
        f.key = '';
        continue;
      }
      const at = padAt(p);
      f.to.set(at.x, (this.hi ? at.y : 0.1) + 0, at.z);
      f.reach = at.reach;
      f.want = 1;
      const key = `${p.fret}:${p.from}:${p.to}`;
      if (key !== f.key && f.key !== '' && !this.opts.calm) this.flash(f.to);
      if (f.key === '' && f.on < 0.05) f.group.position.set(at.x, f.to.y + 0.8, at.z + 0.5);
      f.key = key;
    }
    this.marks.forEach((m, s) => {
      const fr = this.frets[s];
      m.material.map = fr < 0 ? this.muteTex : this.openTex;
      m.material.opacity = name && fr <= 0 ? 0.95 : 0;
      m.material.needsUpdate = true;
    });
    this.kick();
  }

  setGhost(name: ChordName | null): void {
    const presses = shape(name);
    for (let g = 1; g <= 4; g++) {
      const ghost = this.ghosts[g - 1];
      const p = presses[g];
      ghost.visible = !!p;
      if (!p) continue;
      const at = padAt(p);
      ghost.position.set(at.x, (this.hi ? at.y - 0.08 : 0.05) + 0.02, at.z);
      ghost.scale.set(1, 1, 1 + at.reach / 0.25);
      ghost.material.opacity = 0.75;
    }
    this.kick();
  }

  /** A down stroke goes thickest string first. */
  strum(up = false, strength = 1): void {
    if (this.opts.calm) return;
    const now = performance.now();
    let k = 0;
    for (let q = 0; q < 6; q++) {
      const s = up ? 5 - q : q;
      if (this.frets[s] < 0 || (up && q > 3)) continue;
      this.wires[s].amp = strength;
      this.wires[s].at = now + k++ * 14;
    }
    this.pulse = Math.max(this.pulse, strength > 0.7 ? 1 : 0.4);
    this.kick();
  }

  ring(s: number, strength = 1): void {
    if (this.opts.calm) return;
    this.wires[s].amp = strength;
    this.wires[s].at = performance.now();
    this.kick();
  }

  /** A lime ring that opens out from a fingertip as it lands somewhere new. */
  private flash(at: THREE.Vector3): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.31, 0.36, 40).scale(1, 1 / WIDEN, 1),
      new THREE.MeshBasicMaterial({
        color: this.glow(3.2),
        transparent: true,
        opacity: 1,
        depthWrite: false,
        fog: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, at.y + 0.02, at.z);
    this.neck.add(ring);
    this.flashes.push({ ring, at: performance.now() + 110 });
  }

  resize(w: number, h: number): void {
    if (w < 2 || h < 2) return;
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    // Bloom at half size: it is a blur anyway, and a quarter of the pixels to fill.
    this.bloom?.resolution.set(w / 2, h / 2);
    this.cam.aspect = w / h;
    this.cam.fov = fovFor(this.cam.aspect);
    // A wide, short canvas looks down more steeply so the six strings still fill its height.
    const tall = Math.min(1, Math.max(0, (this.cam.aspect - 1.3) / 1.2));
    this.cam.position.set(2.9, 6.0 + tall * 0.6, 3.6 - tall * 1.3);
    this.cam.lookAt(2.9, 0, 0.12 - tall * 0.1);
    this.cam.updateProjectionMatrix();
    this.kick();
  }

  // ---------------------------------------------------------------- drawing

  /** Draw only while something is moving; a still neck costs nothing. */
  private kick(): void {
    if (this.raf || this.gone) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    this.raf = 0;
    if (this.gone) return;
    const ms = now - this.last;
    const dt = Math.min(0.05, ms / 1000);
    this.last = now;
    let moving = false;
    const calm = !!this.opts.calm;

    for (const f of this.fingers) {
      const glide = calm ? 1 : 1 - Math.pow(0.0005, dt);
      f.on += (f.want - f.on) * (calm ? 1 : Math.min(1, dt * 12));
      const p = f.group.position;
      const far = Math.hypot(f.to.x - p.x, f.to.z - p.z);
      // A finger lifts off the string to travel and comes down as it arrives.
      const up = (1 - f.on) * 0.9 + Math.min(0.35, far * 0.25) + (this.lifted ? 0.45 : 0);
      p.x += (f.to.x - p.x) * glide;
      p.z += (f.to.z - p.z) * glide;
      p.y += (f.to.y + up - p.y) * (calm ? 1 : Math.min(1, dt * 14));
      const wide = ROUND + f.reach / 0.3;
      f.pad.scale.z += (wide - f.pad.scale.z) * glide;
      const seen = Math.min(1, f.on * 1.4) * (this.lifted ? 0.45 : 1);
      f.pad.material.opacity = f.label.material.opacity = seen;
      if (f.shade) {
        // The contact shade tightens and darkens as the fingertip comes down onto the wood.
        const down = Math.max(0, 1 - (p.y - f.to.y) / 0.5);
        f.shade.material.opacity = 0.8 * down * seen;
        f.shade.position.y = -(p.y - f.to.y) - 0.1;
        f.shade.scale.z = 1 + f.reach / 0.3;
      }
      f.group.visible = f.on > 0.02;
      if (Math.abs(f.want - f.on) > 0.01 || far > 0.004 || Math.abs(f.to.y + up - p.y) > 0.004) moving = true;
    }

    for (let s = 0; s < 6; s++) {
      const w = this.wires[s];
      const age = (now - w.at) / 1000;
      const a = age < 0 ? w.amp * 0.001 : w.amp * Math.exp(-age * 2.6);
      const wob = Math.sin(now * 0.06 * (1 + s * 0.13)) * a * 0.012;
      w.core.position.y = wob;
      if (w.smear) {
        w.smear.visible = a > 0.01;
        // Swell upward only, about the string's own height: scaling across the neck would slide
        // the smear off its string.
        w.smear.scale.set(1, 1 + a * 6, 1);
        w.smear.position.y = -this.sy(s, 3) * a * 6 + wob;
        w.smear.material.opacity = Math.min(0.34, a * 0.42);
      }
      if (a > 0.01 || age < 0) moving = true;
      else w.amp = 0;
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      const t = (now - f.at) / 520;
      if (t >= 1) {
        this.neck.remove(f.ring);
        f.ring.geometry.dispose();
        f.ring.material.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      f.ring.visible = t >= 0;
      f.ring.scale.setScalar(1 + Math.max(0, t) * 1.5);
      f.ring.material.opacity = 1 - Math.max(0, t);
      moving = true;
    }

    // The light swells on a strong strum and settles back.
    this.pulse *= Math.pow(0.02, dt);
    this.sun.intensity = this.sunBase * (1 + this.pulse * 0.45);
    if (this.pulse > 0.01) moving = true;
    const beat = 0.6 + 0.25 * Math.sin(now / 240);
    let ghosting = false;
    for (const g of this.ghosts)
      if (g.visible) {
        g.material.opacity = calm ? 0.75 : beat;
        ghosting = true;
      }
    if (ghosting && !calm) moving = true;

    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.cam);

    // A device that cannot hold 25 frames a second gets a cheaper picture, then the simple neck.
    if (!this.opts.patient && moving && ms > 0 && ms < 400) {
      this.slow = ms > 40 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 45) {
        this.slow = 0;
        this.cheaper();
      }
    }
    if (moving) this.raf = requestAnimationFrame(this.frame);
  };

  private cheaper(): void {
    this.tier--;
    if (this.tier === 1) {
      this.composer = null;
      if (this.mirror) this.mirror.visible = false;
      this.renderer.setPixelRatio(Math.min(1.25, window.devicePixelRatio || 1));
      this.renderer.setSize(this.w, this.h, false);
    } else if (this.tier === 0) {
      this.renderer.shadowMap.enabled = false;
      this.sun.castShadow = false;
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(this.w, this.h, false);
    } else this.opts.onSlow?.();
  }

  dispose(): void {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.mirror?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
