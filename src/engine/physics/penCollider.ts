import RAPIER from '@dimforge/rapier3d-compat';
import type { PenDefinition } from '@/data/pens';
import { getPenPartMetrics, getPenRestYForRoll } from './penGeometry';
import type { PenPartKind } from './types';

/** Quaternion rotating local Y axis onto local Z axis (+90° around X) */
const Y_TO_Z_QUAT = {
  x: Math.SQRT1_2,
  y: 0,
  z: 0,
  w: Math.SQRT1_2,
};

/**
 * Generate vertices for a chamfered equilateral triangular prism lying along local Z
 * with a flat face oriented cleanly straight down (-Y) so Tri-Max settles flat immediately.
 */
export function buildTriangularPrismVertices(
  length: number,
  circumRadius: number,
  chamferDeg = 10,
): Float32Array {
  const halfLen = length * 0.5;
  const baseAnglesDeg = [90, 210, 330]; // flat bottom face lies at y = -circumRadius * 0.5
  const profile: Array<[number, number]> = [];
  const scale = 0.985;

  for (const baseDeg of baseAnglesDeg) {
    for (const delta of [-chamferDeg, chamferDeg]) {
      const rad = ((baseDeg + delta) * Math.PI) / 180;
      profile.push([Math.cos(rad) * circumRadius * scale, Math.sin(rad) * circumRadius * scale]);
    }
  }

  const coords: number[] = [];
  for (const z of [-halfLen, halfLen]) {
    for (const [x, y] of profile) {
      coords.push(x, y, z);
    }
  }
  return new Float32Array(coords);
}

/**
 * Generate vertices for a sleek closed tapered tail plug along local Z:
 * narrow rounded rear end at -length/2, wider base joining barrel at +length/2.
 */
export function buildTaperedTailVertices(
  length: number,
  endRadius: number,
  baseRadius: number,
  segments = 10,
): Float32Array {
  const half = length * 0.5;
  const coords: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const cx = Math.cos(a);
    const sy = Math.sin(a);
    coords.push(cx * endRadius, sy * endRadius, -half);
    coords.push(cx * baseRadius, sy * baseRadius, half);
  }
  return new Float32Array(coords);
}

export function getPenRestY(pen: PenDefinition, roll = 0): number {
  return getPenRestYForRoll(pen, roll);
}

export interface AttachedColliderInfo {
  collider: RAPIER.Collider;
  part: PenPartKind;
}

export interface SurfaceColliderModifiers {
  frictionMult?: number;
  restitutionMult?: number;
}

/**
 * Configure every sub-collider using REAL material density (kg/m³)!
 * Rapier3D computes each part's exact mass AND moment of inertia tensor
 * directly from `density × part_volume`, so:
 * - Stainless steel `P-Vector` is dramatically denser & heavier than plastic `R-045`
 * - Triangular composite `Tri-Max` has distinct cross-section mass & flat inertia
 * - `MegaTop` gets a genuinely top-heavy center of mass from its dense cap material!
 */
function configureColliderByDensity(
  desc: RAPIER.ColliderDesc,
  densityKgM3: number,
  friction: number,
  restitution: number,
): RAPIER.ColliderDesc {
  return desc
    .setDensity(Math.max(100, densityKgM3))
    .setFriction(Math.min(1.4, Math.max(0.02, friction)))
    .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Average)
    .setRestitution(Math.min(0.85, Math.max(0.02, restitution)))
    .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Average)
    .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
    .setContactForceEventThreshold(0.0012);
}

/**
 * Attach physically authentic compound collider geometry to a SINGLE capped pen rigid body:
 * 1. Main barrel (cylinder or chamfered triangular prism convex hull)
 * 2. Rubberized grip band (when present, slightly thicker with high rubber friction)
 * 3. Step collar ridge between barrel & cap
 * 4. Cap (+Z segment covering writing tip)
 * 5. Rear cap finial / top dome button (+Z extreme)
 * 6. Sealed tapered tail plug (-Z extreme — NO open rocket cone!)
 * 7. Physically attached 3-piece POCKET CLIP (+Y on cap: mount heel, bar, rounded catch lip)
 */
