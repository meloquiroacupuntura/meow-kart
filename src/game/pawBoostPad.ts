import * as THREE from 'three';

export interface PawBoostPadSystem {
  buildPadMesh: (width: number, length: number, isLaunchPad: boolean) => THREE.Group;
  update: (animTime: number) => void;
  dispose: () => void;
}

interface AnimatedHaloEntry {
  mesh: THREE.Mesh;
  baseY: number;
  baseScale: number;
  phase: number;
  isLaunch: boolean;
}

/**
 * Generates a soft procedural radial glow texture for the asphalt energy pool
 * beneath each 3D cat paw turbo pad (zero external files).
 */
function createPawGlowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Soft outer radial aura
  const outer = ctx.createRadialGradient(size * 0.5, size * 0.5, 8, size * 0.5, size * 0.5, size * 0.48);
  outer.addColorStop(0.0, 'rgba(255, 255, 255, 0.92)');
  outer.addColorStop(0.32, 'rgba(255, 255, 255, 0.52)');
  outer.addColorStop(0.68, 'rgba(255, 255, 255, 0.16)');
  outer.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 2D symmetric feline main palm pad (metacarpal cushion) in normalized coordinates:
 * +Y in 2D maps to +Z (forward driving direction) after orientFlatGeometry().
 */
function createCatPalmShape(scale = 1): THREE.Shape {
  const s = scale;
  const shape = new THREE.Shape();
  // Start at top crown pointing forward (+Y)
  shape.moveTo(0, 0.14 * s);
  // Top-right arch down to plump right cheek
  shape.bezierCurveTo(0.25 * s, 0.14 * s, 0.54 * s, -0.06 * s, 0.56 * s, -0.34 * s);
  // Right cheek curving into bottom-right lobe
  shape.bezierCurveTo(0.58 * s, -0.60 * s, 0.44 * s, -0.80 * s, 0.26 * s, -0.80 * s);
  // Bottom-right lobe sweeping into iconic center feline dimple
  shape.bezierCurveTo(0.14 * s, -0.80 * s, 0.08 * s, -0.66 * s, 0, -0.66 * s);
  // Center dimple sweeping into bottom-left lobe
  shape.bezierCurveTo(-0.08 * s, -0.66 * s, -0.14 * s, -0.80 * s, -0.26 * s, -0.80 * s);
  // Bottom-left lobe curving up to plump left cheek
  shape.bezierCurveTo(-0.44 * s, -0.80 * s, -0.58 * s, -0.60 * s, -0.56 * s, -0.34 * s);
  // Left cheek back to top crown
  shape.bezierCurveTo(-0.54 * s, -0.06 * s, -0.25 * s, 0.14 * s, 0, 0.14 * s);
  return shape;
}

/**
 * 2D plump feline toe bean (slightly tapered rounded egg shape).
 */
function createToeBeanShape(rx = 1, ry = 1): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.0 * ry);
  shape.bezierCurveTo(0.56 * rx, 1.0 * ry, 0.94 * rx, 0.44 * ry, 0.90 * rx, -0.14 * ry);
  shape.bezierCurveTo(0.86 * rx, -0.70 * ry, 0.48 * rx, -1.0 * ry, 0, -1.0 * ry);
  shape.bezierCurveTo(-0.48 * rx, -1.0 * ry, -0.86 * rx, -0.70 * ry, -0.90 * rx, -0.14 * ry);
  shape.bezierCurveTo(-0.94 * rx, 0.44 * ry, -0.56 * rx, 1.0 * ry, 0, 1.0 * ry);
  return shape;
}

/**
 * 2D sleek forward-pointing speed chevron (`^`) embossed atop the main palm cushion.
 */
function createSpeedChevronShape(width: number, height: number, thickness: number): THREE.Shape {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(0, height * 0.5);
  shape.lineTo(hw, -height * 0.5);
  shape.lineTo(hw - thickness * 0.92, -height * 0.5);
  shape.lineTo(0, height * 0.5 - thickness * 1.15);
  shape.lineTo(-hw + thickness * 0.92, -height * 0.5);
  shape.lineTo(-hw, -height * 0.5);
  shape.closePath();
  return shape;
}

/**
 * Orients an extruded XY shape flat onto the XZ road plane so:
 * - Shape +Y points along +Z (forward driving direction)
 * - Extrusion +Z points along +Y (upward out of the road)
 * - Bottom sits flush at y = 0.
 */
