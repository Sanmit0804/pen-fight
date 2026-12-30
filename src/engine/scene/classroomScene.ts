import * as THREE from 'three';
import type { DeskSpec } from '@/engine/physics/types';
import { createDeskTextures, createFloorTexture, type DeskTextureSet } from './textures';

export interface ClassroomEnvironment {
  group: THREE.Group;
  updateDesk: (desk: DeskSpec) => void;
  updateDust: (timeSec: number) => void;
  dispose: () => void;
}

/**
 * Builds the photorealistic Indian classroom environment around the playable wooden desk:
 * beveled worn plank desk, steel legs, under-desk shelf, wooden school benches,
 * terrazzo mosaic floor, far green classroom wall, window daylight & floating chalk motes.
 */
export function buildClassroomEnvironment(initialDesk: DeskSpec): ClassroomEnvironment {
  const group = new THREE.Group();
  const deskGroup = new THREE.Group();
  group.add(deskGroup);

  const staticDisposables: Array<{ dispose: () => void }> = [];
  let deskTextures: DeskTextureSet | null = null;
  let deskDisposables: Array<{ dispose: () => void }> = [];
  let currentDeskId: string | null = null;

  // Classroom terrazzo floor at y = initialDesk.floorY (-0.74m)
  const floorTex = createFloorTexture();
  const floorGeo = new THREE.PlaneGeometry(10, 10);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    roughness: 0.72,
    metalness: 0.04,
  });
  staticDisposables.push(floorTex, floorGeo, floorMat);
  const floorMesh = new THREE.Mesh(floorGeo, floorMat);
  floorMesh.rotation.x = -Math.PI * 0.5;
  floorMesh.position.y = initialDesk.floorY;
  floorMesh.receiveShadow = true;
  group.add(floorMesh);

  // Subtle green-painted distant school walls to frame classroom mood when orbiting
  const wallMat = new THREE.MeshStandardMaterial({
    color: '#c7ccb8',
    roughness: 0.92,
    metalness: 0.0,
  });
  const dadoMat = new THREE.MeshStandardMaterial({
    color: '#345242',
    roughness: 0.88,
    metalness: 0.0,
  });
  staticDisposables.push(wallMat, dadoMat);

  const backWallGeo = new THREE.PlaneGeometry(10, 3.6);
  staticDisposables.push(backWallGeo);
  const backWall = new THREE.Mesh(backWallGeo, wallMat);
  backWall.position.set(0, initialDesk.floorY + 1.8, -3.2);
  group.add(backWall);

  const dadoGeo = new THREE.PlaneGeometry(10, 1.15);
  staticDisposables.push(dadoGeo);
  const dado = new THREE.Mesh(dadoGeo, dadoMat);
  dado.position.set(0, initialDesk.floorY + 0.575, -3.18);
  group.add(dado);

  // Background silhouette neighbor school bench/desk behind ours for authentic classroom depth
  const farWoodMat = new THREE.MeshStandardMaterial({
    color: '#7a5233',
    roughness: 0.8,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#394347',
    metalness: 0.55,
    roughness: 0.52,
  });
  staticDisposables.push(farWoodMat, steelMat);

  const addSimpleBgDesk = (x: number, z: number) => {
    const bgGroup = new THREE.Group();
    const topGeo = new THREE.BoxGeometry(0.95, 0.032, 0.44);
    const legGeo = new THREE.BoxGeometry(0.032, 0.72, 0.032);
    staticDisposables.push(topGeo, legGeo);
    const top = new THREE.Mesh(topGeo, farWoodMat);
    top.position.y = -0.02;
    top.receiveShadow = true;
    bgGroup.add(top);

    for (const sx of [-0.42, 0.42]) {
      for (const sz of [-0.16, 0.16]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx, -0.38, sz);
        bgGroup.add(leg);
      }
    }
    bgGroup.position.set(x, 0, z);
    group.add(bgGroup);
  };
  addSimpleBgDesk(-1.45, -1.25);
  addSimpleBgDesk(1.45, -1.25);
  addSimpleBgDesk(0, -1.48);

  // Warm classroom lighting setup
  const hemiLight = new THREE.HemisphereLight('#fff4dc', '#6c665a', 0.92);
  group.add(hemiLight);

  // Soft window daylight casting crisp pen shadows on scratched wood
  const keyLight = new THREE.DirectionalLight('#fff2d6', 1.65);
  keyLight.position.set(-1.35, 2.25, 1.05);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.4;
  keyLight.shadow.camera.far = 5.5;
  keyLight.shadow.camera.left = -1.1;
  keyLight.shadow.camera.right = 1.1;
  keyLight.shadow.camera.top = 0.95;
  keyLight.shadow.camera.bottom = -0.95;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.008;
  keyLight.shadow.radius = 2.6;
  group.add(keyLight);

  // Subtle cool rim fill so chrome clips & P-Vector stainless barrel glint realistically
  const rimLight = new THREE.DirectionalLight('#cfe0f5', 0.65);
  rimLight.position.set(1.5, 1.1, -1.1);
  group.add(rimLight);

  // Subtle floating chalk-dust motes drifting slowly in window light
  const moteCount = 65;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  for (let i = 0; i < moteCount; i++) {
    motePositions[i * 3] = (Math.random() - 0.5) * 2.2;
    motePositions[i * 3 + 1] = 0.08 + Math.random() * 0.72;
    motePositions[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
    moteSeeds[i] = Math.random() * Math.PI * 2;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    color: '#f7f1e3',
    size: 0.009,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  staticDisposables.push(moteGeo, moteMat);
  const dustPoints = new THREE.Points(moteGeo, moteMat);
  group.add(dustPoints);

  function clearDeskMeshes() {
    while (deskGroup.children.length > 0) {
      deskGroup.remove(deskGroup.children[0]!);
    }
    for (const d of deskDisposables) {
      d.dispose();
    }
    deskDisposables = [];
    deskTextures?.dispose();
    deskTextures = null;
  }

  function updateDesk(desk: DeskSpec) {
    if (currentDeskId === desk.id) return;
    currentDeskId = desk.id;
    clearDeskMeshes();

    const isParty = desk.id === 'party' || desk.id === 'grand';
    deskTextures = createDeskTextures(isParty);

    // Widen shadow frustum slightly when switching to the Grand 7–10P desk
    const shX = desk.id === 'grand' ? 1.3 : 1.1;
    const shY = desk.id === 'grand' ? 1.05 : 0.95;
    keyLight.shadow.camera.left = -shX;
    keyLight.shadow.camera.right = shX;
    keyLight.shadow.camera.top = shY;
    keyLight.shadow.camera.bottom = -shY;
    keyLight.shadow.camera.updateProjectionMatrix();

    const sideWoodMat = new THREE.MeshStandardMaterial({
      color: '#6d4728',
      roughness: 0.78,
      metalness: 0.02,
    });
    const topWoodMat = new THREE.MeshStandardMaterial({
      map: deskTextures.map,
      roughnessMap: deskTextures.roughnessMap,
      bumpMap: deskTextures.bumpMap,
      bumpScale: 0.0035,
      roughness: 0.78,
      metalness: 0.03,
    });
    deskDisposables.push(sideWoodMat, topWoodMat);

    // Slight visual chamfer bevel around wooden slab top so overhanging edges look real
    const topGeo = new THREE.BoxGeometry(desk.width, desk.thickness, desk.depth);
    deskDisposables.push(topGeo);

    // Materials ordered: +X, -X, +Y (top worn plank!), -Y, +Z, -Z
    const plankMaterials = [
      sideWoodMat,
      sideWoodMat,
      topWoodMat,
      sideWoodMat,
      sideWoodMat,
      sideWoodMat,
    ];
    const plankMesh = new THREE.Mesh(topGeo, plankMaterials);
    plankMesh.position.y = -desk.thickness * 0.5;
    plankMesh.receiveShadow = true;
    plankMesh.castShadow = true;
    deskGroup.add(plankMesh);

    // Subtle wooden edge highlight trim strip around top perimeter to read edges crisply
    const trimGeo = new THREE.EdgesGeometry(topGeo);
    const trimMat = new THREE.LineBasicMaterial({
      color: '#462a14',
      transparent: true,
      opacity: 0.5,
    });
    deskDisposables.push(trimGeo, trimMat);
    const trimLines = new THREE.LineSegments(trimGeo, trimMat);
    trimLines.position.copy(plankMesh.position);
    deskGroup.add(trimLines);

    // Under-desk wooden cubby apron box (authentic Indian school desk!)
    const apronH = 0.095;
    const apronGeo = new THREE.BoxGeometry(desk.width - 0.07, apronH, desk.depth - 0.09);
    const apronMat = new THREE.MeshStandardMaterial({
      color: '#5a3a21',
      roughness: 0.84,
    });
    deskDisposables.push(apronGeo, apronMat);
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -desk.thickness - apronH * 0.5;
    apron.castShadow = true;
    apron.receiveShadow = true;
    deskGroup.add(apron);

    // Painted tubular steel legs
    const legHeight = Math.abs(desk.floorY) - desk.thickness;
    const legGeo = new THREE.CylinderGeometry(0.017, 0.016, legHeight, 10);
    const footGeo = new THREE.CylinderGeometry(0.021, 0.023, 0.02, 10);
    deskDisposables.push(legGeo, footGeo);

    const lx = desk.width * 0.5 - 0.055;
    const lz = desk.depth * 0.5 - 0.065;
    for (const sx of [-lx, lx]) {
      for (const sz of [-lz, lz]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx, -desk.thickness - legHeight * 0.5, sz);
        leg.castShadow = true;
        deskGroup.add(leg);

        const rubberFoot = new THREE.Mesh(footGeo, steelMat);
        rubberFoot.position.set(sx, desk.floorY + 0.01, sz);
        deskGroup.add(rubberFoot);
      }
    }

    // Wooden student bench seat on near side (classic school bench combo)
    const benchGeo = new THREE.BoxGeometry(desk.width * 0.96, 0.028, 0.23);
    deskDisposables.push(benchGeo);
    const benchSeat = new THREE.Mesh(benchGeo, sideWoodMat);
    benchSeat.position.set(0, -0.32, desk.depth * 0.5 + 0.24);
    benchSeat.receiveShadow = true;
    benchSeat.castShadow = true;
    deskGroup.add(benchSeat);

    // Subtle school chalk/pencil resting far off-desk edge? No — keep play surface visually pure!
  }

  updateDesk(initialDesk);

  function updateDust(timeSec: number) {
    const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < moteCount; i++) {
      const seed = moteSeeds[i]!;
      const yBase = posAttr.getY(i);
      posAttr.setX(i, posAttr.getX(i) + Math.sin(timeSec * 0.22 + seed) * 0.00018);
      posAttr.setY(i, yBase > 0.8 ? 0.08 : yBase + 0.00012);
    }
    posAttr.needsUpdate = true;
  }

  function dispose() {
    clearDeskMeshes();
    for (const d of staticDisposables) {
      d.dispose();
    }
  }

  return { group, updateDesk, updateDust, dispose };
}
