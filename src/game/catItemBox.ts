import * as THREE from 'three';
import type { ItemBoxEntity, TrackItemBoxSystem } from './catItems';
import type { TrackSample } from './types';

/*
 * Caixa surpresa de gato: um cubo fofo com carinha na frente e um "?" com ponto de patinha
 * atrás, dentro de uma bolha. Ela vira de um lado para o outro com um pulinho, então o piloto
 * vê sempre a carinha ou o "?" de frente, com as duas orelhas na silhueta.
 *
 * Desempenho: cada fileira de 3 caixas usa 3 draw calls (corpo, bolha e marca no chão),
 * com geometrias e materiais únicos para a pista toda. Nada é alocado por quadro.
 */

const HALF_X = 0.98;
const HALF_Y = 0.9;
const HALF_Z = 0.9;
const PUFF = 4.6; // expoente da superelipse: quanto maior, mais quadrado
const BUBBLE_RADIUS = 1.66;
const FLOAT_Y = 1.74;

const FLIP_PERIOD = 2.3;
const FLIP_TIME = 0.62;
const POP_TIME = 0.24;
const SPAWN_TIME = 0.55;
const RETURN_HINT = 1.5; // a marca no chão volta antes da caixa

const YELLOW = 0xfacc15;
const NAVY = 0x0f172a;
const PINK = 0xfb7185;
const CREAM = 0xfff4d6;
const AMBER = 0xd97706;

/** Profundidade da face da frente do cubo no ponto (x, y): cola os detalhes na superfície. */
function faceDepth(x: number, y: number): number {
  const k = 1 - Math.pow(Math.abs(x) / HALF_X, PUFF) - Math.pow(Math.abs(y) / HALF_Y, PUFF);
  return HALF_Z * Math.pow(Math.max(0.02, k), 1 / PUFF);
}

/** Acomoda uma peça modelada em z=0 sobre a curvatura da face da frente. */
function onFace(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + faceDepth(p.getX(i), p.getY(i)));
  geo.computeVertexNormals();
  return geo;
}

/** Botão oval abaulado, base de olhos, bochechas, focinho e almofadinhas. */
function button(x: number, y: number, rx: number, ry: number, rz: number, tilt = 0): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 16, 10);
  g.scale(rx, ry, rz);
  if (tilt) g.rotateZ(tilt);
  g.translate(x, y, 0);
  return g;
}

function stroke(points: Array<[number, number]>, radius: number, segments: number): THREE.BufferGeometry[] {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const first = points[0];
  const last = points[points.length - 1];
  return [
    new THREE.TubeGeometry(curve, segments, radius, 7, false),
    button(first[0], first[1], radius, radius, radius),
    button(last[0], last[1], radius, radius, radius),
  ].map((g) => g.scale(1, 1, 0.6));
}

type Paint = number | ((x: number, y: number, z: number, out: THREE.Color) => void);

/** Pinta a peça por vértice; fx.x = brilho próprio, fx.y = quanto balança com o rabo. */
function paint(geo: THREE.BufferGeometry, color: Paint, glow: number, wagRootY?: number): THREE.BufferGeometry {
  geo.deleteAttribute('uv');
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const fx = new Float32Array(p.count * 2);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    if (typeof color === 'number') c.setHex(color);
    else color(p.getX(i), p.getY(i), p.getZ(i), c);
    c.toArray(colors, i * 3);
    fx[i * 2] = glow;
    fx[i * 2 + 1] = wagRootY === undefined ? 0 : Math.max(0, p.getY(i) - wagRootY);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aFx', new THREE.BufferAttribute(fx, 2));
  return geo;
}

