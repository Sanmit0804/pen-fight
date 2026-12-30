import * as THREE from 'three';

interface PuffParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * Lightweight chalk-dust & micro-spark feedback manager for crisp collisions and knockouts.
 */
export class FxManager {
  readonly group = new THREE.Group();
  private particles: PuffParticle[] = [];
  private geo: THREE.SphereGeometry;
  private baseMat: THREE.MeshBasicMaterial;
  private shakeIntensity = 0;

  constructor() {
    this.geo = new THREE.SphereGeometry(0.0042, 6, 6);
    this.baseMat = new THREE.MeshBasicMaterial({
      color: '#f5efe2',
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
  }

  spawnImpact(x: number, y: number, z: number, intensity: number): void {
    const count = Math.min(10, Math.max(3, Math.round(intensity * 9)));
    for (let i = 0; i < count; i++) {
      const mat = this.baseMat.clone();
      const mesh = new THREE.Mesh(this.geo, mat);
      mesh.position.set(x, Math.max(0.01, y), z);
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.08 + Math.random() * 0.24 * (0.5 + intensity);
      this.group.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          0.08 + Math.random() * 0.16,
          Math.sin(angle) * speed,
        ),
        life: 0,
        maxLife: 0.24 + Math.random() * 0.18,
      });
    }
    this.shakeIntensity = Math.min(0.012, this.shakeIntensity + intensity * 0.008);
  }

  triggerKnockoutShake(): void {
    this.shakeIntensity = Math.min(0.016, this.shakeIntensity + 0.01);
  }

  update(dt: number): { shakeX: number; shakeY: number } {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 0.45 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const frac = p.life / p.maxLife;
      const scale = 0.7 + frac * 1.1;
      p.mesh.scale.setScalar(scale);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - frac) * 0.65;
    }

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeIntensity > 0.0002) {
      shakeX = (Math.random() - 0.5) * this.shakeIntensity;
      shakeY = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.exp(-14 * dt);
    } else {
      this.shakeIntensity = 0;
    }
    return { shakeX, shakeY };
  }

  dispose(): void {
    for (const p of this.particles) {
      this.group.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particles = [];
    this.geo.dispose();
    this.baseMat.dispose();
  }
}
