import * as THREE from 'three';
import type { ArenaId, DeskSpec } from '@/engine/physics/types';
import { createArenaDeskTextures, createFloorTexture, type DeskTextureSet } from './textures';

export interface ClassroomEnvironment {
  /** Level static classroom (floor, walls, neighbor desks, lighting, dust motes) */
  group: THREE.Group;
  /** Playable surface pivot group — tilts cleanly around Z for 'tilted-desk' arena */
  playSurfaceGroup: THREE.Group;
  updateDesk: (desk: DeskSpec) => void;
  updateDust: (timeSec: number) => void;
  dispose: () => void;
}

/**
 * Builds the photorealistic Indian classroom environment around the playable surface:
 * supports Classic Wood, Smooth Glass Table, Rough Bench, Notebook Paper, and Tilted Desk
 * (with subtle left-leg wedge shims and readable incline against level walls/floor).
 */
export function buildClassroomEnvironment(initialDesk: DeskSpec): ClassroomEnvironment {
  const group = new THREE.Group();
  const playSurfaceGroup = new THREE.Group();
  const deskGroup = new THREE.Group();
  playSurfaceGroup.add(deskGroup);
  group.add(playSurfaceGroup);

  const staticDisposables: Array<{ dispose: () => void }> = [];
  let deskTextures: DeskTextureSet | null = null;
  let deskDisposables: Array<{ dispose: () => void }> = [];
  let currentDeskKey: string | null = null;

  // Classroom terrazzo floor at y = initialDesk.floorY (-0.74m) — always level!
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

  // Distant green-painted school walls (level horizon reference for Tilted Desk!)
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

  // Background silhouette neighbor school desks for classroom depth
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

  // Soft window daylight casting crisp pen shadows on surface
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

  // Subtle cool rim fill so chrome clips & glass tabletop glint crisply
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
    const arenaId: ArenaId = desk.arenaId ?? 'classic-wood';
    const key = `${desk.id}:${arenaId}:${desk.tiltDeg ?? 0}`;
    if (currentDeskKey === key) return;
    currentDeskKey = key;
    clearDeskMeshes();

    // Tilt the playable group slightly so right side drops visibly lower against level walls/floor
    const tiltRad = THREE.MathUtils.degToRad(desk.tiltDeg ?? 0);
    playSurfaceGroup.rotation.set(0, 0, -tiltRad);

    const isParty = desk.id === 'party' || desk.id === 'grand';
    deskTextures = createArenaDeskTextures(arenaId, isParty);

    // Widen shadow frustum slightly when switching to the Grand 7–10P desk
    const shX = desk.id === 'grand' ? 1.3 : 1.1;
    const shY = desk.id === 'grand' ? 1.05 : 0.95;
    keyLight.shadow.camera.left = -shX;
    keyLight.shadow.camera.right = shX;
    keyLight.shadow.camera.top = shY;
    keyLight.shadow.camera.bottom = -shY;
    keyLight.shadow.camera.updateProjectionMatrix();

    // Tune key/rim light mood subtly per arena
    if (arenaId === 'glass-table') {
      rimLight.intensity = 1.05;
      keyLight.intensity = 1.78;
    } else if (arenaId === 'rough-bench') {
      rimLight.intensity = 0.5;
      keyLight.intensity = 1.5;
    } else {
      rimLight.intensity = 0.65;
      keyLight.intensity = 1.65;
    }

    const sideColor =
      arenaId === 'glass-table'
        ? '#7fb6be'
        : arenaId === 'rough-bench'
          ? '#432d1c'
          : '#6d4728';

    const topGeo = new THREE.BoxGeometry(desk.width, desk.thickness, desk.depth);
    deskDisposables.push(topGeo);

    let sideMat: THREE.Material;
    let topMat: THREE.Material;

    if (arenaId === 'glass-table') {
      sideMat = new THREE.MeshPhysicalMaterial({
        color: sideColor,
        roughness: 0.14,
        metalness: 0.08,
        transparent: true,
        opacity: 0.72,
      });
      topMat = new THREE.MeshPhysicalMaterial({
        map: deskTextures.map,
        roughnessMap: deskTextures.roughnessMap,
        bumpMap: deskTextures.bumpMap,
        bumpScale: 0.0004,
        roughness: 0.11,
        metalness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        transparent: true,
        opacity: 0.84,
      });
    } else {
      sideMat = new THREE.MeshStandardMaterial({
        color: sideColor,
        roughness: arenaId === 'rough-bench' ? 0.94 : 0.78,
        metalness: 0.02,
      });
      topMat = new THREE.MeshStandardMaterial({
        map: deskTextures.map,
        roughnessMap: deskTextures.roughnessMap,
        bumpMap: deskTextures.bumpMap,
        bumpScale:
          arenaId === 'rough-bench'
            ? 0.0085
            : arenaId === 'notebook-paper'
              ? 0.0018
              : 0.0035,
        roughness:
          arenaId === 'rough-bench'
            ? 0.94
            : arenaId === 'notebook-paper'
              ? 0.91
              : 0.78,
        metalness: 0.03,
      });
    }
    deskDisposables.push(sideMat, topMat);

    // Materials ordered: +X, -X, +Y (top arena surface!), -Y, +Z, -Z
    const plankMaterials = [sideMat, sideMat, topMat, sideMat, sideMat, sideMat];
    const plankMesh = new THREE.Mesh(topGeo, plankMaterials);
    plankMesh.position.y = -desk.thickness * 0.5;
    plankMesh.receiveShadow = true;
    plankMesh.castShadow = true;
    deskGroup.add(plankMesh);

    // Edge highlight trim strip so desk drop-off boundaries read crisply
    const trimGeo = new THREE.EdgesGeometry(topGeo);
    const trimMat = new THREE.LineBasicMaterial({
      color: arenaId === 'glass-table' ? '#e7f9fb' : '#462a14',
      transparent: true,
      opacity: arenaId === 'glass-table' ? 0.85 : 0.52,
    });
    deskDisposables.push(trimGeo, trimMat);
    const trimLines = new THREE.LineSegments(trimGeo, trimMat);
    trimLines.position.copy(plankMesh.position);
    deskGroup.add(trimLines);

    // Under-desk support frame: steel crossbars for glass table, classic wooden apron for others
    if (arenaId === 'glass-table') {
      const frameMat = new THREE.MeshStandardMaterial({
        color: '#4e5d66',
        metalness: 0.72,
        roughness: 0.34,
      });
      const railGeoLong = new THREE.BoxGeometry(desk.width - 0.12, 0.022, 0.022);
      const railGeoCross = new THREE.BoxGeometry(0.022, 0.022, desk.depth - 0.12);
      deskDisposables.push(frameMat, railGeoLong, railGeoCross);
      for (const sz of [-(desk.depth * 0.5 - 0.08), desk.depth * 0.5 - 0.08]) {
        const rail = new THREE.Mesh(railGeoLong, frameMat);
        rail.position.set(0, -desk.thickness - 0.011, sz);
        deskGroup.add(rail);
      }
      for (const sx of [-(desk.width * 0.5 - 0.08), 0, desk.width * 0.5 - 0.08]) {
        const cross = new THREE.Mesh(railGeoCross, frameMat);
        cross.position.set(sx, -desk.thickness - 0.011, 0);
        deskGroup.add(cross);
      }
    } else {
      const apronH = 0.095;
      const apronGeo = new THREE.BoxGeometry(desk.width - 0.07, apronH, desk.depth - 0.09);
      const apronMat = new THREE.MeshStandardMaterial({
        color: arenaId === 'rough-bench' ? '#3d2818' : '#5a3a21',
        roughness: 0.86,
      });
      deskDisposables.push(apronGeo, apronMat);
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.position.y = -desk.thickness - apronH * 0.5;
      apron.castShadow = true;
      apron.receiveShadow = true;
      deskGroup.add(apron);
    }

    // Subtle raised open-notebook paper border rim (purely visual at 1.2mm thickness so physics stays flat)
    if (arenaId === 'notebook-paper') {
      const padX = desk.width * 0.045;
      const padZ = desk.depth * 0.055;
      const tmpPageBox = new THREE.BoxGeometry(desk.width - padX * 2, 0.002, desk.depth - padZ * 2);
      const edgeGeo = new THREE.EdgesGeometry(tmpPageBox);
      tmpPageBox.dispose();
      const edgeMat = new THREE.LineBasicMaterial({
        color: '#c9bfaa',
        transparent: true,
        opacity: 0.75,
      });
      deskDisposables.push(edgeGeo, edgeMat);
      const pageEdge = new THREE.LineSegments(edgeGeo, edgeMat);
      pageEdge.position.y = 0.0008;
      deskGroup.add(pageEdge);
    }

    // Tubular steel legs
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

    // Visual wooden wedge shims beneath the raised left side of the Tilted Desk
    if (arenaId === 'tilted-desk' && tiltRad > 0.001) {
      const wedgeMat = new THREE.MeshStandardMaterial({
        color: '#d9b97e',
        roughness: 0.76,
      });
      const wedgeGeo = new THREE.BoxGeometry(0.095, 0.068, 0.075);
      deskDisposables.push(wedgeMat, wedgeGeo);
      for (const sz of [-lz, lz]) {
        const wedge = new THREE.Mesh(wedgeGeo, wedgeMat);
        wedge.position.set(-lx, desk.floorY - 0.026, sz);
        wedge.rotation.z = tiltRad;
        wedge.castShadow = true;
        wedge.receiveShadow = true;
        deskGroup.add(wedge);
      }

      // Subtle side slope bar along front apron so inclination is clear from 3/4 view
      const stripGeo = new THREE.BoxGeometry(desk.width * 0.88, 0.007, 0.006);
      const stripMat = new THREE.MeshBasicMaterial({
        color: '#f5e8c2',
        transparent: true,
        opacity: 0.65,
      });
      deskDisposables.push(stripGeo, stripMat);
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(0, -desk.thickness * 0.5, desk.depth * 0.5 + 0.004);
      deskGroup.add(strip);
    }

    // Classic student bench seat on near side (skip for glass table to highlight clean modern surface)
    if (arenaId !== 'glass-table') {
      const benchGeo = new THREE.BoxGeometry(desk.width * 0.96, 0.028, 0.23);
      deskDisposables.push(benchGeo);
      const benchSeat = new THREE.Mesh(benchGeo, sideMat);
      benchSeat.position.set(0, -0.32, desk.depth * 0.5 + 0.24);
      benchSeat.receiveShadow = true;
      benchSeat.castShadow = true;
      deskGroup.add(benchSeat);
    }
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

  return { group, playSurfaceGroup, updateDesk, updateDust, dispose };
}
