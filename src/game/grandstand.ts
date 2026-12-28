import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

/** Arquibancada de concreto com assentos e cobertura, usada nas duas pistas. */
export function createGrandstandBuilder(groundGroup: THREE.Group, textures: ProceduralTextureSet, isSoftwareGl: boolean) {
  const standMat = new THREE.MeshStandardMaterial({
    map: textures.grandstandConcrete,
    bumpMap: textures.grandstandConcreteBump,
    bumpScale: 0.16,
    roughnessMap: textures.grandstandConcreteRoughness,
    color: 0xe6e2d9,
    roughness: 0.92,
    metalness: 0.04,
  });
  const seatsMat = new THREE.MeshStandardMaterial({
    map: textures.grandstandSeats,
    bumpMap: textures.grandstandSeatsBump,
    bumpScale: 0.1,
    roughness: 0.48,
    metalness: 0.1,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: textures.grandstandRoof,
    bumpMap: textures.grandstandRoofBump,
    bumpScale: 0.14,
    roughnessMap: textures.grandstandRoofRoughness,
    color: 0xf4f6fa,
    roughness: 0.72,
    metalness: 0.62,
    envMapIntensity: 1.38,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 1.3,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.42,
    metalness: 0.22,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.34,
    metalness: 0.52,
  });

  return (x: number, z: number, rotY: number, length = 22) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    groundGroup.add(g);

    // Solid poured-concrete ground plinth anchored below grass (-0.3m)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(length + 1.0, 0.55, 7.6), standMat);
    plinth.position.set(0, -0.05, -2.1);
    plinth.receiveShadow = true;
    g.add(plinth);

    // 3 stepped concrete tiers topped with painted stadium seating rows
    for (let tier = 0; tier < 3; tier++) {
      const h = 1.15 + tier * 1.12;
      const step = new THREE.Mesh(new THREE.BoxGeometry(length, h, 2.2), standMat);
      step.position.set(0, h * 0.5, -tier * 2.1);
      step.castShadow = !isSoftwareGl;
      step.receiveShadow = true;
      g.add(step);

      // Molded stadium seating overlay facing track (+Z) and seated atop each concrete step
      const seatTop = new THREE.Mesh(new THREE.BoxGeometry(length - 0.5, 0.24, 1.92), seatsMat);
      seatTop.position.set(0, h + 0.1, -tier * 2.1 - 0.08);
      seatTop.receiveShadow = true;
      g.add(seatTop);
    }

    // Architectural cast-concrete back wall connecting ground solidly into the rear roof edge
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(length, 6.25, 0.48), standMat);
    backWall.position.set(0, 2.95, -5.22);
    backWall.castShadow = !isSoftwareGl;
    backWall.receiveShadow = true;
    g.add(backWall);

    // Side concrete safety walls + brushed steel structural columns & rafters
    [-1, 1].forEach((side) => {
      const sx = side * (length * 0.5 - 0.24);
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.48, 3.85, 6.6), standMat);
      sideWall.position.set(sx, 1.72, -2.1);
      sideWall.castShadow = !isSoftwareGl;
      sideWall.receiveShadow = true;
      g.add(sideWall);

      const frontPillar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.7, 0.4), steelMat);
      frontPillar.position.set(side * (length * 0.5 - 0.36), 3.18, 0.92);
      frontPillar.castShadow = !isSoftwareGl;
      g.add(frontPillar);

      const backPillar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 6.15, 0.4), steelMat);
      backPillar.position.set(side * (length * 0.5 - 0.36), 2.88, -5.06);
      g.add(backPillar);

      const rafter = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.36, 7.2), steelMat);
      rafter.position.set(side * (length * 0.5 - 0.36), 6.1, -2.05);
      rafter.rotation.x = -0.08;
      g.add(rafter);
    });

    // Intermediate rear columns + roof rafters for wide championship structural rigidity
    const quarterX = length * 0.25;
    [-quarterX, 0, quarterX].forEach((px) => {
      const mp = new THREE.Mesh(new THREE.BoxGeometry(0.32, 6.12, 0.32), steelMat);
      mp.position.set(px, 2.86, -5.06);
      g.add(mp);
      const mr = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 7.2), steelMat);
      mr.position.set(px, 6.1, -2.05);
      mr.rotation.x = -0.08;
      g.add(mr);
    });

    // Concrete front parapet topped with championship red + gold trim rail
    const frontConcreteWall = new THREE.Mesh(new THREE.BoxGeometry(length, 0.85, 0.34), standMat);
    frontConcreteWall.position.set(0, 1.28, 1.0);
    frontConcreteWall.receiveShadow = true;
    g.add(frontConcreteWall);

    const frontRail = new THREE.Mesh(new THREE.BoxGeometry(length + 0.08, 0.36, 0.36), trimMat);
    frontRail.position.set(0, 1.84, 1.0);
    g.add(frontRail);

    // Pitched corrugated metallic canopy roof seated solidly on all pillars & rafters
    const roof = new THREE.Mesh(new THREE.BoxGeometry(length + 1.6, 0.46, 7.9), roofMat);
    roof.position.set(0, 6.32, -2.05);
    roof.rotation.x = -0.08;
    roof.castShadow = !isSoftwareGl;
    roof.receiveShadow = true;
    g.add(roof);

    // Championship red fascia & gold accent bar along the front roof edge
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(length + 1.64, 0.54, 0.24), trimMat);
    fascia.position.set(0, 6.62, 1.84);
    g.add(fascia);
    const goldAccent = new THREE.Mesh(new THREE.BoxGeometry(length + 1.66, 0.14, 0.26), goldTrimMat);
    goldAccent.position.set(0, 6.3, 1.85);
    g.add(goldAccent);
  };
}
