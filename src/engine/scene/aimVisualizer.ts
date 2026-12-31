import * as THREE from 'three';

export interface AimVisualState {
  active: boolean;
  isCancelled: boolean;
  contactWorld: THREE.Vector3;
  aimDirX: number;
  aimDirZ: number;
  power: number; // 0..1
  pointerWorld: THREE.Vector3;
}

/**
 * Renders the restrained classroom-chalk aiming cues directly on the desk plane:
 * - Soft pulsing chalk-white highlight ring beneath the active shooter's pen
 * - Exact contact-offset dot on the pen barrel
 * - Intentionally short chalk-dotted trajectory preview (conveys angle & power without auto-solving!)
 * - Slingshot pull-back tension ring under pointer (dims inside cancel deadzone)
 */
export class AimVisualizer {
  readonly group = new THREE.Group();
  private turnRing: THREE.Mesh;
  private turnRingMat: THREE.MeshBasicMaterial;
  private contactDot: THREE.Mesh;
  private contactDotMat: THREE.MeshBasicMaterial;
  private pullRing: THREE.Mesh;
  private pullRingMat: THREE.MeshBasicMaterial;
  private tetherLine: THREE.Line;
  private tetherMat: THREE.LineBasicMaterial;
  private dots: THREE.Mesh[] = [];
  private dotMat: THREE.MeshBasicMaterial;
  private attackerRing: THREE.Mesh;
  private attackerRingMat: THREE.MeshBasicMaterial;
  private elimRings: THREE.Mesh[] = [];
  private elimRingMat: THREE.MeshBasicMaterial;
  private disposables: Array<{ dispose: () => void }> = [];