/** Junta as peças (todas indexadas e com os mesmos atributos) em uma única malha. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['color', 3], ['aFx', 2]] as const) {
    const total = parts.reduce((sum, g) => sum + g.attributes[name].array.length, 0);
    const data = new Float32Array(total);
    let at = 0;
    for (const g of parts) {
      data.set(g.attributes[name].array, at);
      at += g.attributes[name].array.length;
    }
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const g of parts) {
    const source = g.index!;
    for (let i = 0; i < source.count; i++) index.push(source.getX(i) + base);
    base += g.attributes.position.count;
  }
  merged.setIndex(index);
  return merged;
}

function buildCatBoxGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: Paint, glow = 0, wagRootY?: number) =>
    parts.push(paint(g, color, glow, wagRootY));

  // Corpo: cubo inflado, amarelo em cima e âmbar embaixo
  const body = new THREE.BoxGeometry(2, 2, 2, 12, 12, 12);
  const bp = body.attributes.position;
  const bn = body.attributes.normal;
  const n = new THREE.Vector3();
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    const k = Math.pow(
      Math.pow(Math.abs(x), PUFF) + Math.pow(Math.abs(y), PUFF) + Math.pow(Math.abs(z), PUFF),
      -1 / PUFF
    );
    n.set(
      (Math.sign(x) * Math.pow(Math.abs(x * k), PUFF - 1)) / HALF_X,
      (Math.sign(y) * Math.pow(Math.abs(y * k), PUFF - 1)) / HALF_Y,
      (Math.sign(z) * Math.pow(Math.abs(z * k), PUFF - 1)) / HALF_Z
    ).normalize();
    bp.setXYZ(i, x * k * HALF_X, y * k * HALF_Y, z * k * HALF_Z);
    bn.setXYZ(i, n.x, n.y, n.z);
  }
  const top = new THREE.Color(YELLOW);
  const bottom = new THREE.Color(0xf08c00);
  const bodyPaint: Paint = (_x, y, _z, out) => {
    out.copy(bottom).lerp(top, THREE.MathUtils.smoothstep(y, -HALF_Y, HALF_Y * 0.25));
  };
  add(body, bodyPaint, 0.2);

  // Orelhas grandes, com o rosa visível na frente e atrás
  const earProfile = (r: number, h: number) =>
    new THREE.LatheGeometry(
      new THREE.SplineCurve([
        new THREE.Vector2(r, 0),
        new THREE.Vector2(r * 0.8, h * 0.4),
        new THREE.Vector2(r * 0.42, h * 0.78),
        new THREE.Vector2(r * 0.16, h * 0.96),
        new THREE.Vector2(0.001, h),
      ]).getPoints(10),
      16
    );
  for (const side of [-1, 1]) {
    const outer = earProfile(0.46, 0.92);
    outer.scale(1, 1, 0.5);
    outer.rotateZ(-side * 0.24);
    outer.translate(side * 0.56, 0.66, 0);
    add(outer, YELLOW, 0.2);
    for (const face of [-1, 1]) {
      const inner = earProfile(0.29, 0.6);
      inner.scale(1, 1, 0.3);
      inner.rotateX(-face * 0.2);
      inner.translate(0, 0.16, face * 0.18);
      inner.rotateZ(-side * 0.24);
      inner.translate(side * 0.56, 0.66, 0);
      add(inner, PINK, 0.35);
    }
  }

  // Carinha (frente)
  for (const side of [-1, 1]) {
    add(onFace(button(side * 0.42, 0.12, 0.2, 0.27, 0.07)), NAVY);
    add(onFace(button(side * 0.42 - 0.06, 0.23, 0.075, 0.09, 0.1)), 0xffffff, 0.6);
    add(onFace(button(side * 0.42 + 0.07, 0.02, 0.035, 0.045, 0.095)), 0xffffff, 0.5);
    add(onFace(button(side * 0.68, -0.26, 0.15, 0.1, 0.035)), PINK, 0.35);
    add(onFace(button(side * 0.15, -0.34, 0.24, 0.19, 0.09)), CREAM, 0.12);
    for (const g of stroke([[0, -0.3], [side * 0.05, -0.4], [side * 0.15, -0.43], [side * 0.24, -0.36]], 0.032, 10)) {
      g.translate(0, 0, 0.1);
      add(onFace(g), NAVY);
    }
    // Listras de tigrado na testa
    add(onFace(button(side * 0.2, 0.6, 0.055, 0.15, 0.035, side * 0.12)), AMBER);
  }
  add(onFace(button(0, 0.57, 0.06, 0.2, 0.035)), AMBER);
  add(onFace(button(0, -0.2, 0.11, 0.075, 0.15)), 0xf43f5e, 0.3);

  // "?" com patinha no lugar do ponto (trás)
  const back: THREE.BufferGeometry[] = stroke(
    [[-0.36, 0.36], [-0.27, 0.6], [0, 0.7], [0.29, 0.57], [0.33, 0.31], [0.14, 0.1], [0.01, -0.1]],
    0.125,
    26
  );
  for (const g of back) add(onFace(g).rotateY(Math.PI), NAVY);
  add(onFace(button(0, -0.6, 0.18, 0.13, 0.08)).rotateY(Math.PI), NAVY);
  for (const [x, y, r] of [[-0.2, -0.44, 0.066], [-0.07, -0.36, 0.072], [0.07, -0.36, 0.072], [0.2, -0.44, 0.066]]) {
    add(onFace(button(x, y, r, r * 1.2, 0.07)).rotateY(Math.PI), NAVY);
  }

  // Patinhas creme nos quatro cantos de baixo
  for (const x of [-0.56, 0.56]) {
    for (const z of [-0.62, 0.62]) {
      const foot = new THREE.SphereGeometry(1, 14, 10);
      foot.scale(0.29, 0.2, 0.34);
      foot.translate(x, -0.84, z);
      add(foot, CREAM, 0.12);
    }
  }

  // Rabo tigrado que sai do lado e completa a silhueta
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.82, -0.52, -0.2),
    new THREE.Vector3(1.16, -0.5, -0.24),
    new THREE.Vector3(1.36, -0.18, -0.22),
    new THREE.Vector3(1.26, 0.2, -0.18),
    new THREE.Vector3(1.32, 0.5, -0.16),
  ]);
  const tail = new THREE.TubeGeometry(tailCurve, 26, 0.13, 9, false);
  const tip = new THREE.SphereGeometry(0.13, 10, 8);
  tip.translate(1.32, 0.5, -0.16);
  const amber = new THREE.Color(AMBER);
  const cream = new THREE.Color(CREAM);
  add(tail, (_x, y, _z, out) => {
    if (y > 0.3) out.copy(cream);
    else if ((y > 0.04 && y < 0.17) || (y > -0.26 && y < -0.12)) out.copy(amber);
    else out.copy(top);
  }, 0.2, -0.5);
  add(tip, CREAM, 0.2, -0.5);

  const merged = mergeParts(parts);
  parts.forEach((g) => g.dispose());
  merged.scale(0.92, 0.92, 0.92);
  return merged;
}

/** Marca no chão: sombra de contato com um anel dourado de "passe por aqui". */
function buildGroundTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const mid = size / 2;
  const shade = ctx.createRadialGradient(mid, mid, 6, mid, mid, 92);
  shade.addColorStop(0, 'rgba(8,12,28,0.62)');
  shade.addColorStop(0.55, 'rgba(8,12,28,0.36)');
  shade.addColorStop(1, 'rgba(8,12,28,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(250,204,21,0.26)';
  ctx.lineWidth = 20;
  ctx.beginPath();
  ctx.arc(mid, mid, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(253,224,71,0.95)';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(mid, mid, 108, 0, Math.PI * 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createBodyMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aFx;\nuniform float uTime;\nvarying float vGlow;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGlow = aFx.x;
        transformed.x += sin(uTime * 5.0 - aFx.y * 2.2) * aFx.y * 0.13;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float boxRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        totalEmissiveRadiance += vColor.rgb * vGlow + vec3(1.0, 0.72, 0.25) * boxRim * 0.3;`
      );
  };
  mat.customProgramCacheKey = () => 'cat-item-box-body';
  return mat;
}

/** Bolha com borda irisada; some conforme a escala da instância passa de 1 (estouro). */
function createBubbleMaterial(time: { value: number }): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    transparent: true,
    depthWrite: false,
    fog: true,
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vN;
      varying vec3 vV;
      varying float vFade;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        float s = length(m[0].xyz);
        vFade = clamp(1.0 - (s - 1.0) / 0.75, 0.0, 1.0);
        vec4 mvPosition = viewMatrix * m * vec4(position, 1.0);
        vN = mat3(viewMatrix) * mat3(m) * normal;
        vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vV;
      varying float vFade;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float rim = pow(1.0 - saturate(dot(n, v)), 2.6);
        float hue = n.y * 2.2 + n.x * 1.4 + uTime * 0.8;
        vec3 tint = mix(vec3(1.0, 0.42, 0.62), vec3(1.0, 0.85, 0.3), 0.5 + 0.5 * sin(hue));
        tint = mix(tint, vec3(0.45, 0.85, 1.0), 0.5 + 0.5 * sin(hue * 0.7 + 2.0));
        float shine = smoothstep(0.93, 0.975, dot(n, normalize(vec3(-0.55, 0.62, 0.56))));
        float alpha = (rim * 0.85 + shine * 0.6) * vFade;
        gl_FragColor = vec4(mix(tint, vec3(1.0), shine), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  mat.uniforms.uTime = time;
  return mat;
}

/** 0→1 com leve recuo no início e passada do ponto no fim. */
function easeInOutBack(t: number): number {
  const c = 2.2;
  return t < 0.5
    ? (4 * t * t * ((c + 1) * 2 * t - c)) / 2
    : ((2 * t - 2) * (2 * t - 2) * ((c + 1) * (2 * t - 2) + c) + 2) / 2;
}

function easeOutBack(t: number): number {
  const u = t - 1;
  return 1 + 2.9 * u * u * u + 1.9 * u * u;
}

export function createTrackItemBoxes(
  totalLength: number,
  getSampleAtS: (s: number) => TrackSample,
  // Mantido pela assinatura: a sombra agora vem junto com o anel, em um único desenho
  _contactShadowTex: THREE.Texture,
  rowFractions: readonly number[]
): TrackItemBoxSystem {
  const root = new THREE.Group();
  root.name = 'CatItemBoxSystem';

  const time = { value: 0 };
  const bodyGeo = buildCatBoxGeometry();
  const bubbleGeo = new THREE.SphereGeometry(BUBBLE_RADIUS, 32, 20);
  const groundGeo = new THREE.PlaneGeometry(3.7, 3.7).rotateX(-Math.PI / 2);
  const groundTex = buildGroundTexture();
  const bodyMat = createBodyMaterial(time);
  const bubbleMat = createBubbleMaterial(time);
  const groundMat = new THREE.MeshBasicMaterial({
    map: groundTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  const boxes: ItemBoxEntity[] = [];
  const rows: THREE.InstancedMesh[][] = [];
  // Por caixa: fileira, posição na fileira, rumo, tempo desde a coleta e desde a volta
  const rowOf: number[] = [];
  const slotOf: number[] = [];
  const yawOf: number[] = [];
  const popAge: number[] = [];
  const spawnAge: number[] = [];
  const wasActive: boolean[] = [];

  const rowLaterals = [-4.2, 0, 4.2];
  const basis = new THREE.Matrix4();
  const backward = new THREE.Vector3();

  for (const fraction of rowFractions) {
    const s = totalLength * fraction;
    const sample = getSampleAtS(s);
    if (sample.isJumpGap) continue;
    const maxLat = Math.max(3.6, sample.roadHalfWidth - 2.6);
    const count = rowLaterals.length;
    const meshes = [
      new THREE.InstancedMesh(bodyGeo, bodyMat, count),
      new THREE.InstancedMesh(bubbleGeo, bubbleMat, count),
      new THREE.InstancedMesh(groundGeo, groundMat, count),
    ];
    // Esfera fixa por fileira: fora da câmera, a fileira inteira não é desenhada
    const bounds = new THREE.Sphere(sample.point.clone(), 8.5);
    bounds.center.y += 1.5;
    for (const m of meshes) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.boundingSphere = bounds.clone();
      m.matrixAutoUpdate = false;
      root.add(m);
    }
    meshes[1].renderOrder = 3;

    backward.copy(sample.tangent).negate();
    basis.makeBasis(sample.right, sample.up, backward);

    for (let slot = 0; slot < count; slot++) {
      const idx = boxes.length;
      const lateral = THREE.MathUtils.clamp(rowLaterals[slot], -maxLat, maxLat);
      const pos = new THREE.Vector3().copy(sample.point).addScaledVector(sample.right, lateral);
      const baseY = pos.y + 1.56;

      const group = new THREE.Group();
      group.position.copy(pos);
      root.add(group);

      // Estes três guardam só a pose de cada caixa; quem desenha são as malhas instanciadas
      const outerShell = new THREE.Mesh(bodyGeo, bodyMat);
      const innerCore = new THREE.Group();
      const ring = new THREE.Mesh(groundGeo, groundMat);
      ring.position.copy(pos).addScaledVector(sample.up, 0.05);
      ring.quaternion.setFromRotationMatrix(basis);

      pos.y = baseY;
      boxes.push({
        id: `item_box_${idx}`,
        s,
        lateral,
        position: pos,
        baseY,
        respawnTimer: 0,
        group,
        outerShell,
        innerCore,
        ring,
        phaseOffset: idx * 0.85,
      });
      rowOf.push(rows.length);
      slotOf.push(slot);
      yawOf.push(Math.atan2(backward.x, backward.z));
      popAge.push(POP_TIME);
      spawnAge.push(SPAWN_TIME);
      wasActive.push(true);
    }
    rows.push(meshes);
  }

  const update = (dt: number, elapsed: number) => {
    time.value = elapsed;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const slot = slotOf[i];
      if (b.respawnTimer > 0) {
        if (wasActive[i]) {
          wasActive[i] = false;
          popAge[i] = 0;
        }
        b.respawnTimer = Math.max(0, b.respawnTimer - dt);
        popAge[i] += dt;
      }
      const active = b.respawnTimer <= 0;
      if (active && !wasActive[i]) {
        wasActive[i] = true;
        spawnAge[i] = 0;
      } else if (active) {
        spawnAge[i] += dt;
      }
      b.group.visible = active;

      let bodyScale = 1;
      let bubbleScale = 1;
      let groundScale = 1;
      let extraSpin = 0;
      if (active) {
        if (spawnAge[i] < SPAWN_TIME) {
          const t = spawnAge[i] / SPAWN_TIME;
          bodyScale = Math.max(0.001, easeOutBack(t));
          bubbleScale = Math.max(0.001, Math.min(1, t * 1.8));
          extraSpin = (1 - t) * (1 - t) * Math.PI * 2;
        }
      } else {
        const t = Math.min(1, popAge[i] / POP_TIME);
        // Incha um instante e some; a bolha estoura para fora
        bodyScale = t < 0.35 ? 1 + t * 0.6 : Math.max(0, 1.21 * (1 - (t - 0.35) / 0.65));
        bubbleScale = t < 1 ? 1 + t * 0.75 : 0;
        extraSpin = t * 3;
        groundScale = Math.max(1 - t, 1 - b.respawnTimer / RETURN_HINT, 0);
      }

      // Vira meia-volta de tempos em tempos; a do meio começa pelo "?"
      const clock = elapsed / FLIP_PERIOD + (slot % 2) + slot * 0.07 + rowOf[i] * 0.3;
      const half = Math.floor(clock);
      const turn = Math.max(0, (clock - half - 1) * (FLIP_PERIOD / FLIP_TIME) + 1);
      const hop = Math.sin(turn * Math.PI);
      const bob = Math.sin(elapsed * 2.6 + b.phaseOffset) * 0.09;
      const y = b.baseY - 1.56 + FLOAT_Y + bob;

      const body = b.outerShell;
      body.position.set(b.position.x, y + hop * 0.2, b.position.z);
      body.rotation.set(
        0,
        yawOf[i] + ((half % 2) + easeInOutBack(turn)) * Math.PI + extraSpin,
        Math.sin(elapsed * 1.9 + b.phaseOffset) * 0.07
      );
      const stretch = hop * 0.07;
      body.scale.set(bodyScale * (1 - stretch), bodyScale * (1 + stretch), bodyScale * (1 - stretch));
      body.updateMatrix();

      const bubble = b.innerCore;
      bubble.position.set(b.position.x, y, b.position.z);
      bubble.scale.setScalar(bubbleScale);
      bubble.updateMatrix();

      b.ring.scale.setScalar(groundScale);
      b.ring.updateMatrix();

      const row = rows[rowOf[i]];
      row[0].setMatrixAt(slot, body.matrix);
      row[1].setMatrixAt(slot, bubble.matrix);
      row[2].setMatrixAt(slot, b.ring.matrix);
    }
    for (let r = 0; r < rows.length; r++) {
      const row = rows[r];
      for (let m = 0; m < row.length; m++) row[m].instanceMatrix.needsUpdate = true;
    }
  };

  const resetAll = () => {
    for (let i = 0; i < boxes.length; i++) {
      boxes[i].respawnTimer = 0;
      boxes[i].group.visible = true;
      wasActive[i] = true;
      popAge[i] = POP_TIME;
      spawnAge[i] = SPAWN_TIME;
    }
  };

  const dispose = () => {
    for (const row of rows) for (const m of row) m.dispose();
    bodyGeo.dispose();
    bubbleGeo.dispose();
    groundGeo.dispose();
    groundTex.dispose();
    bodyMat.dispose();
    bubbleMat.dispose();
    groundMat.dispose();
  };

  update(0, 0);
  return { group: root, boxes, update, resetAll, dispose };
}
