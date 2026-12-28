import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphalt: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  curb: THREE.CanvasTexture;
  curbBump: THREE.CanvasTexture;
  concreteBarrier: THREE.CanvasTexture;
  woodDeck: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  woodBeam: THREE.CanvasTexture;
  sisal: THREE.CanvasTexture;
  sisalBump: THREE.CanvasTexture;
  catFur: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  grassBump: THREE.CanvasTexture;
  grassRoughness: THREE.CanvasTexture;
  water: THREE.CanvasTexture;
  checker: THREE.CanvasTexture;
  archSign: THREE.CanvasTexture;
  boostPad: THREE.CanvasTexture;
  mud: THREE.CanvasTexture;
  oil: THREE.CanvasTexture;
  shallowWater: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  f1Fence: THREE.CanvasTexture;
  grandstandConcrete: THREE.CanvasTexture;
  grandstandConcreteBump: THREE.CanvasTexture;
  grandstandConcreteRoughness: THREE.CanvasTexture;
  grandstandRoof: THREE.CanvasTexture;
  grandstandRoofBump: THREE.CanvasTexture;
  grandstandRoofRoughness: THREE.CanvasTexture;
  grandstandSeats: THREE.CanvasTexture;
  grandstandSeatsBump: THREE.CanvasTexture;
  dispose: () => void;
}