  constructor() {
    // Subtle, fine chalk oval cradling the active sleek pen on the wood
    const ringGeo = new THREE.RingGeometry(0.092, 0.0955, 56);
    ringGeo.rotateX(-Math.PI * 0.5);
    this.turnRingMat = new THREE.MeshBasicMaterial({
      color: '#f7f1e3',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.turnRing = new THREE.Mesh(ringGeo, this.turnRingMat);
    this.turnRing.position.y = 0.0018;
    this.turnRing.visible = false;
    this.group.add(this.turnRing);
    this.disposables.push(ringGeo, this.turnRingMat);

    // Exact longitudinal hit point dot
    const cGeo = new THREE.CircleGeometry(0.009, 20);
    cGeo.rotateX(-Math.PI * 0.5);
    this.contactDotMat = new THREE.MeshBasicMaterial({
      color: '#fff8e6',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.contactDot = new THREE.Mesh(cGeo, this.contactDotMat);
    this.contactDot.position.y = 0.022;
    this.contactDot.visible = false;
    this.group.add(this.contactDot);
    this.disposables.push(cGeo, this.contactDotMat);

    // Slingshot pull-back tension ring under dragged finger/cursor
    const pGeo = new THREE.RingGeometry(0.015, 0.022, 32);
    pGeo.rotateX(-Math.PI * 0.5);
    this.pullRingMat = new THREE.MeshBasicMaterial({
      color: '#f4c76b',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.pullRing = new THREE.Mesh(pGeo, this.pullRingMat);
    this.pullRing.position.y = 0.006;
    this.pullRing.visible = false;
    this.group.add(this.pullRing);
    this.disposables.push(pGeo, this.pullRingMat);

    // Subtle elastic pull tether between contact point and finger
    const tGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    this.tetherMat = new THREE.LineBasicMaterial({
      color: '#f3ede0',
      transparent: true,
      opacity: 0.42,
    });
    this.tetherLine = new THREE.Line(tGeo, this.tetherMat);
    this.tetherLine.visible = false;
    this.group.add(this.tetherLine);
    this.disposables.push(tGeo, this.tetherMat);

    // Intentionally short chalk-dotted aim preview (9 dots max)
    const dotGeo = new THREE.CircleGeometry(0.0062, 12);
    dotGeo.rotateX(-Math.PI * 0.5);
    this.dotMat = new THREE.MeshBasicMaterial({
      color: '#f7f2e4',
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    this.disposables.push(dotGeo, this.dotMat);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(dotGeo, this.dotMat.clone());
      this.disposables.push(m.material as THREE.Material);
      m.position.y = 0.004;
      m.visible = false;
      this.dots.push(m);
      this.group.add(m);
    }

    // Replay highlight halo: amber/gold ring for pen that caused elimination/impact
    const hlGeo = new THREE.RingGeometry(0.088, 0.102, 56);
    hlGeo.rotateX(-Math.PI * 0.5);
    this.attackerRingMat = new THREE.MeshBasicMaterial({
      color: '#f5be4f',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.attackerRing = new THREE.Mesh(hlGeo, this.attackerRingMat);
    this.attackerRing.position.y = 0.003;
    this.attackerRing.visible = false;
    this.group.add(this.attackerRing);
    this.disposables.push(hlGeo, this.attackerRingMat);

    // Replay highlight halo(s): pulsing crimson/coral ring(s) for eliminated pen(s)
    this.elimRingMat = new THREE.MeshBasicMaterial({
      color: '#ef5340',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.disposables.push(this.elimRingMat);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(hlGeo, this.elimRingMat.clone());
      this.disposables.push(m.material as THREE.Material);
      m.position.y = 0.0035;
      m.visible = false;
      this.elimRings.push(m);
      this.group.add(m);
    }
  }

  updateReplayHighlights(
    attacker: { x: number; y: number; z: number; yaw: number; length: number } | null,
    eliminated: Array<{ x: number; y: number; z: number; yaw: number; length: number; hasFallen: boolean }>,
    timeSec: number,
  ): void {
    if (attacker) {
      this.attackerRing.visible = true;
      this.attackerRing.position.set(attacker.x, Math.max(0.003, attacker.y + 0.003), attacker.z);
      this.attackerRing.rotation.set(0, attacker.yaw, 0);
      const scaleZ = (attacker.length * 0.66) / 0.095;
      const pulse = 1 + Math.sin(timeSec * 6.0) * 0.045;
      this.attackerRing.scale.set(0.32 * pulse, 1, scaleZ * pulse);
      this.attackerRingMat.opacity = 0.68 + Math.sin(timeSec * 6.0) * 0.18;
    } else {
      this.attackerRing.visible = false;
    }

    for (let i = 0; i < this.elimRings.length; i++) {
      const ring = this.elimRings[i]!;
      const target = eliminated[i];
      if (!target) {
        ring.visible = false;
        continue;
      }
      ring.visible = true;
      ring.position.set(target.x, Math.max(-0.02, target.y + 0.0035), target.z);
      ring.rotation.set(0, target.yaw, 0);
      const scaleZ = (target.length * 0.68) / 0.095;
      const pulse = 1 + Math.sin(timeSec * 9.0) * 0.075;
      ring.scale.set(0.35 * pulse, 1, scaleZ * pulse);
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = target.hasFallen ? 0.42 : 0.78 + Math.sin(timeSec * 9.0) * 0.18;
    }
  }

  clearReplayHighlights(): void {
    this.attackerRing.visible = false;
    for (const r of this.elimRings) r.visible = false;
  }

  updateTurnHighlight(
    visible: boolean,
    penX: number,
    penZ: number,
    penYaw: number,
    penLength: number,
    timeSec: number,
    isLocalTurn: boolean,
  ): void {
    this.turnRing.visible = visible;
    if (!visible) return;
    this.turnRing.position.set(penX, 0.0018, penZ);
    this.turnRing.rotation.set(0, penYaw, 0);
    // Elongate ring into a sleek fine chalk halo cradling the pen barrel
    const scaleX = 0.24;
    const scaleZ = (penLength * 0.62) / 0.094;
    const pulse = 1 + Math.sin(timeSec * 3.4) * 0.035;
    this.turnRing.scale.set(scaleX * pulse, 1, scaleZ * pulse);
    this.turnRingMat.color.set(isLocalTurn ? '#fff8e2' : '#bdd4b8');
    this.turnRingMat.opacity = (isLocalTurn ? 0.50 : 0.26) + Math.sin(timeSec * 3.4) * 0.10;
  }

  updateAim(state: AimVisualState | null): void {
    if (!state || !state.active) {
      this.contactDot.visible = false;
      this.pullRing.visible = false;
      this.tetherLine.visible = false;
      for (const d of this.dots) d.visible = false;
      return;
    }

    this.contactDot.visible = true;
    this.contactDot.position.set(state.contactWorld.x, 0.022, state.contactWorld.z);

    this.pullRing.visible = true;
    this.pullRing.position.set(state.pointerWorld.x, 0.006, state.pointerWorld.z);
    const ringScale = 0.8 + state.power * 0.85;
    this.pullRing.scale.set(ringScale, 1, ringScale);

    // Subtle chalk-to-amber-to-warm-coral power ramp without arcade neon
    if (state.isCancelled) {
      this.pullRingMat.color.set('#b8b0a0');
      this.pullRingMat.opacity = 0.45;
      this.contactDotMat.color.set('#c4bdb0');
    } else if (state.power > 0.78) {
      this.pullRingMat.color.set('#df7b54');
      this.pullRingMat.opacity = 0.92;
      this.contactDotMat.color.set('#ffe2c6');
    } else {
      this.pullRingMat.color.set('#f3c969');
      this.pullRingMat.opacity = 0.86;
      this.contactDotMat.color.set('#fff9ea');
    }

    // Tether line
    const posArr = this.tetherLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    posArr.setXYZ(0, state.contactWorld.x, 0.012, state.contactWorld.z);
    posArr.setXYZ(1, state.pointerWorld.x, 0.007, state.pointerWorld.z);
    posArr.needsUpdate = true;
    this.tetherLine.visible = true;
    this.tetherMat.opacity = state.isCancelled ? 0.16 : 0.42;

    // Intentionally short chalk-dotted aim indicator (~0.07m to ~0.26m max)
    if (state.isCancelled) {
      for (const d of this.dots) d.visible = false;
      return;
    }

    const previewLen = 0.065 + state.power * 0.21;
    const activeCount = Math.max(3, Math.round(3 + state.power * 6));
    for (let i = 0; i < this.dots.length; i++) {
      const m = this.dots[i]!;
      if (i >= activeCount) {
        m.visible = false;
        continue;
      }
      const frac = (i + 1) / activeCount;
      const dist = 0.025 + frac * previewLen;
      m.position.set(
        state.contactWorld.x + state.aimDirX * dist,
        0.0045,
        state.contactWorld.z + state.aimDirZ * dist,
      );
      const s = 1.0 - frac * 0.42;
      m.scale.set(s, 1, s);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - frac * 0.68) * 0.9;
      mat.color.set(state.power > 0.78 && frac > 0.65 ? '#f5b895' : '#f7f2e4');
      m.visible = true;
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
