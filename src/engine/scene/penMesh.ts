import * as THREE from 'three';
import type { PenDefinition } from '@/data/pens';
import { getPenPartMetrics } from '@/engine/physics/penGeometry';
import { createPenBarrelTexture } from './textures';

/**
 * Create a chamfered equilateral triangular prism geometry aligned identically to Rapier3D:
 * local axis along Z, flat face facing straight down (-Y).
 */
function createTriangularPrismGeometry(
  length: number,
  circumRadius: number,
  chamferDeg = 10,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const baseAnglesDeg = [90, 210, 330];
  const pts: Array<[number, number]> = [];
  const scale = 0.985;

  for (const baseDeg of baseAnglesDeg) {
    for (const delta of [-chamferDeg, chamferDeg]) {
      const rad = ((baseDeg + delta) * Math.PI) / 180;
      pts.push([Math.cos(rad) * circumRadius * scale, Math.sin(rad) * circumRadius * scale]);
    }
  }

  shape.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i]![0], pts[i]![1]);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.0007,
    bevelSize: 0.0003,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  return geo;
}

export interface BuiltPenMesh {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  dispose: () => void;
}

const textureLoader = new THREE.TextureLoader();

/**
 * Build a sleek, realistic capped 3D school pen matched 1:1 to its compound physics collider
 * using `getPenPartMetrics(pen)` as the single source of truth.
 * Local orientation: -Z = sealed tapered tail plug, +Z = cap with pocket clip, +Y = clip side.
 */