/** Fast deterministic PRNG so texture synthesis is repeatable and zero-stutter. */
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finishTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(16, Math.max(1, maxAnisotropy));
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number, isSoftwareGl = false): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];
  const track = (t: THREE.CanvasTexture) => {
    created.push(t);
    return t;
  };
  const rand = makeRng(202607);

  // 1. Crisp PBR Racing Asphalt (1024px albedo on hardware GPU, 512px on software GL -> 4x faster boot & VRAM!)
  const aScale = isSoftwareGl ? 0.25 : 0.5;
  const aSize = isSoftwareGl ? 512 : 1024;
  const bSize = isSoftwareGl ? 256 : 512;
  const grainScale = isSoftwareGl ? 0.2 : 0.36;
  const [ac, actx] = makeCanvas(aSize, aSize);
  const [abc, abctx] = makeCanvas(bSize, bSize);
  const [arcR, arctxR] = makeCanvas(bSize, bSize);
  actx.scale(aScale, aScale);
  abctx.scale(aScale, aScale);
  arctxR.scale(aScale, aScale);

  actx.fillStyle = '#2F343D';
  actx.fillRect(0, 0, 2048, 2048);
  abctx.fillStyle = '#808080';
  abctx.fillRect(0, 0, 1024, 1024);
  arctxR.fillStyle = '#DFDFDF';
  arctxR.fillRect(0, 0, 1024, 1024);

  // Broad tonal weathering & moisture-variation patches across the tarmac
  for (let i = 0; i < 64; i++) {
    const px = rand() * 2048;
    const py = rand() * 2048;
    const rad = 110 + rand() * 250;
    const wg = actx.createRadialGradient(px, py, 12, px, py, rad);
    const shade = i % 2 === 0 ? 'rgba(18,21,26,0.24)' : 'rgba(88,94,106,0.13)';
    wg.addColorStop(0, shade);
    wg.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = wg;
    actx.beginPath();
    actx.arc(px, py, rad, 0, Math.PI * 2);
    actx.fill();

    // Subtle matching roughness patch so tarmac breaks light organically
    const rg = arctxR.createRadialGradient(px * 0.5, py * 0.5, 6, px * 0.5, py * 0.5, rad * 0.5);
    const rShade = i % 3 === 0 ? 'rgba(110,110,110,0.26)' : 'rgba(220,220,220,0.18)';
    rg.addColorStop(0, rShade);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    arctxR.fillStyle = rg;
    arctxR.beginPath();
    arctxR.arc(px * 0.5, py * 0.5, rad * 0.5, 0, Math.PI * 2);
    arctxR.fill();
  }

  // Multi-scale crushed basalt/granite mineral aggregate (sharp close-up grain!)
  const aggCount = Math.round(36000 * grainScale);
  for (let i = 0; i < aggCount; i++) {
    const x = rand() * 2048;
    const y = rand() * 2048;
    const rPick = rand();
    const v = rPick > 0.9 ? 112 + Math.floor(rand() * 44) : rPick < 0.28 ? 22 + Math.floor(rand() * 20) : 44 + Math.floor(rand() * 48);
    const sz = rPick > 0.92 ? 2.8 + rand() * 2.4 : 1.3 + rand() * 1.9;
    actx.fillStyle = `rgba(${v},${v + 2},${v + 6},${rPick > 0.9 ? 0.2 : 0.32})`;
    actx.fillRect(x, y, sz, sz);
  }
  // Crisp quartz micro-flecks catching grazing sunlight
  const fleckCount = Math.round(9000 * grainScale);
  for (let i = 0; i < fleckCount; i++) {
    const x = rand() * 2048;
    const y = rand() * 2048;
    const v = 138 + Math.floor(rand() * 68);
    actx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.1)`;
    actx.fillRect(x, y, 1.4, 1.4);
  }
  // High-frequency mineral bump grain
  const bumpCount = Math.round(24000 * grainScale);
  for (let i = 0; i < bumpCount; i++) {
    const x = rand() * 1024;
    const y = rand() * 1024;
    const b = 98 + Math.floor(rand() * 60);
    const sz = rand() > 0.85 ? 2.4 : 1.5;
    abctx.fillStyle = `rgb(${b},${b},${b})`;
    abctx.fillRect(x, y, sz, sz);
  }

  // Realistic rubberized racing grooves (darker + smoother roughness!)
  const grooveGrad = actx.createLinearGradient(0, 0, 2048, 0);
  grooveGrad.addColorStop(0, 'rgba(12,15,20,0.62)');
  grooveGrad.addColorStop(0.11, 'rgba(16,20,26,0.16)');
  grooveGrad.addColorStop(0.28, 'rgba(8,10,14,0.44)');
  grooveGrad.addColorStop(0.41, 'rgba(255,255,255,0.035)');
  grooveGrad.addColorStop(0.5, 'rgba(14,17,22,0.24)');
  grooveGrad.addColorStop(0.59, 'rgba(255,255,255,0.035)');
  grooveGrad.addColorStop(0.72, 'rgba(8,10,14,0.44)');
  grooveGrad.addColorStop(0.89, 'rgba(16,20,26,0.16)');
  grooveGrad.addColorStop(1, 'rgba(12,15,20,0.62)');
  actx.fillStyle = grooveGrad;
  actx.fillRect(0, 0, 2048, 2048);

  const roughGrad = arctxR.createLinearGradient(0, 0, 1024, 0);
  roughGrad.addColorStop(0, 'rgba(242,242,242,0.82)');
  roughGrad.addColorStop(0.28, 'rgba(88,88,88,0.80)');
  roughGrad.addColorStop(0.5, 'rgba(182,182,182,0.5)');
  roughGrad.addColorStop(0.72, 'rgba(88,88,88,0.80)');
  roughGrad.addColorStop(1, 'rgba(242,242,242,0.82)');
  arctxR.fillStyle = roughGrad;
  arctxR.fillRect(0, 0, 1024, 1024);

  // Fine longitudinal rubber tire streaks & braking marbles along shoulders
  for (let i = 0; i < 120; i++) {
    const laneCenter = i % 2 === 0 ? 540 : 1490;
    const sx = laneCenter + (rand() - 0.5) * 320;
    const sw = 3 + rand() * 8;
    const sy = rand() * 2048;
    const sh = 420 + rand() * 1100;
    actx.fillStyle = `rgba(10,12,16,${0.05 + rand() * 0.08})`;
    actx.fillRect(sx, sy, sw, sh);
    if (sy + sh > 2048) actx.fillRect(sx, 0, sw, sy + sh - 2048);
  }
  // Tiny loose tire marbles & shoulder dust
  actx.fillStyle = 'rgba(195,184,162,0.09)';
  actx.fillRect(0, 0, 56, 2048);
  actx.fillRect(1992, 0, 56, 2048);
  for (let i = 0; i < 420; i++) {
    const leftSide = rand() > 0.5;
    const mx = leftSide ? 6 + rand() * 120 : 1922 + rand() * 120;
    const my = rand() * 2048;
    actx.fillStyle = 'rgba(15,17,22,0.48)';
    actx.fillRect(mx, my, 3 + rand() * 3, 2 + rand() * 3);
  }

  // Subtle realistic tar-sealed micro-cracks & expansion joints
  actx.strokeStyle = 'rgba(12,14,18,0.52)';
  abctx.strokeStyle = '#323232';
  for (let c = 0; c < 14; c++) {
    let cx = 180 + rand() * 1680;
    let cy = rand() * 2048;
    const segs = 6 + Math.floor(rand() * 8);
    actx.lineWidth = 2.0 + rand() * 1.8;
    abctx.lineWidth = 1.6;
    actx.beginPath();
    abctx.beginPath();
    actx.moveTo(cx, cy);
    abctx.moveTo(cx * 0.5, cy * 0.5);
    for (let s = 0; s < segs; s++) {
      cx += (rand() - 0.5) * 90;
      cy += (rand() - 0.35) * 95;
      actx.lineTo(cx, cy);
      abctx.lineTo(cx * 0.5, cy * 0.5);
    }
    actx.stroke();
    abctx.stroke();
  }
  [512, 1024, 1536].forEach((sy) => {
    actx.fillStyle = 'rgba(10,12,16,0.45)';
    actx.fillRect(0, sy, 2048, 5);
    abctx.fillStyle = '#282828';
    abctx.fillRect(0, sy * 0.5, 1024, 3);
  });

  // Crisp bevelled white edge lines with realistic tire wear
  actx.fillStyle = '#0F172A';
  actx.fillRect(60, 0, 88, 2048);
  actx.fillRect(1900, 0, 88, 2048);
  actx.fillStyle = '#F1F5F9';
  actx.fillRect(72, 0, 64, 2048);
  actx.fillRect(1912, 0, 64, 2048);
  arctxR.fillStyle = '#7E7E7E';
  arctxR.fillRect(36, 0, 32, 1024);
  arctxR.fillRect(956, 0, 32, 1024);

  // Crisp weathered dashed amber-gold center racing line
  for (let y = 64; y < 2048; y += 512) {
    actx.fillStyle = 'rgba(15,23,42,0.52)';
    actx.fillRect(988, y + 10, 72, 304);
    actx.fillStyle = '#FDE68A';
    actx.fillRect(992, y, 64, 304);
    arctxR.fillStyle = '#8A8A8A';
    arctxR.fillRect(496, y * 0.5, 32, 152);
  }
  // Subtle paint chipping over edge & center lines
  for (let i = 0; i < 640; i++) {
    const pick = rand();
    const px = pick < 0.38 ? 72 + rand() * 64 : pick < 0.76 ? 1912 + rand() * 64 : 992 + rand() * 64;
    const py = rand() * 2048;
    actx.fillStyle = 'rgba(46,52,62,0.36)';
    actx.fillRect(px, py, 3 + rand() * 5, 4 + rand() * 8);
  }

  const asphalt = track(finishTexture(ac, maxAnisotropy, 1, 1, true));
  const asphaltBump = track(finishTexture(abc, maxAnisotropy, 1, 1, false));
  const asphaltRoughness = track(finishTexture(arcR, maxAnisotropy, 1, 1, false));

  // 2. High-Relief Red-and-White FIA Racing Curb (512px) + deep serrated rumble bump map
  const [cc, cctx] = makeCanvas(512, 512);
  const [cbc, cbctx] = makeCanvas(512, 512);
  cctx.fillStyle = '#B91C1C';
  cctx.fillRect(0, 0, 512, 256);
  cctx.fillStyle = '#DC2626';
  cctx.fillRect(22, 14, 468, 224);
  cctx.fillStyle = '#E2E8F0';
  cctx.fillRect(0, 256, 512, 256);
  cctx.fillStyle = '#F8FAFC';
  cctx.fillRect(22, 270, 468, 224);
  // Concrete grain on curbs
  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const dark = rand() > 0.5;
    cctx.fillStyle = dark ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.14)';
    cctx.fillRect(x, y, 2.2, 2.2);
  }
  // Serrated rumble ridges + deep bevelled block seams
  cbctx.fillStyle = '#525252';
  cbctx.fillRect(0, 0, 512, 512);
  for (let ry = 0; ry < 512; ry += 64) {
    cbctx.fillStyle = '#EDEDED';
    cbctx.fillRect(14, ry + 8, 484, 38);
    cctx.fillStyle = 'rgba(255,255,255,0.12)';
    cctx.fillRect(18, ry + 10, 476, 8);
    cctx.fillStyle = 'rgba(15,23,42,0.22)';
    cctx.fillRect(0, ry + 54, 512, 10);
  }
  // Painted chamfer border along inner/outer curb edges
  cctx.fillStyle = 'rgba(15,23,42,0.28)';
  cctx.fillRect(0, 0, 16, 512);
  cctx.fillRect(496, 0, 16, 512);
  // Heavy tire scuff marks along apex curbs
  for (let i = 0; i < 120; i++) {
    cctx.fillStyle = `rgba(17,24,39,${0.09 + rand() * 0.16})`;
    cctx.fillRect(rand() * 440, rand() * 480, 26 + rand() * 54, 8 + rand() * 20);
  }
  const curb = track(finishTexture(cc, maxAnisotropy, 1, 1, true));
  const curbBump = track(finishTexture(cbc, maxAnisotropy, 1, 1, false));

  // 2b. Weathered Formula 1 Precast Concrete Barrier texture
  const [brc, brctx] = makeCanvas(512, 128);
  brctx.fillStyle = '#D1D5DB';
  brctx.fillRect(0, 0, 512, 128);
  // Concrete mineral speckle & subtle grime near road base
  for (let i = 0; i < 3200; i++) {
    const x = rand() * 512;
    const y = rand() * 128;
    const v = 165 + Math.floor(rand() * 58);
    brctx.fillStyle = `rgba(${v},${v + 2},${v + 4},0.35)`;
    brctx.fillRect(x, y, 2.5, 2.5);
  }
  const grime = brctx.createLinearGradient(0, 0, 0, 128);
  grime.addColorStop(0, 'rgba(255,255,255,0.22)');
  grime.addColorStop(0.65, 'rgba(0,0,0,0)');
  grime.addColorStop(1, 'rgba(30,41,59,0.42)');
  brctx.fillStyle = grime;
  brctx.fillRect(0, 0, 512, 128);
  // Precast slab expansion joints
  [0, 128, 256, 384].forEach((jx) => {
    brctx.fillStyle = 'rgba(51,65,85,0.55)';
    brctx.fillRect(jx, 0, 4, 128);
    brctx.fillStyle = 'rgba(248,250,252,0.35)';
    brctx.fillRect(jx + 4, 0, 2, 128);
  });
  // Crisp FIA-style red & white circuit safety stripe across upper band
  for (let sx = 0; sx < 512; sx += 128) {
    brctx.fillStyle = sx % 256 === 0 ? '#DC2626' : '#F8FAFC';
    brctx.fillRect(sx, 14, 128, 16);
  }
  const concreteBarrier = track(finishTexture(brc, maxAnisotropy, 1, 1, true));

  // 3. Artisanal wooden plank decking (bridge & trestle ramp) + bump map
  const [wc, wctx] = makeCanvas(512, 512);
  const [wbc, wbctx] = makeCanvas(256, 256);
  wctx.fillStyle = '#8F5D2E';
  wctx.fillRect(0, 0, 512, 512);
  wbctx.fillStyle = '#555555';
  wbctx.fillRect(0, 0, 256, 256);

  const plankCount = 8;
  const plankH = 512 / plankCount;
  const plankTones = ['#C99052', '#BA7F44', '#CF995D', '#B2773D'];
  for (let i = 0; i < plankCount; i++) {
    const y = i * plankH;
    const tone = plankTones[i % plankTones.length];
    const pGrad = wctx.createLinearGradient(0, y, 0, y + plankH);
    pGrad.addColorStop(0, '#E3B277');
    pGrad.addColorStop(0.12, tone);
    pGrad.addColorStop(0.85, tone);
    pGrad.addColorStop(1, '#7D4D22');
    wctx.fillStyle = pGrad;
    wctx.fillRect(0, y + 3, 512, plankH - 5);

    wbctx.fillStyle = '#C8C8C8';
    wbctx.fillRect(0, (y + 3) * 0.5, 256, (plankH - 5) * 0.5);

    // Rich curved grain streaks
    wctx.strokeStyle = 'rgba(72, 42, 16, 0.25)';
    wctx.lineWidth = 2;
    for (let g = 0; g < 7; g++) {
      const gy = y + 9 + g * (plankH / 8);
      wctx.beginPath();
      wctx.moveTo(0, gy);
      wctx.bezierCurveTo(
        170,
        gy + (rand() - 0.5) * 7,
        340,
        gy + (rand() - 0.5) * 7,
        512,
        gy
      );
      wctx.stroke();
    }

    // Occasional wood knot
    if (i % 3 === 1) {
      const kx = 120 + rand() * 280;
      const ky = y + plankH * (0.35 + rand() * 0.3);
      wctx.fillStyle = 'rgba(84, 48, 20, 0.38)';
      wctx.beginPath();
      wctx.ellipse(kx, ky, 14, 7, (rand() - 0.5) * 0.2, 0, Math.PI * 2);
      wctx.fill();
    }

    // Deep bevel seam
    wctx.fillStyle = '#4A2B12';
    wctx.fillRect(0, y, 512, 4);
    wbctx.fillStyle = '#202020';
    wbctx.fillRect(0, y * 0.5, 256, 3);

    // Iron bolt/nail heads on each end
    [24, 488].forEach((nx) => {
      wctx.fillStyle = '#33241E';
      wctx.beginPath();
      wctx.arc(nx, y + plankH * 0.5, 5, 0, Math.PI * 2);
      wctx.fill();
      wctx.fillStyle = '#94A3B8';
      wctx.beginPath();
      wctx.arc(nx - 1.5, y + plankH * 0.5 - 1.5, 1.8, 0, Math.PI * 2);
      wctx.fill();
    });
  }
  // Subtle rubberized tire tracks down the wooden ramp/bridge center lanes
  const wTrack = wctx.createLinearGradient(0, 0, 512, 0);
  wTrack.addColorStop(0, 'rgba(0,0,0,0)');
  wTrack.addColorStop(0.24, 'rgba(38,24,12,0.20)');
  wTrack.addColorStop(0.36, 'rgba(38,24,12,0.06)');
  wTrack.addColorStop(0.64, 'rgba(38,24,12,0.06)');
  wTrack.addColorStop(0.76, 'rgba(38,24,12,0.20)');
  wTrack.addColorStop(1, 'rgba(0,0,0,0)');
  wctx.fillStyle = wTrack;
  wctx.fillRect(0, 0, 512, 512);

  const woodDeck = track(finishTexture(wc, maxAnisotropy, 1, 1, true));
  const woodBump = track(finishTexture(wbc, maxAnisotropy, 1, 1, false));

  // 4. Warm wood beam (arch & fence rails)
  const [bc, bctx] = makeCanvas(256, 256);
  bctx.fillStyle = '#C99053';
  bctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 36; i++) {
    const y = (i / 36) * 256;
    bctx.fillStyle = i % 2 ? 'rgba(92,52,20,0.16)' : 'rgba(255,232,192,0.14)';
    bctx.fillRect(0, y, 256, 3 + rand() * 5);
  }
  bctx.fillStyle = 'rgba(72,40,16,0.22)';
  bctx.fillRect(0, 0, 256, 6);
  bctx.fillRect(0, 250, 256, 6);
  const woodBeam = track(finishTexture(bc, maxAnisotropy, 1, 1, true));

  // 5. Braided 3-strand sisal rope (giant scratching post tower!) + linear bump
  const [sc, sctx] = makeCanvas(512, 512);
  const [sbc, sbctx] = makeCanvas(256, 256);
  sctx.fillStyle = '#C8A068';
  sctx.fillRect(0, 0, 512, 512);
  sbctx.fillStyle = '#707070';
  sbctx.fillRect(0, 0, 256, 256);

  const ropeRows = 16;
  const rh = 512 / ropeRows;
  for (let r = 0; r < ropeRows; r++) {
    const y = r * rh;
    const g = sctx.createLinearGradient(0, y, 0, y + rh);
    g.addColorStop(0, '#725029');
    g.addColorStop(0.24, '#EAD0A2');
    g.addColorStop(0.55, '#CFA36A');
    g.addColorStop(0.84, '#A67A45');
    g.addColorStop(1, '#5D3F1E');
    sctx.fillStyle = g;
    sctx.fillRect(0, y, 512, rh);

    const bg = sbctx.createLinearGradient(0, y * 0.5, 0, (y + rh) * 0.5);
    bg.addColorStop(0, '#282828');
    bg.addColorStop(0.35, '#EAEAEA');
    bg.addColorStop(0.75, '#9A9A9A');
    bg.addColorStop(1, '#202020');
    sbctx.fillStyle = bg;
    sbctx.fillRect(0, y * 0.5, 256, rh * 0.5);

    // Diagonal twisted rope strands
    sctx.lineWidth = 3.5;
    for (let x = -32; x < 544; x += 22) {
      sctx.strokeStyle = 'rgba(72, 46, 18, 0.42)';
      sctx.beginPath();
      sctx.moveTo(x, y + 1);
      sctx.lineTo(x + 17, y + rh - 1);
      sctx.stroke();

      sctx.strokeStyle = 'rgba(255, 238, 204, 0.34)';
      sctx.beginPath();
      sctx.moveTo(x + 5, y + 2);
      sctx.lineTo(x + 21, y + rh - 2);
      sctx.stroke();
    }
  }
  const sisal = track(finishTexture(sc, maxAnisotropy, 2, 5, true));
  const sisalBump = track(finishTexture(sbc, maxAnisotropy, 2, 5, false));

  // 6. Layered stylized orange tabby cat fur
  const [fc, fctx] = makeCanvas(512, 512);
  const fBase = fctx.createLinearGradient(0, 0, 0, 512);
  fBase.addColorStop(0, '#FFA84C');
  fBase.addColorStop(0.5, '#F59638');
  fBase.addColorStop(1, '#E68128');
  fctx.fillStyle = fBase;
  fctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    fctx.fillStyle = rand() > 0.48 ? 'rgba(255,222,172,0.34)' : 'rgba(176,82,14,0.28)';
    fctx.fillRect(x, y, 5, 2);
  }
  for (let x = 18; x < 512; x += 82) {
    fctx.fillStyle = '#BF5E16';
    fctx.beginPath();
    fctx.moveTo(x, 0);
    fctx.quadraticCurveTo(x + 30, 128, x - 8, 256);
    fctx.quadraticCurveTo(x + 24, 384, x, 512);
    fctx.lineTo(x + 34, 512);
    fctx.quadraticCurveTo(x + 58, 384, x + 28, 256);
    fctx.quadraticCurveTo(x + 62, 128, x + 34, 0);
    fctx.closePath();
    fctx.fill();
  }
  const catFur = track(finishTexture(fc, maxAnisotropy, 1, 1, true));

  // 7. Rich Natural Championship Meadow Grass (512px fast-boot, layered organic depth, relief & subtle wildflowers)
  const [gc, gctx] = makeCanvas(512, 512);
  const [gbc, gbctx] = makeCanvas(256, 256);
  const [grc, grctx] = makeCanvas(256, 256);

  gctx.fillStyle = '#35662A';
  gctx.fillRect(0, 0, 512, 512);
  gbctx.fillStyle = '#767676';
  gbctx.fillRect(0, 0, 256, 256);
  grctx.fillStyle = '#DCDCDC';
  grctx.fillRect(0, 0, 256, 256);

  // Seamless tileable organic macro patches (moist moss, sunlit meadow, soft earth undertones)
  for (let i = 0; i < 84; i++) {
    const px = rand() * 512;
    const py = rand() * 512;
    const r = 20 + rand() * 56;
    const pick = i % 5;
    const col =
      pick === 0
        ? 'rgba(34, 74, 27, 0.36)'
        : pick === 1
          ? 'rgba(78, 134, 46, 0.32)'
          : pick === 2
            ? 'rgba(116, 156, 56, 0.25)'
            : pick === 3
              ? 'rgba(76, 92, 42, 0.22)'
              : 'rgba(54, 102, 39, 0.28)';
    for (let ox = -512; ox <= 512; ox += 512) {
      if (px + ox + r < 0 || px + ox - r > 512) continue;
      for (let oy = -512; oy <= 512; oy += 512) {
        if (py + oy + r < 0 || py + oy - r > 512) continue;
        const dg = gctx.createRadialGradient(px + ox, py + oy, 2, px + ox, py + oy, r);
        dg.addColorStop(0, col);
        dg.addColorStop(1, 'rgba(0,0,0,0)');
        gctx.fillStyle = dg;
        gctx.beginPath();
        gctx.arc(px + ox, py + oy, r, 0, Math.PI * 2);
        gctx.fill();
      }
    }
  }

  // Deep shadow thatch underlayer for authentic turf depth (wrapped seamlessly!)
  const drawWrappedBladeBatch = (
    ctx: CanvasRenderingContext2D,
    size: number,
    color: string,
    count: number,
    minLen: number,
    maxLen: number,
    spreadX: number,
    lineW: number,
    alpha: number
  ) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineW;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const h = minLen + rand() * (maxLen - minLen);
      const lean = (rand() - 0.5) * spreadX;
      ctx.moveTo(x, y);
      ctx.lineTo(x + lean, y - h);
      if (y - h < 0) {
        ctx.moveTo(x, y + size);
        ctx.lineTo(x + lean, y + size - h);
      }
    }
    ctx.stroke();
  };

  gctx.lineCap = 'round';
  drawWrappedBladeBatch(gctx, 512, '#21421A', 620, 3.2, 7.2, 4.2, 1.5, 0.58);
  drawWrappedBladeBatch(gctx, 512, '#2C5622', 640, 3.5, 7.8, 4.4, 1.35, 0.68);
  drawWrappedBladeBatch(gctx, 512, '#396E2B', 680, 3.5, 8.2, 4.6, 1.25, 0.76);
  drawWrappedBladeBatch(gctx, 512, '#488233', 680, 3.2, 7.8, 4.4, 1.15, 0.78);
  drawWrappedBladeBatch(gctx, 512, '#59963B', 620, 3.0, 7.2, 4.2, 1.05, 0.76);
  drawWrappedBladeBatch(gctx, 512, '#6BA844', 520, 2.8, 6.4, 3.8, 0.98, 0.72);
  drawWrappedBladeBatch(gctx, 512, '#82BA50', 460, 2.4, 5.4, 3.2, 0.88, 0.64);
  // Crisp golden-green sunlit blade tips
  drawWrappedBladeBatch(gctx, 512, '#B6D972', 520, 2.0, 4.5, 2.6, 0.78, 0.45);
  gctx.globalAlpha = 1;

  // Subtle clover clusters & delicate meadow wildflowers (tiny white daisies & soft buttercups)
  for (let i = 0; i < 44; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const isDaisy = i % 3 !== 0;
    const petalCol = isDaisy ? 'rgba(255, 252, 236, 0.68)' : 'rgba(252, 224, 108, 0.62)';
    const centerCol = isDaisy ? 'rgba(245, 200, 66, 0.72)' : 'rgba(217, 138, 36, 0.68)';
    const pr = 0.85 + rand() * 0.75;
    // Tiny dark-green leaf collar behind each blossom
    gctx.fillStyle = 'rgba(30, 66, 24, 0.45)';
    gctx.beginPath();
    gctx.arc(x, y + 0.6, pr * 2.1, 0, Math.PI * 2);
    gctx.fill();
    // Blossom crown + warm pollen dot
    gctx.fillStyle = petalCol;
    gctx.beginPath();
    gctx.arc(x, y, pr * 1.35, 0, Math.PI * 2);
    gctx.fill();
    gctx.fillStyle = centerCol;
    gctx.beginPath();
    gctx.arc(x, y, pr * 0.52, 0, Math.PI * 2);
    gctx.fill();
  }

  // Enhanced relief bump & roughness maps (crisp turf tufts + micro thatch variation)
  gbctx.lineCap = 'round';
  drawWrappedBladeBatch(gbctx, 256, 'rgba(24, 24, 24, 0.62)', 1400, 2.2, 5.2, 2.8, 1.35, 1);
  drawWrappedBladeBatch(gbctx, 256, 'rgba(242, 242, 242, 0.62)', 1500, 2.0, 4.8, 2.6, 1.15, 1);
  for (let pass = 0; pass < 2; pass++) {
    grctx.fillStyle = pass === 0 ? 'rgba(148,148,148,0.42)' : 'rgba(246,246,246,0.42)';
    for (let i = 0; i < 950; i++) {
      const x = rand() * 256;
      const y = rand() * 256;
      grctx.fillRect(x, y, 2.0, 2.2);
    }
  }

  const grass = track(finishTexture(gc, maxAnisotropy, 34, 34, true));
  const grassBump = track(finishTexture(gbc, maxAnisotropy, 34, 34, false));
  const grassRoughness = track(finishTexture(grc, maxAnisotropy, 34, 34, false));

  // 8. Sparkling sunlit outdoor championship river water with bright turquoise-azure ripples
  const [wtc, wtctx] = makeCanvas(512, 512);
  const wGrad = wtctx.createLinearGradient(0, 0, 512, 0);
  wGrad.addColorStop(0, '#0E4A7A');
  wGrad.addColorStop(0.25, '#1974B0');
  wGrad.addColorStop(0.5, '#2795CE');
  wGrad.addColorStop(0.75, '#1974B0');
  wGrad.addColorStop(1, '#0E4A7A');
  wtctx.fillStyle = wGrad;
  wtctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 360; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const w = 18 + rand() * 56;
    wtctx.strokeStyle =
      i % 7 === 0
        ? 'rgba(235, 249, 255, 0.56)'
        : i % 3 === 0
          ? 'rgba(118, 212, 248, 0.42)'
          : 'rgba(10, 52, 88, 0.34)';
    wtctx.lineWidth = 1.2 + rand() * 2.6;
    wtctx.lineCap = 'round';
    wtctx.beginPath();
    wtctx.moveTo(x, y);
    wtctx.quadraticCurveTo(x + w * 0.5, y + (rand() - 0.5) * 6, x + w, y);
    wtctx.stroke();
  }
  const water = track(finishTexture(wtc, maxAnisotropy, 2, 10, true));

  // 9. Crisp checkered start/finish pattern
  const [ckc, ckctx] = makeCanvas(256, 256);
  const sq = 32;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      ckctx.fillStyle = (x + y) % 2 === 0 ? '#FFFFFF' : '#111827';
      ckctx.fillRect(x * sq, y * sq, sq, sq);
    }
  }
  const checker = track(finishTexture(ckc, maxAnisotropy, 2, 1, true));

  // 10. Iconic carved wooden "MEOW KART" sign
  const [arc, arctx] = makeCanvas(1024, 320);
  const aGrad = arctx.createLinearGradient(0, 0, 0, 320);
  aGrad.addColorStop(0, '#E8BA7A');
  aGrad.addColorStop(0.5, '#D79E5C');
  aGrad.addColorStop(1, '#BC8242');
  arctx.fillStyle = aGrad;
  arctx.fillRect(0, 0, 1024, 320);
  for (let i = 0; i < 28; i++) {
    arctx.fillStyle = i % 2 ? 'rgba(110, 62, 24, 0.11)' : 'rgba(255, 240, 206, 0.16)';
    arctx.fillRect(0, (i / 28) * 320, 1024, 9);
  }
  arctx.strokeStyle = '#6B3E19';
  arctx.lineWidth = 18;
  arctx.strokeRect(14, 14, 996, 292);
  arctx.strokeStyle = '#FDE68A';
  arctx.lineWidth = 4;
  arctx.strokeRect(28, 28, 968, 264);

  arctx.textAlign = 'center';
  arctx.textBaseline = 'middle';
  arctx.font = '800 118px "Outfit", "Arial Black", sans-serif';
  arctx.fillStyle = 'rgba(255,232,190,0.45)';
  arctx.fillText('MEOW', 515, 114);
  arctx.fillStyle = '#331A09';
  arctx.fillText('MEOW', 512, 110);

  arctx.font = '800 110px "Outfit", "Arial Black", sans-serif';
  arctx.fillStyle = 'rgba(255,232,190,0.45)';
  arctx.fillText('KART', 515, 224);
  arctx.fillStyle = '#331A09';
  arctx.fillText('KART', 512, 220);

  const drawPaw = (cx: number, cy: number, rot: number, s: number) => {
    arctx.save();
    arctx.translate(cx, cy);
    arctx.rotate(rot);
    arctx.scale(s, s);
    arctx.fillStyle = '#5C3114';
    arctx.beginPath();
    arctx.ellipse(0, 18, 28, 22, 0, 0, Math.PI * 2);
    arctx.fill();
    [
      [-28, -14],
      [-10, -28],
      [10, -28],
      [28, -14],
    ].forEach(([tx, ty]) => {
      arctx.beginPath();
      arctx.ellipse(tx, ty, 11, 14, tx * 0.015, 0, Math.PI * 2);
      arctx.fill();
    });
    arctx.restore();
  };
  drawPaw(138, 160, -0.25, 1.15);
  drawPaw(886, 160, 0.25, 1.15);
  const archSign = track(finishTexture(arc, maxAnisotropy, 1, 1, true));
  archSign.wrapS = THREE.ClampToEdgeWrapping;
  archSign.wrapT = THREE.ClampToEdgeWrapping;

  // 11. Luminous layered boost chevron strip
  const [bpc, bpctx] = makeCanvas(512, 512);
  bpctx.fillStyle = '#0F172A';
  bpctx.fillRect(0, 0, 512, 512);
  bpctx.fillStyle = '#22D3EE';
  bpctx.fillRect(0, 0, 26, 512);
  bpctx.fillRect(486, 0, 26, 512);
  const drawChevron = (yOffset: number, outer: string, inner: string) => {
    bpctx.fillStyle = outer;
    bpctx.beginPath();
    bpctx.moveTo(58, yOffset + 126);
    bpctx.lineTo(256, yOffset + 14);
    bpctx.lineTo(454, yOffset + 126);
    bpctx.lineTo(454, yOffset + 200);
    bpctx.lineTo(256, yOffset + 88);
    bpctx.lineTo(58, yOffset + 200);
    bpctx.closePath();
    bpctx.fill();

    bpctx.fillStyle = inner;
    bpctx.beginPath();
    bpctx.moveTo(106, yOffset + 128);
    bpctx.lineTo(256, yOffset + 42);
    bpctx.lineTo(406, yOffset + 128);
    bpctx.lineTo(406, yOffset + 168);
    bpctx.lineTo(256, yOffset + 82);
    bpctx.lineTo(106, yOffset + 168);
    bpctx.closePath();
    bpctx.fill();
  };
  drawChevron(10, '#38BDF8', '#E0F2FE');
  drawChevron(158, '#FACC15', '#FEF9C3');
  drawChevron(306, '#FB923C', '#FFEDD5');
  const boostPad = track(finishTexture(bpc, maxAnisotropy, 1, 1, true));

  // 12. High-readability mud puddle decal
  const [mdc, mdctx] = makeCanvas(256, 256);
  mdctx.clearRect(0, 0, 256, 256);
  const drawBlob = (ctx: CanvasRenderingContext2D, color: string, scale: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const r = (92 + Math.sin(a * 3) * 14 + Math.cos(a * 5) * 9) * scale;
      const px = 128 + Math.cos(a) * r;
      const py = 128 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };
  drawBlob(mdctx, 'rgba(62, 34, 14, 0.96)', 1.0);
  drawBlob(mdctx, 'rgba(118, 72, 32, 0.90)', 0.78);
  drawBlob(mdctx, 'rgba(148, 96, 48, 0.60)', 0.48);
  mdctx.fillStyle = 'rgba(240, 204, 162, 0.42)';
  mdctx.beginPath();
  mdctx.ellipse(98, 90, 26, 11, -0.45, 0, Math.PI * 2);
  mdctx.fill();
  const mud = track(finishTexture(mdc, maxAnisotropy, 1, 1, true));
  mud.wrapS = THREE.ClampToEdgeWrapping;
  mud.wrapT = THREE.ClampToEdgeWrapping;

  // 13. High-visibility vivid iridescent oil slick decal (512px cartoon-AAA rainbow sheen + glossy highlights!)
  const [olc, olctx] = makeCanvas(512, 512);
  olctx.clearRect(0, 0, 512, 512);
  const traceOrganicBlob = (ctx: CanvasRenderingContext2D, cx: number, cy: number, baseR: number, phase = 0) => {
    ctx.beginPath();
    const steps = 36;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r =
        baseR *
        (1 +
          Math.sin(a * 3 + phase) * 0.13 +
          Math.cos(a * 5 - phase * 0.7) * 0.08 +
          Math.sin(a * 2 + 0.6) * 0.07);
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Bright iridescent rim halo so the dark oil pops sharply against dark asphalt!
  traceOrganicBlob(olctx, 256, 256, 206, 0.2);
  olctx.fillStyle = 'rgba(192, 132, 252, 0.88)';
  olctx.fill();
  olctx.lineWidth = 8;
  olctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
  olctx.stroke();

  // Deep glossy motor-oil body inside the rim
  traceOrganicBlob(olctx, 256, 256, 192, 0.2);
  olctx.fillStyle = 'rgba(16, 12, 34, 0.98)';
  olctx.fill();

  // Clip vivid rainbow oil swirls strictly inside the slick
  olctx.save();
  traceOrganicBlob(olctx, 256, 256, 188, 0.2);
  olctx.clip();

  const rainbowCore = olctx.createRadialGradient(228, 224, 12, 256, 256, 192);
  rainbowCore.addColorStop(0.0, 'rgba(244, 114, 182, 0.95)');
  rainbowCore.addColorStop(0.22, 'rgba(192, 132, 252, 0.94)');
  rainbowCore.addColorStop(0.44, 'rgba(34, 211, 238, 0.92)');
  rainbowCore.addColorStop(0.64, 'rgba(52, 211, 153, 0.86)');
  rainbowCore.addColorStop(0.82, 'rgba(250, 204, 21, 0.85)');
  rainbowCore.addColorStop(1.0, 'rgba(28, 18, 56, 0.25)');
  olctx.fillStyle = rainbowCore;
  olctx.fillRect(0, 0, 512, 512);

  // Secondary offset iridescent oil swirl lobe for unmistakable petrol-rainbow look
  const rainbowSwirl = olctx.createRadialGradient(316, 304, 8, 302, 294, 128);
  rainbowSwirl.addColorStop(0.0, 'rgba(250, 204, 21, 0.9)');
  rainbowSwirl.addColorStop(0.32, 'rgba(244, 114, 182, 0.86)');
  rainbowSwirl.addColorStop(0.64, 'rgba(56, 189, 248, 0.78)');
  rainbowSwirl.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  olctx.fillStyle = rainbowSwirl;
  olctx.fillRect(0, 0, 512, 512);

  // Dark glossy core pools to preserve rich liquid oil depth & contrast
  olctx.fillStyle = 'rgba(12, 10, 26, 0.62)';
  olctx.beginPath();
  olctx.ellipse(270, 262, 74, 46, -0.35, 0, Math.PI * 2);
  olctx.fill();

  // Crisp glossy cartoon specular highlights
  olctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  olctx.beginPath();
  olctx.ellipse(186, 182, 46, 16, -0.58, 0, Math.PI * 2);
  olctx.fill();
  olctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
  olctx.beginPath();
  olctx.ellipse(326, 314, 26, 10, -0.42, 0, Math.PI * 2);
  olctx.fill();
  olctx.restore();

  // Small satellite oil droplets around edge for organic readability
  const oilDrops: Array<[number, number, number]> = [
    [76, 174, 15],
    [438, 212, 13],
    [418, 386, 16],
    [118, 392, 12],
  ];
  for (const [dx, dy, dr] of oilDrops) {
    olctx.fillStyle = '#1E1538';
    olctx.strokeStyle = '#C084FC';
    olctx.lineWidth = 4;
    olctx.beginPath();
    olctx.arc(dx, dy, dr, 0, Math.PI * 2);
    olctx.fill();
    olctx.stroke();
  }

  const oil = track(finishTexture(olc, maxAnisotropy, 1, 1, true));
  oil.wrapS = THREE.ClampToEdgeWrapping;
  oil.wrapT = THREE.ClampToEdgeWrapping;

  // 14. High-visibility vivid sparkling cyan shallow water puddle (512px)
  const [swc, swctx] = makeCanvas(512, 512);
  swctx.clearRect(0, 0, 512, 512);

  // Crisp frothy white-ice shoreline outline so the puddle stands out instantly from afar!
  traceOrganicBlob(swctx, 256, 256, 206, 1.35);
  swctx.fillStyle = 'rgba(224, 242, 254, 0.94)';
  swctx.fill();

  // Deep vibrant azure outer band
  traceOrganicBlob(swctx, 256, 256, 194, 1.35);
  const waterGrad = swctx.createRadialGradient(236, 224, 20, 256, 256, 198);
  waterGrad.addColorStop(0.0, 'rgba(125, 211, 252, 0.96)');
  waterGrad.addColorStop(0.45, 'rgba(56, 189, 248, 0.95)');
  waterGrad.addColorStop(0.82, 'rgba(2, 132, 199, 0.94)');
  waterGrad.addColorStop(1.0, 'rgba(14, 116, 144, 0.92)');
  swctx.fillStyle = waterGrad;
  swctx.fill();

  // Inner turquoise caustic bright pool
  traceOrganicBlob(swctx, 248, 246, 134, 2.1);
  swctx.fillStyle = 'rgba(186, 230, 253, 0.62)';
  swctx.fill();

  // Crisp bright white cartoon water ripple rings
  swctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  swctx.lineWidth = 7;
  swctx.beginPath();
  swctx.ellipse(256, 258, 126, 92, 0.22, 0, Math.PI * 2);
  swctx.stroke();

  swctx.strokeStyle = 'rgba(240, 249, 255, 0.88)';
  swctx.lineWidth = 5.5;
  swctx.beginPath();
  swctx.ellipse(244, 248, 72, 52, 0.22, 0, Math.PI * 2);
  swctx.stroke();

  // Sparkling glossy surface highlights
  swctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  swctx.beginPath();
  swctx.ellipse(186, 188, 42, 14, -0.52, 0, Math.PI * 2);
  swctx.fill();
  swctx.beginPath();
  swctx.ellipse(326, 308, 28, 10, -0.35, 0, Math.PI * 2);
  swctx.fill();

  // Satellite splash droplets around puddle rim
  const waterDrops: Array<[number, number, number]> = [
    [72, 200, 14],
    [438, 178, 15],
    [424, 376, 13],
    [114, 396, 16],
  ];
  for (const [dx, dy, dr] of waterDrops) {
    swctx.fillStyle = '#38BDF8';
    swctx.strokeStyle = '#F0F9FF';
    swctx.lineWidth = 4;
    swctx.beginPath();
    swctx.arc(dx, dy, dr, 0, Math.PI * 2);
    swctx.fill();
    swctx.stroke();
  }

  const shallowWater = track(finishTexture(swc, maxAnisotropy, 1, 1, true));
  shallowWater.wrapS = THREE.ClampToEdgeWrapping;
  shallowWater.wrapT = THREE.ClampToEdgeWrapping;

  // 15. Soft radial contact shadow
  const [shc, shctx] = makeCanvas(128, 128);
  const shg = shctx.createRadialGradient(64, 64, 8, 64, 64, 58);
  shg.addColorStop(0, 'rgba(0,0,0,0.62)');
  shg.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  shg.addColorStop(1, 'rgba(0,0,0,0)');
  shctx.fillStyle = shg;
  shctx.fillRect(0, 0, 128, 128);
  const contactShadow = track(finishTexture(shc, maxAnisotropy, 1, 1, true));
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;

  // 16. Formula 1 tall catch-fence wire mesh (transparent chain-link + cross-cables)
  const [fnc, fnctx] = makeCanvas(256, 256);
  fnctx.clearRect(0, 0, 256, 256);
  // Subtle dark galvanized diamond wire lattice
  fnctx.strokeStyle = 'rgba(203, 213, 225, 0.58)';
  fnctx.lineWidth = 2.2;
  const step = 32;
  for (let i = -256; i < 512; i += step) {
    fnctx.beginPath();
    fnctx.moveTo(i, 0);
    fnctx.lineTo(i + 256, 256);
    fnctx.stroke();

    fnctx.beginPath();
    fnctx.moveTo(i + 256, 0);
    fnctx.lineTo(i, 256);
    fnctx.stroke();
  }
  // Horizontal tension steel cables every quarter
  fnctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  fnctx.lineWidth = 4.5;
  [24, 96, 168, 240].forEach((hy) => {
    fnctx.beginPath();
    fnctx.moveTo(0, hy);
    fnctx.lineTo(256, hy);
    fnctx.stroke();
  });
  const f1Fence = track(finishTexture(fnc, maxAnisotropy, 1, 1, true));

  // 16. Architectural poured concrete PBR (512x512 — 4x lighter VRAM, crisp at racing speed!)
  const gcSize = 512;
  const [gcc, gcctx] = makeCanvas(gcSize, gcSize);
  const [gcbc, gcbctx] = makeCanvas(gcSize, gcSize);
  const [gcrc, gcrctx] = makeCanvas(gcSize, gcSize);
  gcctx.fillStyle = '#C8C3B6';
  gcctx.fillRect(0, 0, gcSize, gcSize);
  gcbctx.fillStyle = '#808080';
  gcbctx.fillRect(0, 0, gcSize, gcSize);
  gcrctx.fillStyle = '#D4D4D4';
  gcrctx.fillRect(0, 0, gcSize, gcSize);

  // Broad architectural concrete tonal mottling
  for (let i = 0; i < 80; i++) {
    const px = rand() * gcSize;
    const py = rand() * gcSize;
    const r = 24 + rand() * 68;
    const dg = gcctx.createRadialGradient(px, py, 2, px, py, r);
    dg.addColorStop(0, i % 2 === 0 ? 'rgba(136, 130, 118, 0.2)' : 'rgba(242, 238, 228, 0.18)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    gcctx.fillStyle = dg;
    gcctx.beginPath();
    gcctx.arc(px, py, r, 0, Math.PI * 2);
    gcctx.fill();

    const rg = gcrctx.createRadialGradient(px, py, 2, px, py, r);
    rg.addColorStop(0, i % 2 === 0 ? 'rgba(180, 180, 180, 0.28)' : 'rgba(240, 240, 240, 0.28)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    gcrctx.fillStyle = rg;
    gcrctx.beginPath();
    gcrctx.arc(px, py, r, 0, Math.PI * 2);
    gcrctx.fill();
  }
  // Fine sand/cement mineral pores & crisp troweled aggregate
  for (let i = 0; i < 1100; i++) {
    const x = rand() * gcSize;
    const y = rand() * gcSize;
    const dark = rand() > 0.45;
    const sz = 1.2 + rand() * 2.0;
    gcctx.fillStyle = dark ? 'rgba(68, 64, 58, 0.27)' : 'rgba(252, 249, 242, 0.26)';
    gcctx.fillRect(x, y, sz, sz);
    gcbctx.fillStyle = dark ? 'rgba(28, 28, 28, 0.42)' : 'rgba(232, 232, 232, 0.35)';
    gcbctx.fillRect(x, y, sz, sz);
    gcrctx.fillStyle = dark ? 'rgba(245, 245, 245, 0.32)' : 'rgba(170, 170, 170, 0.28)';
    gcrctx.fillRect(x, y, sz, sz);
  }
  // Subtle horizontal board-formwork sheen bands
  for (let y = 0; y < gcSize; y += 32) {
    gcctx.fillStyle = (y / 32) % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(42,40,36,0.05)';
    gcctx.fillRect(0, y, gcSize, 32);
    gcrctx.fillStyle = (y / 32) % 2 === 0 ? 'rgba(205,205,205,0.16)' : 'rgba(235,235,235,0.16)';
    gcrctx.fillRect(0, y, gcSize, 32);
  }
  // Deep chamfered formwork panel joints, ambient occlusion & rain weathering streaks
  for (let y = 0; y < gcSize; y += 128) {
    gcctx.fillStyle = 'rgba(44, 42, 38, 0.62)';
    gcctx.fillRect(0, y, gcSize, 3);
    gcctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    gcctx.fillRect(0, y + 3, gcSize, 1.5);
    gcbctx.fillStyle = '#0c0c0c';
    gcbctx.fillRect(0, y, gcSize, 3);
    gcbctx.fillStyle = '#d4d4d4';
    gcbctx.fillRect(0, y + 3, gcSize, 1.5);

    for (let sx = 10; sx < gcSize; sx += 36) {
      const len = 18 + rand() * 38;
      const wg = gcctx.createLinearGradient(0, y + 2, 0, y + len);
      wg.addColorStop(0, 'rgba(58, 54, 48, 0.26)');
      wg.addColorStop(0.5, 'rgba(72, 68, 60, 0.12)');
      wg.addColorStop(1, 'rgba(72, 68, 60, 0)');
      gcctx.fillStyle = wg;
      gcctx.fillRect(sx, y + 2, 10 + rand() * 14, len);
    }
  }
  for (let x = 0; x < gcSize; x += 256) {
    gcctx.fillStyle = 'rgba(44, 42, 38, 0.56)';
    gcctx.fillRect(x, 0, 3, gcSize);
    gcctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    gcctx.fillRect(x + 3, 0, 1.5, gcSize);
    gcbctx.fillStyle = '#121212';
    gcbctx.fillRect(x, 0, 3, gcSize);
  }
  // Recessed steel tie-rod pockets with chamfer rim & inner cap shadow
  for (let y = 64; y < gcSize; y += 128) {
    for (let x = 64; x < gcSize; x += 128) {
      gcctx.fillStyle = 'rgba(46, 44, 40, 0.65)';
      gcctx.beginPath();
      gcctx.arc(x, y, 5.2, 0, Math.PI * 2);
      gcctx.fill();
      gcctx.fillStyle = 'rgba(128, 128, 134, 0.72)';
      gcctx.beginPath();
      gcctx.arc(x, y, 2.8, 0, Math.PI * 2);
      gcctx.fill();
      gcbctx.fillStyle = '#101010';
      gcbctx.beginPath();
      gcbctx.arc(x, y, 5.5, 0, Math.PI * 2);
      gcbctx.fill();
    }
  }
  const grandstandConcrete = track(finishTexture(gcc, maxAnisotropy, 3, 2, true));
  const grandstandConcreteBump = track(finishTexture(gcbc, maxAnisotropy, 3, 2, false));
  const grandstandConcreteRoughness = track(finishTexture(gcrc, maxAnisotropy, 3, 2, false));

  // 17. Corrugated Aluminum Grandstand Roof (512x512 + Bump + Roughness)
  const grfSize = 512;
  const [grfc, grfctx] = makeCanvas(grfSize, grfSize);
  const [grfbc, grfbctx] = makeCanvas(grfSize, grfSize);
  const [grfrc, grfrctx] = makeCanvas(grfSize, grfSize);
  const ribW = 16;
  for (let x = 0; x < grfSize; x += ribW) {
    const rg = grfctx.createLinearGradient(x, 0, x + ribW, 0);
    rg.addColorStop(0, '#8C9AB0');
    rg.addColorStop(0.18, '#F1F5F9');
    rg.addColorStop(0.42, '#FFFFFF');
    rg.addColorStop(0.64, '#CBD5E1');
    rg.addColorStop(0.86, '#6E7E94');
    rg.addColorStop(1, '#AEBACB');
    grfctx.fillStyle = rg;
    grfctx.fillRect(x, 0, ribW, grfSize);

    const bg = grfbctx.createLinearGradient(x, 0, x + ribW, 0);
    bg.addColorStop(0, '#2A2A2A');
    bg.addColorStop(0.42, '#F4F4F4');
    bg.addColorStop(0.86, '#141414');
    bg.addColorStop(1, '#585858');
    grfbctx.fillStyle = bg;
    grfbctx.fillRect(x, 0, ribW, grfSize);

    const rrg = grfrctx.createLinearGradient(x, 0, x + ribW, 0);
    rrg.addColorStop(0, '#8E8E8E');
    rrg.addColorStop(0.42, '#444444');
    rrg.addColorStop(0.86, '#A6A6A6');
    rrg.addColorStop(1, '#787878');
    grfrctx.fillStyle = rrg;
    grfrctx.fillRect(x, 0, ribW, grfSize);
  }
  // Micro-brushed aluminum vertical sheen
  for (let i = 0; i < 450; i++) {
    const bx = rand() * grfSize;
    const by = rand() * grfSize;
    grfctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(51,65,85,0.06)';
    grfctx.fillRect(bx, by, 1.2, 8 + rand() * 18);
  }
  // Bold motorsport fascia edge stripe (deep racing red + championship gold)
  grfctx.fillStyle = 'rgba(205, 28, 36, 0.92)';
  grfctx.fillRect(0, 466, grfSize, 16);
  grfctx.fillStyle = 'rgba(250, 204, 21, 0.96)';
  grfctx.fillRect(0, 482, grfSize, 6);
  grfctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
  grfctx.fillRect(0, 488, grfSize, 3);
  // Structural overlap seams with shadow & raised fastener rivets
  for (let y = 0; y < grfSize; y += 128) {
    grfctx.fillStyle = 'rgba(24, 34, 52, 0.52)';
    grfctx.fillRect(0, y, grfSize, 5);
    grfctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    grfctx.fillRect(0, y + 5, grfSize, 1.5);
    grfbctx.fillStyle = '#0a0a0a';
    grfbctx.fillRect(0, y, grfSize, 5);
    grfrctx.fillStyle = '#C8C8C8';
    grfrctx.fillRect(0, y, grfSize, 5);

    for (let rx = 8; rx < grfSize; rx += 32) {
      grfctx.fillStyle = 'rgba(30, 41, 59, 0.65)';
      grfctx.beginPath();
      grfctx.arc(rx, y + 11, 2.2, 0, Math.PI * 2);
      grfctx.fill();
      grfctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      grfctx.beginPath();
      grfctx.arc(rx - 0.6, y + 10.3, 1.0, 0, Math.PI * 2);
      grfctx.fill();
      grfbctx.fillStyle = '#FFFFFF';
      grfbctx.beginPath();
      grfbctx.arc(rx, y + 11, 2.2, 0, Math.PI * 2);
      grfbctx.fill();
    }
  }
  const grandstandRoof = track(finishTexture(grfc, maxAnisotropy, 4, 2, true));
  const grandstandRoofBump = track(finishTexture(grfbc, maxAnisotropy, 4, 2, false));
  const grandstandRoofRoughness = track(finishTexture(grfrc, maxAnisotropy, 4, 2, false));

  // 18. Stadium Seating Tiers (512x256 + Bump map for molded shells & armrests)
  const [gsc, gsctx] = makeCanvas(512, 256);
  const [gsbc, gsbctx] = makeCanvas(512, 256);
  gsctx.fillStyle = '#C6C1B5';
  gsctx.fillRect(0, 0, 512, 256);
  gsbctx.fillStyle = '#707070';
  gsbctx.fillRect(0, 0, 512, 256);
  // Brushed concrete micro-aggregate on step slabs
  for (let i = 0; i < 650; i++) {
    const sx = rand() * 512;
    const sy = rand() * 256;
    const dk = rand() > 0.5;
    gsctx.fillStyle = dk ? 'rgba(62, 58, 52, 0.16)' : 'rgba(255, 252, 245, 0.16)';
    gsctx.fillRect(sx, sy, 1.6, 1.6);
    gsbctx.fillStyle = dk ? 'rgba(92,92,92,0.3)' : 'rgba(136,136,136,0.3)';
    gsbctx.fillRect(sx, sy, 1.6, 1.6);
  }
  const seatPalette = ['#E11D48', '#DC2626', '#F59E0B', '#2563EB', '#F8FAFC', '#DC2626', '#0EA5E9'];
  for (let row = 0; row < 4; row++) {
    const ry = row * 64;
    // Stepped concrete tread with yellow anti-slip safety nosing + riser occlusion shadow
    gsctx.fillStyle = '#A8A295';
    gsctx.fillRect(0, ry, 512, 16);
    gsctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    gsctx.fillRect(0, ry, 512, 1.5);
    gsctx.fillStyle = 'rgba(234, 179, 8, 0.42)';
    gsctx.fillRect(0, ry + 13, 512, 2);
    const rGrad = gsctx.createLinearGradient(0, ry + 15, 0, ry + 28);
    rGrad.addColorStop(0, 'rgba(15, 23, 42, 0.5)');
    rGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    gsctx.fillStyle = rGrad;
    gsctx.fillRect(0, ry + 15, 512, 13);

    for (let sx = 6; sx < 504; sx += 28) {
      if (sx > 224 && sx < 280) {
        // Painted non-slip stair aisle with yellow edges & handrail shadow
        gsctx.fillStyle = '#475569';
        gsctx.fillRect(228, ry + 1, 56, 13);
        gsctx.fillStyle = '#FACC15';
        gsctx.fillRect(228, ry + 11, 56, 4);
        gsctx.fillStyle = '#0F172A';
        gsctx.fillRect(254, ry + 16, 4, 46);
        gsctx.fillStyle = 'rgba(255,255,255,0.28)';
        gsctx.fillRect(255, ry + 16, 1, 46);
        continue;
      }
      const seatCol = seatPalette[(row * 5 + Math.floor(sx / 28)) % seatPalette.length];
      // Contact shadow underneath seat shell
      gsctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
      gsctx.fillRect(sx + 2, ry + 26, 22, 31);
      // Dark armrest side rails
      gsctx.fillStyle = '#1E293B';
      gsctx.fillRect(sx - 1, ry + 34, 3, 21);
      gsctx.fillRect(sx + 20, ry + 34, 3, 21);
      gsbctx.fillStyle = '#D8D8D8';
      gsbctx.fillRect(sx - 1, ry + 34, 3, 21);
      gsbctx.fillRect(sx + 20, ry + 34, 3, 21);
      // Molded seat backrest with curved top edge & specular highlight (safe fallback if roundRect unavailable)
      const drawSeatRect = (c: CanvasRenderingContext2D) => {
        c.beginPath();
        if (typeof c.roundRect === 'function') {
          c.roundRect(sx + 1, ry + 22, 20, 29, 4);
        } else {
          c.rect(sx + 1, ry + 22, 20, 29);
        }
        c.fill();
      };
      gsctx.fillStyle = seatCol;
      drawSeatRect(gsctx);
      gsbctx.fillStyle = '#F2F2F2';
      drawSeatRect(gsbctx);

      const hi = gsctx.createLinearGradient(0, ry + 23, 0, ry + 34);
      hi.addColorStop(0, 'rgba(255,255,255,0.44)');
      hi.addColorStop(1, 'rgba(255,255,255,0)');
      gsctx.fillStyle = hi;
      gsctx.fillRect(sx + 3, ry + 23, 16, 11);
      // Folded seat bottom crease
      gsctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      gsctx.fillRect(sx + 1, ry + 41, 20, 4);
      gsbctx.fillStyle = '#262626';
      gsbctx.fillRect(sx + 1, ry + 41, 20, 4);
      gsctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
      gsctx.fillRect(sx + 2, ry + 45, 18, 6);
      // Crisp tiny seat number plate
      gsctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      gsctx.fillRect(sx + 8, ry + 32, 6, 4);
      gsctx.fillStyle = '#0F172A';
      gsctx.fillRect(sx + 10, ry + 33, 2, 2);
    }
  }
  const grandstandSeats = track(finishTexture(gsc, maxAnisotropy, 3, 1, true));
  const grandstandSeatsBump = track(finishTexture(gsbc, maxAnisotropy, 3, 1, false));

  return {
    asphalt,
    asphaltBump,
    asphaltRoughness,
    curb,
    curbBump,
    concreteBarrier,
    woodDeck,
    woodBump,
    woodBeam,
    sisal,
    sisalBump,
    catFur,
    grass,
    grassBump,
    grassRoughness,
    water,
    checker,
    archSign,
    boostPad,
    mud,
    oil,
    shallowWater,
    contactShadow,
    f1Fence,
    grandstandConcrete,
    grandstandConcreteBump,
    grandstandConcreteRoughness,
    grandstandRoof,
    grandstandRoofBump,
    grandstandRoofRoughness,
    grandstandSeats,
    grandstandSeatsBump,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
