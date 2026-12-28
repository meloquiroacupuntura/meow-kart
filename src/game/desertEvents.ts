import * as THREE from 'three';
import type { createTrackPath, TrackEventEffect, TrackEvents } from './trackCore';
import type { TrackHazardSettings } from './types';
import { boxProjectUv, seededRandom } from './desertKit';
import { createFrame, frameAt } from './desertLandmarks';

type TrackPath = ReturnType<typeof createTrackPath>;

/**
 * Tempestade de areia e armadilhas do deserto.
 * Tudo é função do relógio da corrida e da semente: no online cada computador calcula o mesmo.
 */

const STORM_FIRST = 14;
const STORM_EVERY = 32;
const STORM_WARNING = 3;
const STORM_HALF_LENGTH = 125;

/**
 * Patada da esfinge: o golpe é curto demais para pegar quem passa em velocidade.
 * Volta de 7 s, sendo 1,35 s de patada em cada lado. A patada bate longe da borda,
 * deixando uma faixa segura junto à mureta, avisada pela poeira que levanta.
 */
const PAW_CYCLE = 7;
const PAW_WARN = 2.6;
const PAW_WAVE = 1.35;
/** Largura, a partir do centro, que a patada não alcança (a faixa segura na borda) */
const PAW_ALCOVE = 1.3;
const PAW_REACH = 6.5;
/** Nem toda patada o bot acerta o desvio: na lista, 1 = erra e é atingido */
const PAW_BOT_MISS = [0, 1, 0, 0, 1, 0, 0, 0];

const BOULDER_CYCLE = 9;
const BOULDER_WARN = 2.4;
const BOULDER_ROLL = 3.4;
const BOULDER_RADIUS = 2.3;
const BOULDER_SPAN = 13.4;

const FLAME_CYCLE = 3.6;
const FLAME_ON = 1.5;

const GUST_CYCLE = 10;
const GUST_ON = 4;

const RING_RADIUS = 2.9;

interface Storm {
  start: number;
  duration: number;
  s: number;
  side: number;
}

const wrapDist = (from: number, to: number, total: number): number => {
  let d = (to - from) % total;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  return d;
};
const mod = (v: number, m: number) => ((v % m) + m) % m;
const smooth = THREE.MathUtils.smoothstep;