export function buildPenMesh(pen: PenDefinition, seatIndex: number): BuiltPenMesh {
  const group = new THREE.Group();
  group.name = `pen-${seatIndex}-${pen.id}`;
  group.userData.seatIndex = seatIndex;

  const m = getPenPartMetrics(pen);
  const v = pen.visual;
  const disposables: Array<{ dispose: () => void }> = [];

  const barrelTex = createPenBarrelTexture(pen);
  disposables.push(barrelTex);

  const isTranslucent = Boolean(v.translucentBarrel && v.barrelOpacity && v.barrelOpacity < 0.99);

  const barrelMat = new THREE.MeshStandardMaterial({
    map: barrelTex,
    color: 0xffffff,
    metalness: v.barrelMetalness,
    roughness: v.barrelRoughness,
    transparent: isTranslucent,
    opacity: isTranslucent ? (v.barrelOpacity ?? 0.84) : 1.0,
  });
  disposables.push(barrelMat);

  if (v.photoTextureUrl) {
    textureLoader.load(
      v.photoTextureUrl,
      (loaded) => {
        loaded.colorSpace = THREE.SRGBColorSpace;
        barrelMat.map = loaded;
        barrelMat.needsUpdate = true;
        disposables.push(loaded);
      },
      undefined,
      () => {},
    );
  }

  // 1. Sleek Main Barrel
  const barrelGeo = m.isTriangular
    ? createTriangularPrismGeometry(m.barrelLen, m.barrelRadius, 10)
    : new THREE.CylinderGeometry(m.barrelRadius, m.barrelRadius * 0.99, m.barrelLen, 28);
  if (!m.isTriangular) barrelGeo.rotateX(Math.PI * 0.5);
  disposables.push(barrelGeo);

  const barrelMesh = new THREE.Mesh(barrelGeo, barrelMat);
  barrelMesh.position.z = m.barrelCenterZ;
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  group.add(barrelMesh);

  // Inner ink refill tube visible inside translucent barrels (Writo-Meter / C-Gripper / L-Ocean)
  if (isTranslucent) {
    const refillGeo = new THREE.CylinderGeometry(
      pen.physics.radius * 0.30,
      pen.physics.radius * 0.30,
      m.barrelLen * 0.92,
      10,
    );
    refillGeo.rotateX(Math.PI * 0.5);
    const refillMat = new THREE.MeshStandardMaterial({
      color: v.inkColor,
      metalness: 0.05,
      roughness: 0.35,
    });
    disposables.push(refillGeo, refillMat);
    const refillMesh = new THREE.Mesh(refillGeo, refillMat);
    refillMesh.position.z = m.barrelCenterZ;
    group.add(refillMesh);
  }

  // 2. Flush flat closed rear end plug at -Z (exact same radius as barrel — NO cone, NO flare!)
  const tailMat = new THREE.MeshStandardMaterial({
    color: v.tailColor,
    metalness: v.barrelMetalness > 0.7 ? 0.85 : 0.08,
    roughness: v.barrelMetalness > 0.7 ? 0.25 : 0.28,
  });
  disposables.push(tailMat);

  if (m.isTriangular) {
    const tailGeo = createTriangularPrismGeometry(m.tailLen, m.barrelRadius, 10);
    disposables.push(tailGeo);
    const tailMesh = new THREE.Mesh(tailGeo, tailMat);
    tailMesh.position.z = m.tailCenterZ;
    tailMesh.castShadow = true;
    group.add(tailMesh);
  } else {
    const tailGeo = new THREE.CylinderGeometry(m.barrelRadius, m.barrelRadius, m.tailLen, 28);
    tailGeo.rotateX(Math.PI * 0.5);
    disposables.push(tailGeo);
    const tailMesh = new THREE.Mesh(tailGeo, tailMat);
    tailMesh.position.z = m.tailCenterZ;
    tailMesh.castShadow = true;
    tailMesh.receiveShadow = true;
    group.add(tailMesh);
  }

  // 3. Rubberized Grip Sleeve + Subtle Ribs (exact match to grip collider)
  if (m.gripLen > 0.002) {
    const gripGeo = m.isTriangular
      ? createTriangularPrismGeometry(m.gripLen, m.gripRadius, 11)
      : new THREE.CylinderGeometry(m.gripRadius, m.gripRadius * 0.99, m.gripLen, 24);
    if (!m.isTriangular) gripGeo.rotateX(Math.PI * 0.5);
    const gripMat = new THREE.MeshStandardMaterial({
      color: v.gripColor,
      metalness: 0.04,
      roughness: v.gripRoughness,
    });
    disposables.push(gripGeo, gripMat);

    const gripMesh = new THREE.Mesh(gripGeo, gripMat);
    gripMesh.position.z = m.gripCenterZ;
    gripMesh.castShadow = true;
    gripMesh.receiveShadow = true;
    group.add(gripMesh);

    if (!m.isTriangular) {
      for (let i = 0; i < 4; i++) {
        const ringGeo = new THREE.TorusGeometry(
          m.gripRadius * 0.995,
          pen.physics.radius * 0.055,
          8,
          20,
        );
        disposables.push(ringGeo);
        const ring = new THREE.Mesh(ringGeo, gripMat);
        ring.position.z = m.gripCenterZ + m.gripLen * (-0.32 + i * 0.21);
        group.add(ring);
      }
    }
  }

  // 4. Fine Metallic Accent Collar Ring between barrel & cap
  const collarMat = new THREE.MeshStandardMaterial({
    color: v.accentColor,
    metalness: 0.78,
    roughness: 0.24,
  });
  const collarGeo = new THREE.CylinderGeometry(
    m.collarRadius,
    m.collarRadius * 0.99,
    m.collarLen,
    m.isTriangular ? 6 : 24,
  );
  collarGeo.rotateX(Math.PI * 0.5);
  disposables.push(collarMat, collarGeo);
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.position.z = m.collarCenterZ;
  collarMesh.castShadow = true;
  group.add(collarMesh);

  // 5. Sleek Pen Cap (+Z section)
  const capGeo = m.isTriangular
    ? createTriangularPrismGeometry(m.capLen, m.capRadius, 10)
    : new THREE.CylinderGeometry(m.capRadius * 0.985, m.capRadius, m.capLen, 28);
  if (!m.isTriangular) capGeo.rotateX(Math.PI * 0.5);
  const capMat = new THREE.MeshStandardMaterial({
    color: v.capColor,
    metalness: v.capMetalness,
    roughness: v.capRoughness,
  });
  disposables.push(capGeo, capMat);
  const capMesh = new THREE.Mesh(capGeo, capMat);
  capMesh.position.z = m.capCenterZ;
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  group.add(capMesh);

  // 6. Flush Cap Top End (+Z extreme — straight flat cap finial, NO taper/cone)
  const buttonGeo = new THREE.CylinderGeometry(
    m.capRadius * 0.98,
    m.capRadius * 0.98,
    m.buttonLen,
    m.isTriangular ? 6 : 24,
  );
  buttonGeo.rotateX(Math.PI * 0.5);
  disposables.push(buttonGeo);
  const buttonMesh = new THREE.Mesh(buttonGeo, collarMat);
  buttonMesh.position.z = m.buttonCenterZ;
  buttonMesh.castShadow = true;
  group.add(buttonMesh);

  // 7. Physically matched 3-piece Pocket Clip (+Y on cap: mount heel, slim clip bar, catch lip)
  const clipMat = new THREE.MeshStandardMaterial({
    color: v.clipColor,
    metalness: v.clipMetalness,
    roughness: v.clipMetalness > 0.5 ? 0.18 : 0.30,
  });
  const clipMountGeo = new THREE.BoxGeometry(m.clipBarWidth, m.clipMountHeight, m.clipMountLen);
  const clipBarGeo = new THREE.BoxGeometry(m.clipBarWidth, m.clipBarThickness, m.clipBarLen);
  const clipLipGeo = new THREE.BoxGeometry(m.clipBarWidth * 1.06, m.clipLipHeight, m.clipLipLen);
  disposables.push(clipMat, clipMountGeo, clipBarGeo, clipLipGeo);

  const clipMount = new THREE.Mesh(clipMountGeo, clipMat);
  clipMount.position.set(0, m.clipMountCenterY, m.clipMountCenterZ);
  clipMount.castShadow = true;
  group.add(clipMount);

  const clipBar = new THREE.Mesh(clipBarGeo, clipMat);
  clipBar.position.set(0, m.clipBarCenterY, m.clipBarCenterZ);
  clipBar.castShadow = true;
  group.add(clipBar);

  const clipLip = new THREE.Mesh(clipLipGeo, clipMat);
  clipLip.position.set(0, m.clipLipCenterY, m.clipLipCenterZ);
  clipLip.castShadow = true;
  group.add(clipLip);

  // Generous invisible touch/pointer hitbox so sleek realistic slim pens stay easy to flick on phones
  const hitGeo = new THREE.CylinderGeometry(
    pen.physics.radius * 3.8,
    pen.physics.radius * 3.8,
    m.totalLength * 1.18,
    12,
  );
  hitGeo.rotateX(Math.PI * 0.5);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  disposables.push(hitGeo, hitMat);
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.userData.seatIndex = seatIndex;
  hitMesh.userData.isPenHitbox = true;
  group.add(hitMesh);

  return {
    group,
    hitMesh,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