function orientFlatGeometry(geo: THREE.ExtrudeGeometry): THREE.ExtrudeGeometry {
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createPawBoostPadSystem(): PawBoostPadSystem {
  const glowTex = createPawGlowTexture();

  // --- Shared Sculpted 3D Geometries (built once, reused across all 9 track pads) ---
  const palmBaseGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createCatPalmShape(1.13), {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.032,
      bevelSegments: 3,
      curveSegments: 16,
    })
  );

  const palmRimGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createCatPalmShape(1.03), {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.018,
      bevelSegments: 2,
      curveSegments: 16,
    })
  );

  const palmCushionGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createCatPalmShape(0.95), {
      depth: 0.075,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.045,
      bevelSegments: 4,
      curveSegments: 18,
    })
  );

  const toeBaseGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createToeBeanShape(1.16, 1.14), {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.024,
      bevelSize: 0.03,
      bevelSegments: 3,
      curveSegments: 14,
    })
  );

  const toeRimGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createToeBeanShape(1.05, 1.04), {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.016,
      bevelSegments: 2,
      curveSegments: 14,
    })
  );

  const toeCushionGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createToeBeanShape(0.96, 0.96), {
      depth: 0.07,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.042,
      bevelSegments: 4,
      curveSegments: 16,
    })
  );

  const chevronGeo = orientFlatGeometry(
    new THREE.ExtrudeGeometry(createSpeedChevronShape(0.54, 0.24, 0.105), {
      depth: 0.032,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 4,
    })
  );

  const haloGeo = new THREE.PlaneGeometry(2.55, 2.55);
  haloGeo.rotateX(-Math.PI / 2);

  const ringGeo = new THREE.RingGeometry(0.92, 1.04, 36);
  ringGeo.rotateX(-Math.PI / 2);

  // --- Shared PBR Materials (animated smoothly via emissiveIntensity with zero GC) ---
  // Dark metallic recessed housing frame (high contrast against both asphalt and wood ramps)
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x16192b,
    roughness: 0.28,
    metalness: 0.78,
    envMapIntensity: 1.35,
  });

  // Standard Turbo Paw Palette: vibrant neon pink pads with crisp glowing white outline & pink aura
  const stdRimMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe4f3,
    emissiveIntensity: 1.25,
    roughness: 0.16,
    metalness: 0.25,
  });
  const stdPalmMat = new THREE.MeshStandardMaterial({
    color: 0xf43f8e,
    emissive: 0xec4899,
    emissiveIntensity: 0.98,
    roughness: 0.14,
    metalness: 0.12,
    envMapIntensity: 1.45,
  });
  const stdOuterToeMat = new THREE.MeshStandardMaterial({
    color: 0xf472b6,
    emissive: 0xec4899,
    emissiveIntensity: 1.02,
    roughness: 0.14,
    metalness: 0.12,
    envMapIntensity: 1.45,
  });
  const stdInnerToeMat = new THREE.MeshStandardMaterial({
    color: 0xf9a8d4,
    emissive: 0xf472b6,
    emissiveIntensity: 1.12,
    roughness: 0.13,
    metalness: 0.12,
    envMapIntensity: 1.5,
  });
  const stdChevronBackMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.35,
    roughness: 0.1,
    metalness: 0.15,
  });
  const stdChevronFrontMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfdf2f8,
    emissiveIntensity: 1.42,
    roughness: 0.1,
    metalness: 0.15,
  });
  const stdGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xec4899,
    transparent: true,
    opacity: 0.64,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const stdRingMat = new THREE.MeshBasicMaterial({
    color: 0xf472b6,
    transparent: true,
    opacity: 0.56,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Launch Jump Super-Paw Palette: ultra-radiant hot-pink neon + crisp bright white outline!
  const launchRimMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.45,
    roughness: 0.14,
    metalness: 0.3,
  });
  const launchPalmMat = new THREE.MeshStandardMaterial({
    color: 0xff2d87,
    emissive: 0xdb2777,
    emissiveIntensity: 1.15,
    roughness: 0.12,
    metalness: 0.15,
    envMapIntensity: 1.55,
  });
  const launchOuterToeMat = new THREE.MeshStandardMaterial({
    color: 0xff5da2,
    emissive: 0xec4899,
    emissiveIntensity: 1.2,
    roughness: 0.12,
    metalness: 0.15,
    envMapIntensity: 1.55,
  });
  const launchInnerToeMat = new THREE.MeshStandardMaterial({
    color: 0xfbcfe8,
    emissive: 0xf472b6,
    emissiveIntensity: 1.28,
    roughness: 0.11,
    metalness: 0.15,
    envMapIntensity: 1.6,
  });
  const launchChevronMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 1.55,
    roughness: 0.1,
    metalness: 0.18,
  });
  const launchGlowMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xff2d87,
    transparent: true,
    opacity: 0.76,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const launchRingMat = new THREE.MeshBasicMaterial({
    color: 0xf9a8d4,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const animatedRings: AnimatedHaloEntry[] = [];
  let padCounter = 0;

  // Toe bean layout in normalized paw space (+Z = forward along racing line)
  const toeConfigs: Array<{
    x: number;
    z: number;
    rotY: number;
    sx: number;
    sz: number;
    inner: boolean;
  }> = [
    { x: -0.71, z: 0.17, rotY: -0.4, sx: 0.205, sz: 0.275, inner: false },
    { x: -0.265, z: 0.6, rotY: -0.13, sx: 0.215, sz: 0.295, inner: true },
    { x: 0.265, z: 0.6, rotY: 0.13, sx: 0.215, sz: 0.295, inner: true },
    { x: 0.71, z: 0.17, rotY: 0.4, sx: 0.205, sz: 0.275, inner: false },
  ];

  const buildPadMesh = (width: number, length: number, isLaunchPad: boolean): THREE.Group => {
    const group = new THREE.Group();
    const idx = padCounter++;

    // Keep cute, unmistakable cat-paw aspect ratio sized cleanly to the road & trigger zone
    const pawHalfX = isLaunchPad ? Math.min(width * 0.46, 5.8) : Math.min(width * 0.62, 3.85);
    const pawHalfZ = isLaunchPad ? Math.min(length * 0.5, 5.7) : Math.min(length * 0.43, 4.45);
    // Physical 3D relief height (tactile, chunky 3D beans visible from chase camera yet sleek to drive over)
    const heightScale = isLaunchPad ? 1.55 : 1.25;

    const rimMat = isLaunchPad ? launchRimMat : stdRimMat;
    const palmMat = isLaunchPad ? launchPalmMat : stdPalmMat;
    const outerToeMat = isLaunchPad ? launchOuterToeMat : stdOuterToeMat;
    const innerToeMat = isLaunchPad ? launchInnerToeMat : stdInnerToeMat;
    const chevBackMat = isLaunchPad ? launchChevronMat : stdChevronBackMat;
    const chevFrontMat = isLaunchPad ? launchChevronMat : stdChevronFrontMat;
    const glowMat = isLaunchPad ? launchGlowMat : stdGlowMat;
    const ringMat = isLaunchPad ? launchRingMat : stdRingMat;

    // Inner scaled paw rig so all normalized parts share exact proportions
    const pawRig = new THREE.Group();
    pawRig.scale.set(pawHalfX, heightScale, pawHalfZ);
    group.add(pawRig);

    // 1. Soft Neon Asphalt Glow Pool beneath the entire paw
    const glowPlane = new THREE.Mesh(haloGeo, glowMat);
    glowPlane.position.set(0, 0.012, 0.02);
    pawRig.add(glowPlane);

    // 2. Main Sculpted 3D Cat Palm (3-layer PBR stack: dark metallic frame + glowing rim + plump 3D cushion)
    const palmBase = new THREE.Mesh(palmBaseGeo, housingMat);
    palmBase.position.y = 0.008;
    palmBase.receiveShadow = true;
    pawRig.add(palmBase);

    const palmRim = new THREE.Mesh(palmRimGeo, rimMat);
    palmRim.position.y = 0.068;
    pawRig.add(palmRim);

    const palmCushion = new THREE.Mesh(palmCushionGeo, palmMat);
    palmCushion.position.y = 0.088;
    palmCushion.receiveShadow = true;
    pawRig.add(palmCushion);

    // 3. Two Embossed 3D Forward Speed Chevrons (`>>`) riding atop the main palm pad
    const chevBack = new THREE.Mesh(chevronGeo, chevBackMat);
    chevBack.position.set(0, 0.258, -0.48);
    pawRig.add(chevBack);

    const chevFront = new THREE.Mesh(chevronGeo, chevFrontMat);
    chevFront.position.set(0, 0.258, -0.18);
    pawRig.add(chevFront);

    // 4. Four Distinct Sculpted 3D Toe Beans fanned ahead (+Z)
    for (let i = 0; i < toeConfigs.length; i++) {
      const cfg = toeConfigs[i];
      const toeGroup = new THREE.Group();
      toeGroup.position.set(cfg.x, 0, cfg.z);
      toeGroup.rotation.y = cfg.rotY;
      toeGroup.scale.set(cfg.sx, 1, cfg.sz);

      const toeBase = new THREE.Mesh(toeBaseGeo, housingMat);
      toeBase.position.y = 0.008;
      toeBase.receiveShadow = true;
      toeGroup.add(toeBase);

      const toeRim = new THREE.Mesh(toeRimGeo, rimMat);
      toeRim.position.y = 0.064;
      toeGroup.add(toeRim);

      const toeCushion = new THREE.Mesh(toeCushionGeo, cfg.inner ? innerToeMat : outerToeMat);
      toeCushion.position.y = 0.084;
      toeCushion.receiveShadow = true;
      toeGroup.add(toeCushion);

      pawRig.add(toeGroup);
    }

    // 5. Rising Animated Holographic Energy Pulse Ring around the 3D Paw
    const pulseRing = new THREE.Mesh(ringGeo, ringMat);
    pulseRing.position.set(0, 0.22, 0.04);
    pawRig.add(pulseRing);
    animatedRings.push({
      mesh: pulseRing,
      baseY: 0.14,
      baseScale: 1.0,
      phase: idx * 0.72,
      isLaunch: isLaunchPad,
    });

    return group;
  };

  const update = (animTime: number): void => {
    // Traveling forward turbo energy wave: Palm -> Outer Toes -> Inner Front Toes -> Chevrons!
    const w = animTime * 5.2;
    const palmWave = 0.5 + 0.5 * Math.sin(w);
    const outerWave = 0.5 + 0.5 * Math.sin(w - 1.15);
    const innerWave = 0.5 + 0.5 * Math.sin(w - 2.15);
    const chevBackWave = 0.5 + 0.5 * Math.sin(w - 0.35);
    const chevFrontWave = 0.5 + 0.5 * Math.sin(w - 1.45);

    stdPalmMat.emissiveIntensity = 0.62 + palmWave * 0.78;
    stdOuterToeMat.emissiveIntensity = 0.65 + outerWave * 0.92;
    stdInnerToeMat.emissiveIntensity = 0.72 + innerWave * 1.05;
    stdRimMat.emissiveIntensity = 0.78 + outerWave * 0.65;
    stdChevronBackMat.emissiveIntensity = 0.75 + chevBackWave * 1.25;
    stdChevronFrontMat.emissiveIntensity = 0.75 + chevFrontWave * 1.35;
    stdGlowMat.opacity = 0.44 + palmWave * 0.24;

    launchPalmMat.emissiveIntensity = 0.75 + palmWave * 0.95;
    launchOuterToeMat.emissiveIntensity = 0.8 + outerWave * 1.05;
    launchInnerToeMat.emissiveIntensity = 0.85 + innerWave * 1.2;
    launchRimMat.emissiveIntensity = 0.95 + innerWave * 0.85;
    launchChevronMat.emissiveIntensity = 1.05 + chevFrontWave * 1.35;
    launchGlowMat.opacity = 0.56 + palmWave * 0.28;

    // Gentle rising energy wave ring over each paw pad (zero allocations)
    for (let i = 0; i < animatedRings.length; i++) {
      const entry = animatedRings[i];
      const cycle = ((animTime * (entry.isLaunch ? 1.45 : 1.15) + entry.phase) % 1 + 1) % 1;
      entry.mesh.position.y = entry.baseY + cycle * (entry.isLaunch ? 0.48 : 0.36);
      const sc = entry.baseScale * (0.88 + cycle * 0.28);
      entry.mesh.scale.set(sc, 1, sc);
    }
    const ringFade = 0.5 + 0.5 * Math.sin(animTime * 4.4);
    stdRingMat.opacity = 0.24 + ringFade * 0.34;
    launchRingMat.opacity = 0.32 + ringFade * 0.42;
  };

  const dispose = (): void => {
    glowTex.dispose();
    palmBaseGeo.dispose();
    palmRimGeo.dispose();
    palmCushionGeo.dispose();
    toeBaseGeo.dispose();
    toeRimGeo.dispose();
    toeCushionGeo.dispose();
    chevronGeo.dispose();
    haloGeo.dispose();
    ringGeo.dispose();

    housingMat.dispose();
    stdRimMat.dispose();
    stdPalmMat.dispose();
    stdOuterToeMat.dispose();
    stdInnerToeMat.dispose();
    stdChevronBackMat.dispose();
    stdChevronFrontMat.dispose();
    stdGlowMat.dispose();
    stdRingMat.dispose();
    launchRimMat.dispose();
    launchPalmMat.dispose();
    launchOuterToeMat.dispose();
    launchInnerToeMat.dispose();
    launchChevronMat.dispose();
    launchGlowMat.dispose();
    launchRingMat.dispose();
  };

  return {
    buildPadMesh,
    update,
    dispose,
  };
}