export function createDesertEvents(
  group: THREE.Group,
  path: TrackPath,
  // Patas na ordem esquerda, direita
  parts: { paws: THREE.Object3D[]; pawS: number; rockMaterial: THREE.Material }
): TrackEvents {
  const { totalLength } = path;
  const at = (f: number) => f * totalLength;
  const boulders = [
    { s: at(0.395), phase: 0, dir: 1 },
    { s: at(0.79), phase: 4.2, dir: -1 },
  ];
  const flames = [
    { s: at(0.109), side: -1, phase: 0 },
    { s: at(0.123), side: 1, phase: 1.2 },
    { s: at(0.137), side: -1, phase: 2.4 },
  ];
  const gust = { from: at(0.518), to: at(0.566) };
  const gapFirst = path.samples.find((s) => s.isJumpGap)!;
  const gapLast = [...path.samples].reverse().find((s) => s.isJumpGap)!;
  const ringS = (gapFirst.s + gapLast.s) / 2;
  const ringLanes = [-4.8, 0, 4.8];

  const settings = { storm: true, traps: true };
  let seed = 1;
  const storms: Storm[] = [];
  const cooldown = new Map<string, number>();
  const frame = createFrame();

  const stormAt = (k: number): Storm => {
    while (storms.length <= k) {
      const rand = seededRandom(seed * 7919 + storms.length * 104729);
      const n = storms.length;
      let f = rand();
      // Nunca dentro do túnel nem em cima do salto
      while ((f > 0.07 && f < 0.17) || (f > 0.6 && f < 0.72)) f = rand();
      storms.push({
        start: STORM_FIRST + n * STORM_EVERY + rand() * 9,
        duration: 12 + rand() * 6,
        s: f * totalLength,
        side: rand() < 0.5 ? -1 : 1,
      });
    }
    return storms[k];
  };

  /** Tempestade em curso (ou se formando) neste instante */
  const currentStorm = (t: number): Storm | null => {
    if (!settings.storm || t < STORM_FIRST - STORM_WARNING) return null;
    const guess = Math.max(0, Math.floor((t - STORM_FIRST) / STORM_EVERY));
    for (const k of [guess, guess + 1]) {
      const st = stormAt(k);
      if (t > st.start - STORM_WARNING && t < st.start + st.duration) return st;
    }
    return null;
  };
  const stormStrength = (st: Storm, t: number): number =>
    smooth(t, st.start, st.start + 1.6) * (1 - smooth(t, st.start + st.duration - 2, st.start + st.duration));
  const stormCover = (st: Storm, s: number): number =>
    1 - smooth(Math.abs(wrapDist(st.s, s, totalLength)), STORM_HALF_LENGTH * 0.68, STORM_HALF_LENGTH);

  const pawState = (t: number) => {
    const c = mod(t, PAW_CYCLE);
    const k = Math.floor(t / PAW_CYCLE);
    const side = k % 2 === 0 ? -1 : 1;
    const slam = PAW_CYCLE - PAW_WAVE;
    const lift = smooth(c, slam - PAW_WARN, slam - 0.3) * (c < slam ? 1 : 0);
    const wave = c >= slam ? (c - slam) / PAW_WAVE : -1;
    return { side, k, lift, wave, ready: wave >= 0 || lift > 0.55, aim: lift > 0.04 || wave >= 0 };
  };
  /** O bot só larga o desvio depois de reagir: quanto mais perto, mais fácil escapar. */
  const botPawBite = (k: number, d: number) => PAW_BOT_MISS[mod(k, PAW_BOT_MISS.length)] === 1 && d < 30;
  const boulderState = (b: (typeof boulders)[number], t: number) => {
    const c = mod(t + b.phase, BOULDER_CYCLE);
    const from = BOULDER_CYCLE - BOULDER_ROLL;
    const k = (c - from) / BOULDER_ROLL;
    return {
      warn: c > from - BOULDER_WARN && c < from,
      rolling: k >= 0,
      lateral: b.dir * THREE.MathUtils.lerp(-BOULDER_SPAN, BOULDER_SPAN, Math.max(0, k)),
    };
  };
  const flameOn = (f: (typeof flames)[number], t: number) => mod(t + f.phase, FLAME_CYCLE) < FLAME_ON;
  const gustState = (t: number) => {
    const c = mod(t, GUST_CYCLE);
    const side = Math.floor(t / GUST_CYCLE) % 2 === 0 ? 1 : -1;
    return { side, power: c < GUST_ON ? smooth(c, 0, 0.7) * (1 - smooth(c, GUST_ON - 0.7, GUST_ON)) : 0 };
  };

  /* ───────────── Peças visíveis ───────────── */

  const place = (obj: THREE.Object3D, s: number, lateral: number, y: number): void => {
    frameAt(path, s, frame);
    obj.position.copy(frame.point).addScaledVector(frame.right, lateral);
    obj.position.y += y;
    obj.rotation.y = Math.atan2(frame.tangent.x, frame.tangent.z);
  };
  const decal = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 };
  const softDisc = (inner: string, outer: string): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 63);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };
  const shadowTex = softDisc('rgba(60,20,8,0.95)', 'rgba(60,20,8,0)');
  const puffTex = softDisc('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');
  const flat = (w: number, h: number) => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);

  const pawShadows = [-1, 1].map((side) => {
    const m = new THREE.Mesh(flat(11, 13), new THREE.MeshBasicMaterial({ map: shadowTex, ...decal }));
    place(m, parts.pawS, side * 5.2, 0.1);
    group.add(m);
    return m;
  });
  const waveMat = new THREE.MeshStandardMaterial({ color: 0xe0b06c, roughness: 1, transparent: true, opacity: 0.9 });
  const wave = new THREE.Mesh(new THREE.TorusGeometry(1, 0.17, 8, 28, Math.PI).rotateX(Math.PI / 2), waveMat);
  group.add(wave);

  const boulderGeo = new THREE.IcosahedronGeometry(BOULDER_RADIUS, 2);
  const bp = boulderGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) {
    const k = 0.95 + 0.07 * Math.sin(bp.getX(i) * 2.1 + bp.getY(i) * 1.7) * Math.cos(bp.getZ(i) * 2.3);
    bp.setXYZ(i, bp.getX(i) * k, bp.getY(i) * k, bp.getZ(i) * k);
  }
  boulderGeo.computeVertexNormals();
  boxProjectUv(boulderGeo, 0.22);
  boulderGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(bp.count * 3).fill(0.62), 3));
  const boulderMeshes = boulders.map(() => {
    const m = new THREE.Mesh(boulderGeo, parts.rockMaterial);
    m.castShadow = true;
    group.add(m);
    return m;
  });
  const lanes = boulders.map((b) => {
    const m = new THREE.Mesh(flat(20, 5.4), new THREE.MeshBasicMaterial({ color: 0xff5a1f, opacity: 0.3, ...decal }));
    place(m, b.s, 0, 0.1);
    group.add(m);
    return m;
  });

  const flameMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xff8a1e).multiplyScalar(1.9),
    transparent: true,
    opacity: 0.86,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameGeo = new THREE.ConeGeometry(1.25, 12.5, 12, 1, true).rotateZ(-Math.PI / 2).translate(6.2, 0, 0);
  const flameMeshes = flames.map((f) => {
    const holder = new THREE.Group();
    place(holder, f.s, f.side * 11.6, 1.25);
    // +X local aponta para a esquerda da pista: vira a chama para o centro
    holder.rotation.y += f.side > 0 ? 0 : Math.PI;
    const m = new THREE.Mesh(flameGeo, flameMat);
    holder.add(m);
    const mark = new THREE.Mesh(flat(11, 4), new THREE.MeshBasicMaterial({ map: shadowTex, ...decal }));
    mark.position.set(5.6, -1.15, 0);
    holder.add(mark);
    group.add(holder);
    return m;
  });

  const ringMat = new THREE.MeshStandardMaterial({ color: 0xffc638, emissive: 0xffa312, emissiveIntensity: 1.3, metalness: 0.4, roughness: 0.3 });
  const ringGeo = new THREE.TorusGeometry(RING_RADIUS - 0.4, 0.26, 10, 32);
  const rings = ringLanes.map((lane) => {
    const m = new THREE.Mesh(ringGeo, ringMat);
    place(m, ringS, lane, 5.4);
    group.add(m);
    return m;
  });

  // Fitas de vento no viaduto
  const streakCount = 44;
  const streaks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 0.05, 0.05),
    new THREE.MeshBasicMaterial({ color: 0xfff2d8, transparent: true, opacity: 0.5, depthWrite: false }),
    streakCount
  );
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const size = new THREE.Vector3();
  streaks.frustumCulled = false;
  group.add(streaks);

  /* Areia no ar: grãos em volta da câmera e a nuvem vista de longe */
  const grainCount = 1500;
  const grainGeo = new THREE.BufferGeometry();
  const grains = new Float32Array(grainCount * 3);
  const rand = seededRandom(99);
  for (let i = 0; i < grains.length; i++) grains[i] = rand();
  grainGeo.setAttribute('position', new THREE.BufferAttribute(grains, 3));
  const grainUniforms = { uTime: { value: 0 }, uPower: { value: 0 }, uWind: { value: new THREE.Vector3(1, 0, 0) }, uMap: { value: puffTex } };
  const grainPoints = new THREE.Points(
    grainGeo,
    new THREE.ShaderMaterial({
      uniforms: grainUniforms,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPower;
        uniform vec3 uWind;
        varying float vFade;
        void main() {
          vec3 box = vec3(46.0, 15.0, 46.0);
          vec3 p = position * box + uWind * uTime * (24.0 + position.y * 16.0);
          p.y += sin(uTime * 3.0 + position.x * 40.0) * 0.9;
          p = mod(p - cameraPosition + box * 0.5, box) - box * 0.5 + cameraPosition;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          // Muitos grãos finos e umas poucas lufadas largas e quase transparentes
          float puff = step(0.9, position.z);
          gl_PointSize = clamp((34.0 + position.z * 50.0 + puff * 900.0) / max(d, 1.0), 1.5, mix(9.0, 170.0, puff));
          vFade = uPower * smoothstep(1.2, 5.0, d) * mix(0.4 + position.x * 0.45, 0.16, puff);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vFade;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vFade;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.86, 0.6, 0.32, a);
        }
      `,
    })
  );
  grainPoints.frustumCulled = false;
  group.add(grainPoints);

  const cloudCount = 90;
  const cloudGeo = new THREE.BufferGeometry();
  const cloudPos = new THREE.BufferAttribute(new Float32Array(cloudCount * 3), 3);
  cloudGeo.setAttribute('position', cloudPos);
  const cloudMat = new THREE.PointsMaterial({
    map: puffTex,
    color: 0xd9a663,
    size: 46,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    fog: false,
  });
  const cloud = new THREE.Points(cloudGeo, cloudMat);
  cloud.frustumCulled = false;
  group.add(cloud);
  let cloudFor: Storm | null = null;
  const settleCloud = (st: Storm): void => {
    cloudFor = st;
    const r = seededRandom(Math.round(st.s * 10) + 3);
    for (let i = 0; i < cloudCount; i++) {
      frameAt(path, st.s + (r() - 0.5) * 2 * STORM_HALF_LENGTH * 0.9, frame);
      const lat = (r() - 0.5) * 62;
      cloudPos.setXYZ(i, frame.point.x + frame.right.x * lat, frame.point.y + 5 + r() * 24, frame.point.z + frame.right.z * lat);
    }
    cloudPos.needsUpdate = true;
  };

  /* ───────────── Regras ───────────── */

  const effect: TrackEventEffect = { push: 0, drag: 0, hit: null };
  const events: TrackEvents = {
    haze: 0,
    notice: null,

    reset(nextSeed) {
      seed = Math.max(1, Math.floor(nextSeed) % 2147483647);
      storms.length = 0;
      cooldown.clear();
      cloudFor = null;
    },

    configure(h: TrackHazardSettings) {
      settings.storm = h.storm;
      settings.traps = h.traps;
    },

    affect(id, s, lateral, airborne, t) {
      effect.push = 0;
      effect.drag = 0;
      effect.hit = null;

      const st = currentStorm(t);
      if (st) {
        const k = stormStrength(st, t) * stormCover(st, s);
        if (k > 0) {
          effect.push += st.side * k * (3.4 + 3.4 * Math.sin(t * 1.7 + st.s));
          effect.drag = 0.2 * k;
        }
      }
      if (settings.traps && s > gust.from && s < gust.to && !airborne) {
        const g = gustState(t);
        effect.push += g.side * g.power * 7.5;
      }

      const ready = (cooldown.get(id) ?? -1) <= t;
      if (!ready) return effect;
      const near = (target: number, range: number) => Math.abs(wrapDist(s, target, totalLength)) < range;

      if (airborne) {
        if (near(ringS, 2.4) && ringLanes.some((lane) => Math.abs(lateral - lane) < RING_RADIUS - 0.7)) effect.hit = 'anel';
      } else if (settings.traps) {
        if (near(parts.pawS, PAW_REACH)) {
          const paw = pawState(t);
          if (paw.wave >= 0 && lateral * paw.side > 0.6) {
            const spread = Math.max(1, lateral * paw.side - 0.6);
            if (spread * spread > PAW_ALCOVE * PAW_ALCOVE) effect.hit = 'pata';
          }
        }
        for (const b of boulders) {
          if (!near(b.s, BOULDER_RADIUS + 1)) continue;
          const bs = boulderState(b, t);
          if (bs.rolling && Math.abs(bs.lateral - lateral) < BOULDER_RADIUS + 0.9) effect.hit = 'pedra';
        }
        for (const f of flames) {
          if (near(f.s, 1.9) && lateral * f.side > 0.8 && flameOn(f, t)) effect.hit = 'fogo';
        }
      }
      if (effect.hit) cooldown.set(id, t + 2.2);
      return effect;
    },

    avoid(s, lane, safeHalf, speed, t) {
      if (!settings.traps) return lane;
      const v = Math.max(12, speed);
      const ahead = (target: number) => {
        const d = wrapDist(s, target, totalLength);
        return d > -1 && d < 40 ? d : -1;
      };
      const pawD = ahead(parts.pawS);
      if (pawD >= 0) {
        const paw = pawState(t + pawD / v);
        if (paw.aim && !botPawBite(paw.k, pawD) && lane * paw.side > -1.5) {
          // A pata bate só longe da borda: o bot foge para dentro, onde sobra menos espaço
          return -paw.side * Math.min(3.4, safeHalf);
        }
      }
      for (const f of flames) {
        const d = ahead(f.s);
        if (d >= 0 && flameOn(f, t + d / v) && lane * f.side > -1.2) return -f.side * Math.min(4.4, safeHalf);
      }
      for (const b of boulders) {
        const d = ahead(b.s);
        if (d < 0) continue;
        const bs = boulderState(b, t + d / v);
        // Passa por trás da pedra, por onde ela já rolou
        if (bs.rolling && Math.abs(bs.lateral - lane) < 5.4) {
          return THREE.MathUtils.clamp(bs.lateral - b.dir * 6.6, -safeHalf, safeHalf);
        }
      }
      return lane;
    },

    update(t, dt, playerS) {
      const st = currentStorm(t);
      let power = 0;
      events.notice = null;
      if (st) {
        if (cloudFor !== st) settleCloud(st);
        const k = stormStrength(st, t);
        power = k * stormCover(st, playerS);
        const forming = smooth(t, st.start - STORM_WARNING, st.start + 1.6) * (1 - smooth(t, st.start + st.duration - 2, st.start + st.duration));
        cloudMat.opacity = 0.34 * forming * (1 - power);
        const d = wrapDist(playerS, st.s, totalLength);
        if (d > -STORM_HALF_LENGTH && d < 330) events.notice = t < st.start ? 'TEMPESTADE SE FORMANDO!' : 'TEMPESTADE DE AREIA!';
        frameAt(path, st.s, frame);
        grainUniforms.uWind.value.copy(frame.right).multiplyScalar(st.side);
      }
      cloud.visible = Boolean(st) && cloudMat.opacity > 0.01;
      events.haze = THREE.MathUtils.damp(events.haze, power, 3.2, dt);
      grainUniforms.uTime.value = t;
      grainUniforms.uPower.value = events.haze;
      grainPoints.visible = events.haze > 0.02;

      const near = (s: number, range: number) => Math.abs(wrapDist(playerS, s, totalLength)) < range;
      const on = settings.traps;

      // Patas da esfinge
      const paw = pawState(t);
      const sweep = 0.6 + Math.min(PAW_ALCOVE, 5.6);
      parts.paws.forEach((mesh, i) => {
        const mine = on && (i === 0 ? -1 : 1) === paw.side;
        mesh.rotation.x = mine ? -paw.lift * 0.5 : 0;
        pawShadows[i].visible = mine && paw.lift > 0.02;
        (pawShadows[i].material as THREE.MeshBasicMaterial).opacity = paw.lift * 0.8;
      });
      wave.visible = on && paw.wave >= 0;
      if (wave.visible) {
        place(wave, parts.pawS, paw.side * (12.4 - paw.wave * 11), 0);
        wave.rotation.y += paw.side > 0 ? Math.PI / 2 : -Math.PI / 2;
        const r = 3 + paw.wave * 4.5;
        wave.scale.set(r, r * 1.5 * (1 - paw.wave * 0.6), r);
        waveMat.opacity = 0.9 * (1 - paw.wave * 0.75);
      }
      // A areia levantada mostra onde a patada bate: o vão da mureta fica a salvo
      pawShadows.forEach((sh, i) => {
        const mine = on && (i === 0 ? -1 : 1) === paw.side;
        if (!mine) return;
        sh.visible = true;
        place(sh, parts.pawS, paw.side * (0.6 + Math.min(5.6, 4.8)), 0.1);
        (sh.material as THREE.MeshBasicMaterial).opacity = Math.max(paw.lift * 0.8, paw.wave >= 0 ? 0.45 : 0);
      });
      void sweep;

      boulders.forEach((b, i) => {
        const bs = boulderState(b, t);
        const mesh = boulderMeshes[i];
        const seen = on && near(b.s, 260);
        lanes[i].visible = seen && (bs.warn || bs.rolling);
        (lanes[i].material as THREE.MeshBasicMaterial).opacity = bs.warn ? 0.18 + 0.2 * (0.5 + 0.5 * Math.sin(t * 13)) : 0.14;
        mesh.visible = seen && (bs.warn || bs.rolling);
        if (!mesh.visible) return;
        // Antes de rolar, a pedra treme em cima da mureta
        const lat = bs.rolling ? bs.lateral : -b.dir * BOULDER_SPAN;
        const shake = bs.warn ? Math.sin(t * 38) * 0.09 : 0;
        const drop = smooth(BOULDER_SPAN - Math.abs(lat), 0, 3);
        place(mesh, b.s, lat + shake, BOULDER_RADIUS * 0.92 + (1 - drop) * 2.4);
        mesh.rotation.z = -lat / BOULDER_RADIUS;
      });

      flames.forEach((f, i) => {
        const active = on && flameOn(f, t);
        const m = flameMeshes[i];
        m.parent!.visible = on && near(f.s, 220);
        const target = active ? 1 : 0.12;
        const flicker = 0.92 + 0.14 * Math.sin(t * 31 + i * 2);
        m.scale.set(THREE.MathUtils.damp(m.scale.x, target, 16, dt), flicker * (active ? 1 : 0.4), flicker * (active ? 1 : 0.4));
      });

      rings.forEach((r, i) => {
        const ringOn = on && near(ringS, 150);
        r.visible = ringOn;
        if (!ringOn) return;
        const bob = Math.sin(t * 2.2 + i) * 0.22;
        r.position.y = 5.4 + bob;
        r.rotation.z = t * 0.9;
      });

      // Fitas de vento
      const streakOn = on && st !== null;
      streaks.visible = streakOn;
      if (streakOn) {
        const start = gust.from;
        const span = gust.to - gust.from;
        const r = seededRandom(4321);
        for (let i = 0; i < streakCount; i++) {
          const a = start + ((i * 37) / streakCount) * span + r() * 6;
          frameAt(path, a, frame);
          const lat = (r() - 0.5) * 26;
          const y = 0.6 + r() * 2.2;
          m.compose(
            size.set(6 + r() * 7, 1, 1),
            q.setFromEuler(new THREE.Euler(0, Math.atan2(frame.tangent.x, frame.tangent.z), 0)),
            _p.set(frame.point.x + frame.right.x * lat, frame.point.y + y, frame.point.z + frame.right.z * lat)
          );
          streaks.setMatrixAt(i, m);
        }
        streaks.instanceMatrix.needsUpdate = true;
      }
    },
  };

  return events;
}