export function attachPenColliders(
  world: RAPIER.World,
  body: RAPIER.RigidBody,
  pen: PenDefinition,
  surfaceMods?: SurfaceColliderModifiers,
): AttachedColliderInfo[] {
  const m = getPenPartMetrics(pen);
  const p = pen.physics;
  const d = p.density;
  const fMult = surfaceMods?.frictionMult ?? 1.0;
  const rMult = surfaceMods?.restitutionMult ?? 1.0;
  const attached: AttachedColliderInfo[] = [];

  const push = (desc: RAPIER.ColliderDesc | null, part: PenPartKind) => {
    if (!desc) return;
    attached.push({ collider: world.createCollider(desc, body), part });
  };

  // 1. Main barrel
  if (m.isTriangular) {
    const barrelVerts = buildTriangularPrismVertices(m.barrelLen, m.barrelRadius, 10);
    const hull = RAPIER.ColliderDesc.convexHull(barrelVerts);
    if (hull) {
      hull.setTranslation(0, 0, m.barrelCenterZ);
      push(
        configureColliderByDensity(
          hull,
          d.barrel,
          p.barrelFriction * fMult,
          p.barrelRestitution * rMult,
        ),
        'barrel',
      );
    }
  } else {
    const barrelDesc = RAPIER.ColliderDesc.cylinder(m.barrelLen * 0.5, m.barrelRadius)
      .setTranslation(0, 0, m.barrelCenterZ)
      .setRotation(Y_TO_Z_QUAT);
    push(
      configureColliderByDensity(
        barrelDesc,
        d.barrel,
        p.barrelFriction * fMult,
        p.barrelRestitution * rMult,
      ),
      'barrel',
    );
  }

  // 2. Rubberized grip band (when present)
  if (m.gripLen > 0.002) {
    if (m.isTriangular) {
      const gripVerts = buildTriangularPrismVertices(m.gripLen, m.gripRadius, 11);
      const hull = RAPIER.ColliderDesc.convexHull(gripVerts);
      if (hull) {
        hull.setTranslation(0, 0, m.gripCenterZ);
        push(
          configureColliderByDensity(
            hull,
            d.grip,
            p.gripFriction * fMult,
            p.gripRestitution * rMult,
          ),
          'grip',
        );
      }
    } else {
      const gripDesc = RAPIER.ColliderDesc.cylinder(m.gripLen * 0.5, m.gripRadius)
        .setTranslation(0, 0, m.gripCenterZ)
        .setRotation(Y_TO_Z_QUAT);
      push(
        configureColliderByDensity(
          gripDesc,
          d.grip,
          p.gripFriction * fMult,
          p.gripRestitution * rMult,
        ),
        'grip',
      );
    }
  }

  // 3. Step collar ridge
  const collarDesc = RAPIER.ColliderDesc.cylinder(m.collarLen * 0.5, m.collarRadius)
    .setTranslation(0, 0, m.collarCenterZ)
    .setRotation(Y_TO_Z_QUAT);
  push(
    configureColliderByDensity(
      collarDesc,
      d.collar,
      p.capFriction * fMult,
      p.capRestitution * rMult,
    ),
    'collar',
  );

  // 4. Cap (+Z segment)
  if (m.isTriangular) {
    const capVerts = buildTriangularPrismVertices(m.capLen, m.capRadius, 10);
    const hull = RAPIER.ColliderDesc.convexHull(capVerts);
    if (hull) {
      hull.setTranslation(0, 0, m.capCenterZ);
      push(
        configureColliderByDensity(
          hull,
          d.cap,
          p.capFriction * fMult,
          p.capRestitution * rMult,
        ),
        'cap',
      );
    }
  } else {
    const capDesc = RAPIER.ColliderDesc.cylinder(m.capLen * 0.5, m.capRadius)
      .setTranslation(0, 0, m.capCenterZ)
      .setRotation(Y_TO_Z_QUAT);
    push(
      configureColliderByDensity(
        capDesc,
        d.cap,
        p.capFriction * fMult,
        p.capRestitution * rMult,
      ),
      'cap',
    );
  }

  // 5. Rear cap finial / top dome button (+Z extreme)
  const buttonDesc = RAPIER.ColliderDesc.cylinder(m.buttonLen * 0.5, m.buttonRadius)
    .setTranslation(0, 0, m.buttonCenterZ)
    .setRotation(Y_TO_Z_QUAT);
  push(
    configureColliderByDensity(
      buttonDesc,
      d.button,
      p.capFriction * 0.95 * fMult,
      p.capRestitution * rMult,
    ),
    'button',
  );

  // 6. Flush closed tail end plug (-Z extreme — straight cylinder/prism matching barrel, NO cone!)
  if (m.isTriangular) {
    const tailVerts = buildTriangularPrismVertices(m.tailLen, m.barrelRadius, 10);
    const tailHull = RAPIER.ColliderDesc.convexHull(tailVerts);
    if (tailHull) {
      tailHull.setTranslation(0, 0, m.tailCenterZ);
      push(
        configureColliderByDensity(
          tailHull,
          d.tail,
          p.tailFriction * fMult,
          p.tailRestitution * rMult,
        ),
        'tail',
      );
    }
  } else {
    const tailDesc = RAPIER.ColliderDesc.cylinder(m.tailLen * 0.5, m.barrelRadius)
      .setTranslation(0, 0, m.tailCenterZ)
      .setRotation(Y_TO_Z_QUAT);
    push(
      configureColliderByDensity(
        tailDesc,
        d.tail,
        p.tailFriction * fMult,
        p.tailRestitution * rMult,
      ),
      'tail',
    );
  }

  // 7. Physically attached 3-piece POCKET CLIP (+Y on cap) — real material density (steel vs ABS)!
  const mountDesc = RAPIER.ColliderDesc.roundCuboid(
    Math.max(0.0005, m.clipBarWidth * 0.5 - 0.0003),
    Math.max(0.0004, m.clipMountHeight * 0.5 - 0.0002),
    Math.max(0.0006, m.clipMountLen * 0.5 - 0.0002),
    0.00025,
  ).setTranslation(0, m.clipMountCenterY, m.clipMountCenterZ);
  push(
    configureColliderByDensity(
      mountDesc,
      d.clip,
      p.clipFriction * fMult,
      p.clipRestitution * rMult,
    ),
    'clip',
  );

  const barDesc = RAPIER.ColliderDesc.roundCuboid(
    Math.max(0.0005, m.clipBarWidth * 0.5 - 0.0003),
    Math.max(0.0004, m.clipBarThickness * 0.5 - 0.0002),
    Math.max(0.002, m.clipBarLen * 0.5 - 0.0003),
    0.0003,
  ).setTranslation(0, m.clipBarCenterY, m.clipBarCenterZ);
  push(
    configureColliderByDensity(
      barDesc,
      d.clip,
      p.clipFriction * fMult,
      p.clipRestitution * rMult,
    ),
    'clip',
  );

  const lipDesc = RAPIER.ColliderDesc.roundCuboid(
    Math.max(0.0005, m.clipBarWidth * 0.52 - 0.0003),
    Math.max(0.0004, m.clipLipHeight * 0.5 - 0.0002),
    Math.max(0.0006, m.clipLipLen * 0.5 - 0.0002),
    0.0003,
  ).setTranslation(0, m.clipLipCenterY, m.clipLipCenterZ);
  push(
    configureColliderByDensity(
      lipDesc,
      d.clip,
      Math.min(1.3, p.clipFriction * 1.15 * fMult),
      p.clipRestitution * 0.85 * rMult,
    ),
    'clip',
  );

  return attached;
}
