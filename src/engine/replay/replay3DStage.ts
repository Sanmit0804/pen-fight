import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { getPenById } from '@/data/pens';
import { STANDARD_DESK } from '@/engine/physics/constants';
import type { ArenaId, DeskSpec } from '@/engine/physics/types';
import { FxManager } from '@/engine/scene/fxManager';
import { buildPenMesh, type BuiltPenMesh } from '@/engine/scene/penMesh';
import {
  createArenaDeskTextures,
  createFloorTexture,
  type DeskTextureSet,
} from '@/engine/scene/textures';
import { getReplayPhaseAt, sampleReplayClipAt } from './replayBuffer';
import {
  REPLAY_DEFAULT_SPEED,
  type ReplayCameraMode,
  type ReplayClip,
  type ReplayPenPose,
  type ReplayPhase,
  type ReplayPlaybackState,
  type ReplayRecordedEvent,
  type ReplaySpeed,
} from './types';

export interface ReplayStageCallbacks {
  onStateChange: (state: ReplayPlaybackState) => void;
  onReplayEvent?: (event: ReplayRecordedEvent, speed: ReplaySpeed) => void;
  onComplete: () => void;
  onContextLost?: () => void;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

interface PenVisualBundle {
  seatIndex: number;
  built: BuiltPenMesh;
  aoMesh: THREE.Mesh;
  aoMat: THREE.MeshBasicMaterial;
  trailLine: THREE.Line;
  trailGeo: THREE.BufferGeometry;
  trailMat: THREE.LineBasicMaterial;
}

const TRAIL_SEGMENTS = 18;
const FINAL_HOLD_REAL_SEC = 0.9;

function detectDofCapable(renderer: THREE.WebGLRenderer): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth < 768;
  const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 4) : 4;
  const maxTex = renderer.capabilities.maxTextureSize ?? 2048;
  return !coarse && !narrow && cores > 4 && maxTex >= 4096;
}

function createSoftShadowDiscTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, 4, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0, 'rgba(6, 10, 12, 0.52)');
  grad.addColorStop(0.55, 'rgba(6, 10, 12, 0.20)');
  grad.addColorStop(1, 'rgba(6, 10, 12, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createStudioBackdropDome(): {
  mesh: THREE.Mesh;
  geo: THREE.SphereGeometry;
  mat: THREE.ShaderMaterial;
} {
  const geo = new THREE.SphereGeometry(8.5, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#0c1413') },
      uMidColor: { value: new THREE.Color('#192d27') },
      uHorizonColor: { value: new THREE.Color('#323d34') },
      uGlowColor: { value: new THREE.Color('#c89246') },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = normalize(wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGlowColor;
      varying vec3 vWorldPos;
      void main() {
        float h = vWorldPos.y;
        float upMix = smoothstep(-0.25, 0.65, h);
        vec3 col = mix(uHorizonColor, uMidColor, smoothstep(-0.3, 0.25, h));
        col = mix(col, uTopColor, upMix);
        // Subtle warm broadcast horizon rim accent
        float band = exp(-pow((h + 0.02) * 5.0, 2.0));
        col += uGlowColor * band * 0.14;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, geo, mat };
}

/**
 * Dedicated full-3D Cinematic 360° Slow-Motion Replay Renderer.
 *
 * Completely decoupled from `GameViewport` and `PenPhysicsWorld`:
 * - Renders inside its own WebGL context while gameplay rendering pauses
 * - Reconstructs the exact recorded 3D desk surface and 1:1 pen meshes (`buildPenMesh`)
 * - Adds studio PMREM `RoomEnvironment` reflections, contact AO discs, kinetic motion trails,
 *   impact shock rings, dramatic backdrop dome, and optional desktop-only `BokehPass` DOF
 * - Supports 6 camera presets + full 360° mouse/touch orbit, zoom, pan, and double-click reset
 * - Plays back the 4-phase knockout sequence smoothly down to 0.1× extreme slow motion
 * - Disposes all GPU resources and releases the WebGL context cleanly when closed
 */
export class Replay3DStage {
  private container: HTMLElement;
  private clip: ReplayClip;
  private desk: DeskSpec;
  private callbacks: ReplayStageCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private composer: EffectComposer | null = null;
  private bokehPass: BokehPass | null = null;
  private dofSupported = false;
  private dofEnabled = false;

  private playSurfaceGroup = new THREE.Group();
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  private deskTextures: DeskTextureSet;
  private fx = new FxManager();
  private aoTex: THREE.CanvasTexture;
  private shockRingGeo: THREE.RingGeometry;
  private shockRings: ShockRing[] = [];

  private penBundles = new Map<number, PenVisualBundle>();
  private attackerRing: THREE.Mesh;
  private attackerRingMat: THREE.MeshBasicMaterial;
  private elimRings: THREE.Mesh[] = [];
  private elimRingMat: THREE.MeshBasicMaterial;
  private dustPoints: THREE.Points;
  private dustSeeds: Float32Array;
  private disposables: Array<{ dispose: () => void }> = [];

  private rafId: number | null = null;
  private resizeObserver: ResizeObserver;
  private disposed = false;
  private lastTimeMs = 0;
  private elapsedRealSec = 0;
  private lastEmitMs = 0;

  private replayTimeSec = 0;
  private replaySpeed: ReplaySpeed = REPLAY_DEFAULT_SPEED;
  private paused = false;
  private holdRemaining = FINAL_HOLD_REAL_SEC;
  private lastEventIdx = -1;
  private cameraMode: ReplayCameraMode = 'orbit';
  private userIsInteracting = false;
  private cameraPresetTransition = false;
  private desiredCamPos = new THREE.Vector3();
  private desiredTarget = new THREE.Vector3();
  private lastTrackedPos = new THREE.Vector3();
  private hasLastTracked = false;
  private impactShake = 0;
  private orbitAccumAngle = 0;
  private baseFov = 38;
  private fovPunch = 0;

  // Scratch vectors to avoid per-frame allocations
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpWorldFocus = new THREE.Vector3();

  private readonly onDoubleClickBound = () => this.resetCamera();
  private readonly onContextLostBound = (ev: Event) => {
    ev.preventDefault();
    if (!this.disposed) {
      this.callbacks.onContextLost?.();
    }
  };
  private readonly onControlsStartBound = () => {
    this.userIsInteracting = true;
    this.cameraPresetTransition = false;
    // Hand off seamlessly from automatic orbit to full manual 360° Free Camera
    if (this.cameraMode === 'orbit') {
      this.cameraMode = 'free';
      this.emitState(true);
    }
  };
  private readonly onControlsEndBound = () => {
    this.userIsInteracting = false;
  };

  constructor(
    container: HTMLElement,
    clip: ReplayClip,
    initialSpeed: ReplaySpeed,
    callbacks: ReplayStageCallbacks,
  ) {
    this.container = container;
    this.clip = clip;
    this.desk = clip.desk ?? STANDARD_DESK;
    this.replaySpeed = initialSpeed;
    this.callbacks = callbacks;

    const rect = container.getBoundingClientRect();
    const width = Math.max(1, rect.width || window.innerWidth);
    const height = Math.max(1, rect.height || window.innerHeight);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#111b19');
    this.scene.fog = new THREE.FogExp2('#14201d', 0.16);

    this.camera = new THREE.PerspectiveCamera(this.baseFov, width / height, 0.02, 22);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse ? 1.5 : 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.addEventListener('dblclick', this.onDoubleClickBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    container.appendChild(this.renderer.domElement);

    // Studio PMREM reflections so metallic clips, steel barrels, and glass glint realistically
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    roomEnv.dispose();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.72;

    // Cinematic broadcast backdrop dome
    const dome = createStudioBackdropDome();
    this.scene.add(dome.mesh);
    this.disposables.push(dome.geo, dome.mat);

    // Three-point studio lighting with crisp soft shadows
    const hemi = new THREE.HemisphereLight('#fff2da', '#22332d', 0.85);
    this.scene.add(hemi);

    const keyShadowSize = isCoarse ? 1024 : 2048;
    const keyLight = new THREE.DirectionalLight('#fff0d2', 2.05);
    keyLight.position.set(-1.15, 1.95, 0.95);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(keyShadowSize, keyShadowSize);
    keyLight.shadow.camera.near = 0.25;
    keyLight.shadow.camera.far = 5.0;
    const sh = this.desk.id === 'grand' ? 1.25 : 0.98;
    keyLight.shadow.camera.left = -sh;
    keyLight.shadow.camera.right = sh;
    keyLight.shadow.camera.top = sh * 0.82;
    keyLight.shadow.camera.bottom = -sh * 0.82;
    keyLight.shadow.bias = -0.0003;
    keyLight.shadow.normalBias = 0.006;
    keyLight.shadow.radius = 2.8;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#9ad1f5', 0.95);
    rimLight.position.set(1.35, 0.85, -1.15);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight('#f7d09c', 0.42);
    fillLight.position.set(0.4, 0.55, 1.45);
    this.scene.add(fillLight);
    this.disposables.push(hemi, keyLight, rimLight, fillLight);

    // Build exact replica 3D desk + floor (supports all 5 arenas & tilted desk incline)
    this.deskTextures = this.buildDeskEnvironment();
    this.scene.add(this.playSurfaceGroup);
    this.playSurfaceGroup.add(this.fx.group);

    // Subtle floating studio dust motes
    const moteCount = isCoarse ? 40 : 85;
    const motePos = new Float32Array(moteCount * 3);
    this.dustSeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 1.9;
      motePos[i * 3 + 1] = -0.15 + Math.random() * 0.95;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 1.4;
      this.dustSeeds[i] = Math.random() * Math.PI * 2;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      color: '#f5e8c8',
      size: 0.0085,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.disposables.push(moteGeo, moteMat);
    this.dustPoints = new THREE.Points(moteGeo, moteMat);
    this.scene.add(this.dustPoints);

    // Contact AO shadow texture & shared shock-ring geometry
    this.aoTex = createSoftShadowDiscTexture();
    this.shockRingGeo = new THREE.RingGeometry(0.012, 0.018, 40);
    this.shockRingGeo.rotateX(-Math.PI * 0.5);
    this.disposables.push(this.aoTex, this.shockRingGeo);

    // Highlight rings (gold attacker, crimson eliminated)
    const hlGeo = new THREE.RingGeometry(0.088, 0.104, 56);
    hlGeo.rotateX(-Math.PI * 0.5);
    this.attackerRingMat = new THREE.MeshBasicMaterial({
      color: '#f5be4f',
      transparent: true,
      opacity: 0.86,
      depthWrite: false,
    });
    this.attackerRing = new THREE.Mesh(hlGeo, this.attackerRingMat);
    this.attackerRing.visible = false;
    this.playSurfaceGroup.add(this.attackerRing);
    this.disposables.push(hlGeo, this.attackerRingMat);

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
      m.visible = false;
      this.elimRings.push(m);
      this.playSurfaceGroup.add(m);
    }

    // Build 1:1 pen meshes, contact AO discs, and kinetic motion trails for every pen in the clip
    this.buildReplayPens();

    // Full 360° OrbitControls (mouse + touch gestures)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = true;
    this.controls.enableRotate = true;
    this.controls.enableZoom = true;
    this.controls.minDistance = 0.14;
    this.controls.maxDistance = 2.35;
    this.controls.minAzimuthAngle = -Infinity;
    this.controls.maxAzimuthAngle = Infinity;
    this.controls.minPolarAngle = 0.05;
    this.controls.maxPolarAngle = Math.PI * 0.68; // allows dramatic low/under-edge views
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    this.controls.addEventListener('start', this.onControlsStartBound);
    this.controls.addEventListener('end', this.onControlsEndBound);

    // Optional subtle depth-of-field on capable desktop GPUs
    this.dofSupported = detectDofCapable(this.renderer);
    if (this.dofSupported) {
      this.initPostProcessing(width, height);
      this.dofEnabled = true;
    }

    // Initial dramatic framing approaching the recorded collision
    this.toWorldFocus(clip.focusX, clip.focusY, clip.focusZ, this.tmpWorldFocus);
    this.orbitAccumAngle = 0.55;
    this.controls.target.copy(this.tmpWorldFocus);
    this.camera.position.set(
      this.tmpWorldFocus.x + Math.sin(this.orbitAccumAngle) * 0.62,
      this.tmpWorldFocus.y + 0.34,
      this.tmpWorldFocus.z + Math.cos(this.orbitAccumAngle) * 0.62,
    );
    this.controls.update();

    this.applyPosesAt(0);
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.emitState(true);
    this.lastTimeMs = performance.now();
    this.loop(this.lastTimeMs);
  }

  private initPostProcessing(width: number, height: number): void {
    try {
      const composer = new EffectComposer(this.renderer);
      composer.setSize(width, height);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const bokeh = new BokehPass(this.scene, this.camera, {
        focus: 0.65,
        aperture: 0.00018,
        maxblur: 0.0022,
      });
      composer.addPass(bokeh);
      composer.addPass(new OutputPass());

      this.composer = composer;
      this.bokehPass = bokeh;
    } catch {
      this.composer = null;
      this.bokehPass = null;
      this.dofSupported = false;
      this.dofEnabled = false;
    }
  }

  private buildDeskEnvironment(): DeskTextureSet {
    const desk = this.desk;
    const arenaId: ArenaId = desk.arenaId ?? 'classic-wood';
    const isParty = desk.id === 'party' || desk.id === 'grand';
    const tiltRad = THREE.MathUtils.degToRad(desk.tiltDeg ?? 0);
    this.playSurfaceGroup.rotation.set(0, 0, -tiltRad);

    // Subtle terrazzo floor far below so falling pens drop cleanly toward a grounded surface
    const floorTex = createFloorTexture();
    const floorGeo = new THREE.PlaneGeometry(8, 8);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      color: '#6b6d67',
      roughness: 0.85,
      metalness: 0.04,
    });
    this.disposables.push(floorTex, floorGeo, floorMat);
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.y = desk.floorY;
    floorMesh.receiveShadow = true;
    this.scene.add(floorMesh);

    const textures = createArenaDeskTextures(arenaId, isParty);
    const sideColor =
      arenaId === 'glass-table'
        ? '#7fb6be'
        : arenaId === 'rough-bench'
          ? '#432d1c'
          : '#6d4728';

    const topGeo = new THREE.BoxGeometry(desk.width, desk.thickness, desk.depth);
    this.disposables.push(topGeo);

    let sideMat: THREE.Material;
    let topMat: THREE.Material;
    if (arenaId === 'glass-table') {
      sideMat = new THREE.MeshPhysicalMaterial({
        color: sideColor,
        roughness: 0.12,
        metalness: 0.1,
        transparent: true,
        opacity: 0.72,
      });
      topMat = new THREE.MeshPhysicalMaterial({
        map: textures.map,
        roughnessMap: textures.roughnessMap,
        bumpMap: textures.bumpMap,
        bumpScale: 0.0004,
        roughness: 0.09,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.82,
      });
    } else {
      sideMat = new THREE.MeshStandardMaterial({
        color: sideColor,
        roughness: arenaId === 'rough-bench' ? 0.94 : 0.76,
        metalness: 0.02,
      });
      topMat = new THREE.MeshStandardMaterial({
        map: textures.map,
        roughnessMap: textures.roughnessMap,
        bumpMap: textures.bumpMap,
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
              ? 0.9
              : 0.72,
        metalness: 0.04,
      });
    }
    this.disposables.push(sideMat, topMat);

    const plank = new THREE.Mesh(topGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    plank.position.y = -desk.thickness * 0.5;
    plank.receiveShadow = true;
    plank.castShadow = true;
    this.playSurfaceGroup.add(plank);

    const trimGeo = new THREE.EdgesGeometry(topGeo);
    const trimMat = new THREE.LineBasicMaterial({
      color: arenaId === 'glass-table' ? '#e7f9fb' : '#4a2e16',
      transparent: true,
      opacity: arenaId === 'glass-table' ? 0.86 : 0.55,
    });
    this.disposables.push(trimGeo, trimMat);
    const trim = new THREE.LineSegments(trimGeo, trimMat);
    trim.position.copy(plank.position);
    this.playSurfaceGroup.add(trim);

    // Steel legs & under-apron frame for authentic 3D depth during 360° side/low orbits
    const steelMat = new THREE.MeshStandardMaterial({
      color: '#46525a',
      metalness: 0.68,
      roughness: 0.36,
    });
    this.disposables.push(steelMat);

    if (arenaId === 'glass-table') {
      const railLong = new THREE.BoxGeometry(desk.width - 0.12, 0.022, 0.022);
      const railCross = new THREE.BoxGeometry(0.022, 0.022, desk.depth - 0.12);
      this.disposables.push(railLong, railCross);
      for (const sz of [-(desk.depth * 0.5 - 0.08), desk.depth * 0.5 - 0.08]) {
        const rail = new THREE.Mesh(railLong, steelMat);
        rail.position.set(0, -desk.thickness - 0.011, sz);
        this.playSurfaceGroup.add(rail);
      }
      for (const sx of [-(desk.width * 0.5 - 0.08), 0, desk.width * 0.5 - 0.08]) {
        const cross = new THREE.Mesh(railCross, steelMat);
        cross.position.set(sx, -desk.thickness - 0.011, 0);
        this.playSurfaceGroup.add(cross);
      }
    } else {
      const apronH = 0.095;
      const apronGeo = new THREE.BoxGeometry(desk.width - 0.07, apronH, desk.depth - 0.09);
      const apronMat = new THREE.MeshStandardMaterial({
        color: arenaId === 'rough-bench' ? '#3d2818' : '#5a3a21',
        roughness: 0.86,
      });
      this.disposables.push(apronGeo, apronMat);
      const apron = new THREE.Mesh(apronGeo, apronMat);
      apron.position.y = -desk.thickness - apronH * 0.5;
      apron.castShadow = true;
      apron.receiveShadow = true;
      this.playSurfaceGroup.add(apron);
    }

    const legHeight = Math.abs(desk.floorY) - desk.thickness;
    const legGeo = new THREE.CylinderGeometry(0.017, 0.016, legHeight, 10);
    this.disposables.push(legGeo);
    const lx = desk.width * 0.5 - 0.055;
    const lz = desk.depth * 0.5 - 0.065;
    for (const sx of [-lx, lx]) {
      for (const sz of [-lz, lz]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx, -desk.thickness - legHeight * 0.5, sz);
        leg.castShadow = true;
        this.playSurfaceGroup.add(leg);
      }
    }

    if (arenaId === 'tilted-desk' && tiltRad > 0.001) {
      const wedgeMat = new THREE.MeshStandardMaterial({ color: '#d9b97e', roughness: 0.76 });
      const wedgeGeo = new THREE.BoxGeometry(0.095, 0.068, 0.075);
      this.disposables.push(wedgeMat, wedgeGeo);
      for (const sz of [-lz, lz]) {
        const wedge = new THREE.Mesh(wedgeGeo, wedgeMat);
        wedge.position.set(-lx, desk.floorY - 0.026, sz);
        wedge.rotation.z = tiltRad;
        this.playSurfaceGroup.add(wedge);
      }
    }

    return textures;
  }

  private buildReplayPens(): void {
    const firstFrame = this.clip.frames[0];
    if (!firstFrame) return;

    const aoGeo = new THREE.PlaneGeometry(0.05, 0.19);
    aoGeo.rotateX(-Math.PI * 0.5);
    this.disposables.push(aoGeo);

    for (const p of firstFrame.pens) {
      const penDef = getPenById(p.penId);
      const built = buildPenMesh(penDef, p.seatIndex);
      this.playSurfaceGroup.add(built.group);

      // Soft contact AO oval grounding pen against the surface
      const aoMat = new THREE.MeshBasicMaterial({
        map: this.aoTex,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      });
      const aoMesh = new THREE.Mesh(aoGeo, aoMat);
      aoMesh.position.y = 0.0012;
      this.playSurfaceGroup.add(aoMesh);

      // Subtle kinetic trail line showing exact swept path during slow motion
      const isElim = this.clip.eliminatedSeatIndices.includes(p.seatIndex);
      const isAttacker =
        this.clip.attackerSeatIndex !== null && p.seatIndex === this.clip.attackerSeatIndex;
      const trailPositions = new Float32Array(TRAIL_SEGMENTS * 3);
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
      const trailMat = new THREE.LineBasicMaterial({
        color: isElim ? '#ef624d' : isAttacker ? '#f5be4f' : '#d6e2dc',
        transparent: true,
        opacity: isElim ? 0.68 : isAttacker ? 0.62 : 0.34,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;
      this.playSurfaceGroup.add(trailLine);

      this.penBundles.set(p.seatIndex, {
        seatIndex: p.seatIndex,
        built,
        aoMesh,
        aoMat,
        trailLine,
        trailGeo,
        trailMat,
      });
      this.disposables.push(aoMat, trailGeo, trailMat);
    }
  }

  private toWorldFocus(lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(lx, ly, lz);
    this.playSurfaceGroup.localToWorld(out);
    return out;
  }

  private spawnShockRing(x: number, y: number, z: number, colorHex: string, maxScale: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.shockRingGeo, mat);
    mesh.position.set(x, Math.max(0.004, y + 0.004), z);
    this.playSurfaceGroup.add(mesh);
    this.shockRings.push({ mesh, mat, age: 0, maxAge: 0.65, maxScale });
  }

  private updateShockRings(dt: number): void {
    for (let i = this.shockRings.length - 1; i >= 0; i--) {
      const r = this.shockRings[i]!;
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.playSurfaceGroup.remove(r.mesh);
        r.mat.dispose();
        this.shockRings.splice(i, 1);
        continue;
      }
      const frac = r.age / r.maxAge;
      const eased = 1 - Math.pow(1 - frac, 3);
      r.mesh.scale.setScalar(0.6 + eased * r.maxScale);
      r.mat.opacity = (1 - frac) * 0.85;
    }
  }

  private clearShockRings(): void {
    for (const r of this.shockRings) {
      this.playSurfaceGroup.remove(r.mesh);
      r.mat.dispose();
    }
    this.shockRings = [];
  }

  private applyPosesAt(tSec: number): ReplayPenPose[] {
    const poses = sampleReplayClipAt(this.clip, tSec);

    let attackerPose: ReplayPenPose | null = null;
    const elimPoses: ReplayPenPose[] = [];

    for (const p of poses) {
      const bundle = this.penBundles.get(p.seatIndex);
      if (!bundle) continue;

      bundle.built.group.position.set(p.px, p.py, p.pz);
      bundle.built.group.quaternion.set(p.qx, p.qy, p.qz, p.qw);
      bundle.built.group.visible = p.py > this.desk.floorY - 0.15;

      const fwdX = 2 * (p.qx * p.qz + p.qw * p.qy);
      const fwdZ = 1 - 2 * (p.qx * p.qx + p.qy * p.qy);
      const yaw = Math.atan2(fwdX, fwdZ);

      // Ground soft contact AO disc strictly while pen is near the desk surface
      const heightAboveDesk = Math.max(0, p.py);
      const overDesk =
        Math.abs(p.px) <= this.desk.width * 0.5 + 0.04 &&
        Math.abs(p.pz) <= this.desk.depth * 0.5 + 0.04 &&
        p.py > -0.025;
      if (overDesk) {
        bundle.aoMesh.visible = true;
        bundle.aoMesh.position.set(p.px, 0.0012, p.pz);
        bundle.aoMesh.rotation.set(0, yaw, 0);
        const fade = Math.max(0, 1 - heightAboveDesk * 9);
        bundle.aoMat.opacity = 0.52 * fade;
      } else {
        bundle.aoMesh.visible = false;
      }

      // Update kinetic trail line from past recorded timestamps
      const posAttr = bundle.trailGeo.getAttribute('position') as THREE.BufferAttribute;
      const trailWindow = 0.36;
      for (let s = 0; s < TRAIL_SEGMENTS; s++) {
        const sampleT = Math.max(0, tSec - (trailWindow * (TRAIL_SEGMENTS - 1 - s)) / (TRAIL_SEGMENTS - 1));
        const hist = sampleReplayClipAt(this.clip, sampleT);
        const hp = hist.find((item) => item.seatIndex === p.seatIndex) ?? p;
        posAttr.setXYZ(s, hp.px, Math.max(hp.py, -0.9), hp.pz);
      }
      posAttr.needsUpdate = true;
      const speed = Math.hypot(p.vx, p.vy, p.vz);
      bundle.trailLine.visible = speed > 0.04 || tSec > 0.05;

      if (this.clip.eliminatedSeatIndices.includes(p.seatIndex)) {
        elimPoses.push(p);
      } else if (
        this.clip.attackerSeatIndex !== null &&
        p.seatIndex === this.clip.attackerSeatIndex
      ) {
        attackerPose = p;
      }
    }

    // Highlight halos following attacker & eliminated pens
    if (attackerPose) {
      const fwdX = 2 * (attackerPose.qx * attackerPose.qz + attackerPose.qw * attackerPose.qy);
      const fwdZ = 1 - 2 * (attackerPose.qx * attackerPose.qx + attackerPose.qy * attackerPose.qy);
      const yaw = Math.atan2(fwdX, fwdZ);
      const len = getPenById(attackerPose.penId).physics.length;
      const pulse = 1 + Math.sin(this.elapsedRealSec * 5.2) * 0.04;
      this.attackerRing.visible = true;
      this.attackerRing.position.set(
        attackerPose.px,
        Math.max(0.0025, attackerPose.py + 0.0025),
        attackerPose.pz,
      );
      this.attackerRing.rotation.set(0, yaw, 0);
      this.attackerRing.scale.set(0.30 * pulse, 1, ((len * 0.66) / 0.096) * pulse);
      this.attackerRingMat.opacity = 0.62 + Math.sin(this.elapsedRealSec * 5.2) * 0.18;
    } else {
      this.attackerRing.visible = false;
    }

    for (let i = 0; i < this.elimRings.length; i++) {
      const ring = this.elimRings[i]!;
      const ep = elimPoses[i];
      if (!ep) {
        ring.visible = false;
        continue;
      }
      const fwdX = 2 * (ep.qx * ep.qz + ep.qw * ep.qy);
      const fwdZ = 1 - 2 * (ep.qx * ep.qx + ep.qy * ep.qy);
      const yaw = Math.atan2(fwdX, fwdZ);
      const len = getPenById(ep.penId).physics.length;
      const pulse = 1 + Math.sin(this.elapsedRealSec * 8.4) * 0.07;
      ring.visible = ep.py > this.desk.floorY - 0.1;
      ring.position.set(ep.px, ep.py + 0.003, ep.pz);
      ring.rotation.set(0, yaw, 0);
      ring.scale.set(0.34 * pulse, 1, ((len * 0.68) / 0.096) * pulse);
      (ring.material as THREE.MeshBasicMaterial).opacity = ep.hasFallen
        ? 0.55
        : 0.78 + Math.sin(this.elapsedRealSec * 8.4) * 0.18;
    }

    return poses;
  }

  private getTrackedElimPose(poses: ReplayPenPose[]): ReplayPenPose | null {
    const primaryElim = this.clip.eliminatedSeatIndices[0];
    if (primaryElim !== undefined) {
      const p = poses.find((x) => x.seatIndex === primaryElim);
      if (p) return p;
    }
    if (this.clip.attackerSeatIndex !== null) {
      return poses.find((x) => x.seatIndex === this.clip.attackerSeatIndex) ?? null;
    }
    return poses[0] ?? null;
  }

  private updateCamera(dt: number, poses: ReplayPenPose[], phase: ReplayPhase): void {
    const tracked = this.getTrackedElimPose(poses);
    const attacker =
      this.clip.attackerSeatIndex !== null
        ? poses.find((x) => x.seatIndex === this.clip.attackerSeatIndex) ?? null
        : null;

    if (this.cameraMode === 'free') {
      if (this.cameraPresetTransition && !this.userIsInteracting) {
        const a = 1 - Math.exp(-5.5 * dt);
        this.camera.position.lerp(this.desiredCamPos, a);
        this.controls.target.lerp(this.desiredTarget, a);
        if (this.camera.position.distanceTo(this.desiredCamPos) < 0.008) {
          this.cameraPresetTransition = false;
        }
      }
      return;
    }

    if (this.cameraMode === 'follow' && tracked) {
      this.toWorldFocus(tracked.px, tracked.py, tracked.pz, this.tmpVecA);
      if (this.hasLastTracked) {
        this.tmpVecB.subVectors(this.tmpVecA, this.lastTrackedPos);
        this.camera.position.add(this.tmpVecB);
        this.controls.target.add(this.tmpVecB);
      } else {
        this.controls.target.lerp(this.tmpVecA, 1 - Math.exp(-6 * dt));
      }
      this.lastTrackedPos.copy(this.tmpVecA);
      this.hasLastTracked = true;

      if (this.cameraPresetTransition && !this.userIsInteracting) {
        const a = 1 - Math.exp(-5.5 * dt);
        this.camera.position.lerp(this.desiredCamPos, a);
        this.controls.target.lerp(this.desiredTarget, a);
        if (this.camera.position.distanceTo(this.desiredCamPos) < 0.01) {
          this.cameraPresetTransition = false;
        }
      }
      return;
    }
    this.hasLastTracked = false;

    if (this.cameraMode === 'closeup') {
      this.toWorldFocus(this.clip.focusX, this.clip.focusY + 0.015, this.clip.focusZ, this.desiredTarget);
      const drift = Math.sin(this.elapsedRealSec * 0.45) * 0.14;
      this.desiredCamPos.set(
        this.desiredTarget.x + Math.sin(0.65 + drift) * 0.34,
        this.desiredTarget.y + 0.16,
        this.desiredTarget.z + Math.cos(0.65 + drift) * 0.34,
      );
      const a = 1 - Math.exp(-4.2 * dt);
      this.camera.position.lerp(this.desiredCamPos, a);
      this.controls.target.lerp(this.desiredTarget, a);
      return;
    }

    if (this.cameraMode === 'top') {
      this.toWorldFocus(this.clip.focusX * 0.35, 0, this.clip.focusZ * 0.35, this.desiredTarget);
      this.desiredCamPos.set(
        this.desiredTarget.x,
        this.desk.id === 'grand' ? 1.45 : 1.02,
        this.desiredTarget.z + 0.06,
      );
      const a = 1 - Math.exp(-5.0 * dt);
      this.camera.position.lerp(this.desiredCamPos, a);
      this.controls.target.lerp(this.desiredTarget, a);
      return;
    }

    if (this.cameraMode === 'side') {
      const f = tracked ?? attacker;
      const fx = f ? f.px * 0.55 : this.clip.focusX * 0.5;
      const fy = f ? Math.max(-0.18, f.py) : 0.02;
      const fz = f ? f.pz * 0.55 : this.clip.focusZ * 0.5;
      this.toWorldFocus(fx, fy, fz, this.desiredTarget);
      this.desiredCamPos.set(
        this.desiredTarget.x + 0.68,
        Math.max(0.05, this.desiredTarget.y + 0.08),
        this.desiredTarget.z + 0.18,
      );
      const a = 1 - Math.exp(-4.5 * dt);
      this.camera.position.lerp(this.desiredCamPos, a);
      this.controls.target.lerp(this.desiredTarget, a);
      return;
    }

    // Default: 4-phase Cinematic Orbit sweeping smoothly around the full 360° action!
    if (!this.paused) {
      const orbitRate =
        phase === 'impact'
          ? 0.42
          : phase === 'slow-motion'
            ? 0.92
            : phase === 'knockout'
              ? 0.58
              : 0.25;
      this.orbitAccumAngle += orbitRate * dt;
    }

    if (phase === 'impact') {
      this.toWorldFocus(this.clip.focusX, Math.max(0.01, this.clip.focusY), this.clip.focusZ, this.desiredTarget);
      const radius = 0.50;
      const elev = 0.24;
      this.desiredCamPos.set(
        this.desiredTarget.x + Math.sin(this.orbitAccumAngle) * radius,
        this.desiredTarget.y + elev,
        this.desiredTarget.z + Math.cos(this.orbitAccumAngle) * radius,
      );
    } else if (phase === 'slow-motion') {
      const cx =
        tracked && attacker
          ? (tracked.px + attacker.px) * 0.5
          : tracked
            ? tracked.px
            : this.clip.focusX;
      const cz =
        tracked && attacker
          ? (tracked.pz + attacker.pz) * 0.5
          : tracked
            ? tracked.pz
            : this.clip.focusZ;
      this.toWorldFocus(cx, 0.02, cz, this.desiredTarget);
      const radius = 0.60;
      const elev = 0.26 + Math.sin(this.orbitAccumAngle * 0.7) * 0.06;
      this.desiredCamPos.set(
        this.desiredTarget.x + Math.sin(this.orbitAccumAngle) * radius,
        this.desiredTarget.y + elev,
        this.desiredTarget.z + Math.cos(this.orbitAccumAngle) * radius,
      );
    } else if (phase === 'knockout' && tracked) {
      // Frame the falling eliminated pen while keeping attacker gently in composition when close
      const wx = attacker ? THREE.MathUtils.lerp(tracked.px, attacker.px, 0.22) : tracked.px;
      const wz = attacker ? THREE.MathUtils.lerp(tracked.pz, attacker.pz, 0.22) : tracked.pz;
      const wy = Math.max(-0.42, tracked.py * 0.85);
      this.toWorldFocus(wx, wy, wz, this.desiredTarget);
      const radius = 0.56;
      const elev = tracked.py < -0.1 ? 0.22 : 0.20;
      this.desiredCamPos.set(
        this.desiredTarget.x + Math.sin(this.orbitAccumAngle) * radius,
        this.desiredTarget.y + elev,
        this.desiredTarget.z + Math.cos(this.orbitAccumAngle) * radius,
      );
    } else {
      // Final Shot dramatic close-up / hero hold
      const fx = tracked ? tracked.px * 0.75 : this.clip.focusX;
      const fy = tracked ? Math.max(-0.35, tracked.py * 0.7) : 0.02;
      const fz = tracked ? tracked.pz * 0.75 : this.clip.focusZ;
      this.toWorldFocus(fx, fy, fz, this.desiredTarget);
      const radius = 0.64;
      this.desiredCamPos.set(
        this.desiredTarget.x + Math.sin(this.orbitAccumAngle) * radius,
        this.desiredTarget.y + 0.30,
        this.desiredTarget.z + Math.cos(this.orbitAccumAngle) * radius,
      );
    }

    const lerpRate = phase === 'impact' ? 4.4 : phase === 'knockout' ? 3.8 : 3.2;
    const alpha = 1 - Math.exp(-lerpRate * dt);
    this.camera.position.lerp(this.desiredCamPos, alpha);
    this.controls.target.lerp(this.desiredTarget, alpha);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
  }

  // ==================== Public Controls ====================

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.emitState(true);
  }

  togglePaused(): void {
    this.setPaused(!this.paused);
  }

  setSpeed(speed: ReplaySpeed): void {
    this.replaySpeed = speed;
    this.emitState(true);
  }

  setCameraMode(mode: ReplayCameraMode): void {
    this.cameraMode = mode;
    this.cameraPresetTransition = false;
    this.hasLastTracked = false;
    if (mode === 'follow') {
      const poses = sampleReplayClipAt(this.clip, this.replayTimeSec);
      const tracked = this.getTrackedElimPose(poses);
      if (tracked) {
        this.toWorldFocus(tracked.px, tracked.py, tracked.pz, this.desiredTarget);
        this.desiredCamPos.set(
          this.desiredTarget.x + Math.sin(this.orbitAccumAngle) * 0.44,
          Math.max(0.08, this.desiredTarget.y + 0.2),
          this.desiredTarget.z + Math.cos(this.orbitAccumAngle) * 0.44,
        );
        this.cameraPresetTransition = true;
      }
    }
    this.emitState(true);
  }

  cycleCameraMode(): void {
    const order: ReplayCameraMode[] = ['orbit', 'free', 'follow', 'closeup', 'top', 'side'];
    const idx = order.indexOf(this.cameraMode);
    this.setCameraMode(order[(idx + 1) % order.length]!);
  }

  resetCamera(): void {
    this.hasLastTracked = false;
    if (this.cameraMode === 'free') {
      this.toWorldFocus(this.clip.focusX * 0.5, 0.02, this.clip.focusZ * 0.5, this.desiredTarget);
      this.desiredCamPos.set(
        this.desiredTarget.x + 0.42,
        this.desiredTarget.y + 0.42,
        this.desiredTarget.z + 0.56,
      );
      this.cameraPresetTransition = true;
    } else if (this.cameraMode === 'follow') {
      this.setCameraMode('follow');
    } else {
      this.orbitAccumAngle = 0.55;
      this.setCameraMode('orbit');
    }
  }

  setDofEnabled(enabled: boolean): void {
    if (!this.dofSupported) return;
    this.dofEnabled = enabled;
    this.emitState(true);
  }

  restart(): void {
    this.replayTimeSec = 0;
    this.lastEventIdx = -1;
    this.holdRemaining = FINAL_HOLD_REAL_SEC;
    this.paused = false;
    this.orbitAccumAngle = 0.55;
    this.clearShockRings();
    this.applyPosesAt(0);
    this.emitState(true);
  }

  seek(progress01: number): void {
    const clamped = Math.max(0, Math.min(1, progress01));
    this.replayTimeSec = clamped * this.clip.durationSec;
    this.holdRemaining = FINAL_HOLD_REAL_SEC;
    this.lastEventIdx = -1;
    for (let i = 0; i < this.clip.events.length; i++) {
      if (this.clip.events[i]!.timeSec <= this.replayTimeSec) {
        this.lastEventIdx = i;
      }
    }
    this.applyPosesAt(this.replayTimeSec);
    this.emitState(true);
  }

  private emitState(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastEmitMs < 46) return;
    this.lastEmitMs = now;
    const holdingFinal = this.replayTimeSec >= this.clip.durationSec;
    const phase = getReplayPhaseAt(this.clip, this.replayTimeSec, holdingFinal);
    const showKnockoutBeat =
      phase === 'final-shot' &&
      this.clip.triggerKind !== 'impact';

    this.callbacks.onStateChange({
      active: true,
      clipLabel: this.clip.label,
      triggerKind: this.clip.triggerKind,
      phase,
      cameraMode: this.cameraMode,
      paused: this.paused,
      speed: this.replaySpeed,
      progress: Math.max(0, Math.min(1, this.replayTimeSec / Math.max(0.01, this.clip.durationSec))),
      currentTimeSec: this.replayTimeSec,
      durationSec: this.clip.durationSec,
      keyMomentProgress: this.clip.keyMomentProgress,
      knockoutProgress: this.clip.knockoutProgress,
      isDedicated3D: true,
      dofEnabled: this.dofEnabled,
      showKnockoutBeat,
    });
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.max(0, (nowMs - this.lastTimeMs) / 1000);
    this.lastTimeMs = nowMs;
    const dt = Math.min(rawDt, 0.05);
    this.elapsedRealSec += dt;

    if (!this.paused) {
      if (this.replayTimeSec < this.clip.durationSec) {
        this.replayTimeSec = Math.min(this.clip.durationSec, this.replayTimeSec + dt * this.replaySpeed);
      } else {
        this.holdRemaining -= dt;
        if (this.holdRemaining <= 0) {
          this.callbacks.onComplete();
          return;
        }
      }
    }

    const holdingFinal = this.replayTimeSec >= this.clip.durationSec;
    const phase = getReplayPhaseAt(this.clip, this.replayTimeSec, holdingFinal);
    const poses = this.applyPosesAt(this.replayTimeSec);

    // Trigger recorded impact FX & shock rings strictly once per pass
    if (!this.paused) {
      for (let i = this.lastEventIdx + 1; i < this.clip.events.length; i++) {
        const ev = this.clip.events[i]!;
        if (ev.timeSec > this.replayTimeSec) break;
        this.lastEventIdx = i;
        if (ev.kind === 'pen-pen') {
          this.fx.spawnImpact(ev.px, ev.py, ev.pz, ev.intensity);
          this.spawnShockRing(ev.px, ev.py, ev.pz, '#ffe082', 3.4 + ev.intensity * 3.0);
          this.impactShake = Math.min(0.016, this.impactShake + ev.intensity * 0.012);
          this.fovPunch = Math.min(2.6, this.fovPunch + ev.intensity * 2.0);
        } else if (ev.kind === 'fall') {
          this.spawnShockRing(ev.px, 0.004, ev.pz, '#ff725e', 4.8);
          this.fovPunch = Math.min(2.8, this.fovPunch + 1.5);
        }
        this.callbacks.onReplayEvent?.(ev, this.replaySpeed);
      }
    }

    this.updateCamera(dt, poses, phase);
    this.controls.update();

    // Floating dust drift
    const posAttr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.dustSeeds.length; i++) {
      const s = this.dustSeeds[i]!;
      const y = posAttr.getY(i);
      posAttr.setX(i, posAttr.getX(i) + Math.sin(this.elapsedRealSec * 0.28 + s) * 0.00016);
      posAttr.setY(i, y > 0.8 ? -0.15 : y + 0.0001);
    }
    posAttr.needsUpdate = true;

    this.updateShockRings(dt);
    const fxShake = this.fx.update(dt);

    if (this.fovPunch > 0.01) {
      this.fovPunch *= Math.exp(-7.5 * dt);
      this.camera.fov = this.baseFov - this.fovPunch;
      this.camera.updateProjectionMatrix();
    } else if (this.camera.fov !== this.baseFov) {
      this.fovPunch = 0;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }

    const totalShake = this.impactShake;
    this.impactShake *= Math.exp(-12 * dt);
    const sx = fxShake.shakeX + (Math.random() - 0.5) * totalShake;
    const sy = fxShake.shakeY + (Math.random() - 0.5) * totalShake;
    if (sx !== 0 || sy !== 0) {
      this.camera.position.x += sx;
      this.camera.position.y += sy;
    }

    if (this.dofEnabled && this.composer && this.bokehPass) {
      const focusDist = this.camera.position.distanceTo(this.controls.target);
      const uniforms = this.bokehPass.uniforms as Record<string, { value: number }>;
      if (uniforms.focus) {
        uniforms.focus.value = THREE.MathUtils.clamp(focusDist, 0.14, 2.5);
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    if (sx !== 0 || sy !== 0) {
      this.camera.position.x -= sx;
      this.camera.position.y -= sy;
    }

    this.emitState(false);
  };

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.removeEventListener('start', this.onControlsStartBound);
    this.controls.removeEventListener('end', this.onControlsEndBound);
    this.controls.dispose();
    this.renderer.domElement.removeEventListener('dblclick', this.onDoubleClickBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);

    this.clearShockRings();
    for (const bundle of this.penBundles.values()) {
      bundle.built.dispose();
    }
    this.penBundles.clear();
    this.fx.dispose();
    this.deskTextures.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    if (this.bokehPass) {
      this.bokehPass.dispose();
      this.bokehPass = null;
    }
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.renderer.dispose();
    try {
      this.renderer.forceContextLoss();
    } catch {
      // Safe on browsers that already released context
    }
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
