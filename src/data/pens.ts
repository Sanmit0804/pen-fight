export type PenNamingMode = 'LOOKALIKE' | 'REAL';

/**
 * Single-file switch for pen naming:
 * - 'LOOKALIKE': nostalgic lookalike names (default, safer for public release)
 * - 'REAL': exact classic Indian school pen brand names
 */
export const PEN_NAMING_MODE: PenNamingMode = 'LOOKALIKE';

export type PenId =
  | '045'
  | 'v5'
  | 'gripper'
  | 'megatop'
  | 'addgel'
  | 'vector'
  | 'octane'
  | 'writometer'
  | 'butterflow'
  | 'ocean'
  | 'racergel'
  | 'trimax';

export type PenColliderShape = 'cylinder' | 'triangular' | 'compound-cap-heavy';
export type PenSoundClass = 'plastic' | 'metal' | 'matte';

export interface PenMaterialDensities {
  /** Human-readable material label shown in the Compass Box */
  label: string;
  /** Effective barrel density in kg/m³ (includes hollow wall + ink refill) */
  barrel: number;
  /** Effective cap density in kg/m³ (high on weighted cap pens like MegaTop) */
  cap: number;
  /** Rubberized grip sleeve density in kg/m³ */
  grip: number;
  /** Tail plug / rear barrel cap density in kg/m³ */
  tail: number;
  /** Finial / cap top button density in kg/m³ */
  button: number;
  /** Solid pocket clip material density in kg/m³ (e.g. steel ~7850, ABS ~1050) */
  clip: number;
  /** Accent collar ring density in kg/m³ */
  collar: number;
}

export interface PenPhysicsSpec {
  shape: PenColliderShape;
  /** Full realistic pen length in meters (capped desk scale, ~15–19 cm) */
  length: number;
  /** Sleek pen barrel radius (or circumradius for triangular prism) in meters */
  radius: number;
  /** Real material densities (kg/m³) driving Rapier3D mass & inertia automatically from part volume! */
  density: PenMaterialDensities;
  /** Nominal reference mass (kg) derived from geometry × densities — kept in sync & verified by tests */
  mass: number;
  /** Base summary friction/restitution */
  friction: number;
  restitution: number;
  /** Gentle air drag; real deceleration comes from Coulomb & rolling friction */
  linearDamping: number;
  angularDamping: number;
  /** Cap radius multiplier relative to `radius` */
  capRadiusScale: number;
  /** Normalized cap length fraction of total length */
  capLengthRatio: number;
  /** Optional grip collar length fraction (0 = smooth barrel) */
  gripLengthRatio: number;
  /** Closed tapered tail-plug fraction at -Z (no fake cones!) */
  tailLengthRatio: number;
  /** Per-part physical friction & restitution */
  gripFriction: number;
  gripRestitution: number;
  barrelFriction: number;
  barrelRestitution: number;
  capFriction: number;
  capRestitution: number;
  tailFriction: number;
  tailRestitution: number;
  clipFriction: number;
  clipRestitution: number;
  /** Pocket clip geometry protruding from cap (+Y) */
  clipProtrusion: number;
  clipWidthRatio: number;
  clipLengthRatio: number;
  /** Subtle rounded lip catch nub at front tip of clip */
  clipLipHeight: number;
  /** Rolling resistance slowing pure axial spin on wood */
  rollingResistance: number;
  /** Static breakaway multiplier against small nudge forces */
  staticFrictionBoost: number;
}

export interface PenVisualSpec {
  barrelColor: string;
  barrelSecondary?: string;
  barrelMetalness: number;
  barrelRoughness: number;
  barrelOpacity?: number;
  capColor: string;
  capMetalness: number;
  capRoughness: number;
  clipColor: string;
  clipMetalness: number;
  gripColor: string;
  gripRoughness: number;
  tailColor: string;
  accentColor: string;
  inkColor: string;
  barrelPrint: string;
  photoTextureUrl?: string;
  translucentBarrel?: boolean;
  hasMeterTicks?: boolean;
}

export interface PenStatsDisplay {
  weight: number; // 1..5
  grip: number; // 1..5
  bounce: number; // 1..5
  stability: number; // 1..5
}

export interface PenDefinition {
  id: PenId;
  lookalikeName: string;
  realName: string;
  tagline: string;
  tradeoff: string;
  soundClass: PenSoundClass;
  physics: PenPhysicsSpec;
  visual: PenVisualSpec;
  stats: PenStatsDisplay;
}

export const PEN_ROSTER: readonly PenDefinition[] = [
  {
    id: '045',
    lookalikeName: 'R-045',
    realName: 'Reynolds 045',
    tagline: 'Balanced & predictable',
    tradeoff: 'Light plastic shifts easily against steel pens',
    soundClass: 'plastic',
    physics: {
      shape: 'cylinder',
      length: 0.162,
      radius: 0.0049,
      density: {
        label: 'ABS Plastic',
        barrel: 820,
        cap: 760,
        grip: 920,
        tail: 960,
        button: 980,
        clip: 1180,
        collar: 1400,
      },
      mass: 0.0106,
      friction: 0.28,
      restitution: 0.24,
      linearDamping: 0.34,
      angularDamping: 0.50,
      capRadiusScale: 1.07,
      capLengthRatio: 0.31,
      gripLengthRatio: 0.0,
      tailLengthRatio: 0.06,
      gripFriction: 0.30,
      gripRestitution: 0.22,
      barrelFriction: 0.26,
      barrelRestitution: 0.24,
      capFriction: 0.30,
      capRestitution: 0.24,
      tailFriction: 0.28,
      tailRestitution: 0.22,
      clipFriction: 0.54,
      clipRestitution: 0.20,
      clipProtrusion: 0.0029,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0014,
      rollingResistance: 0.016,
      staticFrictionBoost: 1.24,
    },
    visual: {
      barrelColor: '#f2efe7',
      barrelSecondary: '#1c4da1',
      barrelMetalness: 0.04,
      barrelRoughness: 0.26,
      capColor: '#1a4a9e',
      capMetalness: 0.08,
      capRoughness: 0.24,
      clipColor: '#194594',
      clipMetalness: 0.14,
      gripColor: '#e7e4dc',
      gripRoughness: 0.36,
      tailColor: '#1a4a9e',
      accentColor: '#1c4da1',
      inkColor: '#122c6b',
      barrelPrint: '045 FINE',
    },
    stats: { weight: 2, grip: 3, bounce: 3, stability: 3 },
  },
  {
    id: 'v5',
    lookalikeName: 'Pilot-V5',
    realName: 'Pilot V5',
    tagline: 'Smooth liquid-ink glide',
    tradeoff: 'Slides further — steel clip brakes if flipped',
    soundClass: 'plastic',
    physics: {
      shape: 'cylinder',
      length: 0.158,
      radius: 0.0050,
      density: {
        label: 'Liquid-Ink Resin',
        barrel: 980,
        cap: 880,
        grip: 980,
        tail: 1120,
        button: 1650,
        clip: 7850,
        collar: 7850,
      },
      mass: 0.0154,
      friction: 0.19,
      restitution: 0.27,
      linearDamping: 0.24,
      angularDamping: 0.34,
      capRadiusScale: 1.07,
      capLengthRatio: 0.34,
      gripLengthRatio: 0.0,
      tailLengthRatio: 0.055,
      gripFriction: 0.20,
      gripRestitution: 0.25,
      barrelFriction: 0.17,
      barrelRestitution: 0.28,
      capFriction: 0.20,
      capRestitution: 0.26,
      tailFriction: 0.19,
      tailRestitution: 0.26,
      clipFriction: 0.62,
      clipRestitution: 0.24,
      clipProtrusion: 0.0033,
      clipWidthRatio: 0.48,
      clipLengthRatio: 0.80,
      clipLipHeight: 0.0016,
      rollingResistance: 0.011,
      staticFrictionBoost: 1.18,
    },
    visual: {
      barrelColor: '#1d4c8c',
      barrelSecondary: '#cfd7e2',
      barrelMetalness: 0.18,
      barrelRoughness: 0.18,
      capColor: '#194075',
      capMetalness: 0.24,
      capRoughness: 0.20,
      clipColor: '#d3dae2',
      clipMetalness: 0.92,
      gripColor: '#194075',
      gripRoughness: 0.24,
      tailColor: '#163868',
      accentColor: '#dce3ec',
      inkColor: '#0e2854',
      barrelPrint: 'HI-TEC V5',
    },
    stats: { weight: 3, grip: 1, bounce: 3, stability: 2 },
  },
  {
    id: 'gripper',
    lookalikeName: 'C-Gripper',
    realName: 'Cello Gripper',
    tagline: 'Rubber grip & control',
    tradeoff: 'Needs a firmer flick to cross the desk',
    soundClass: 'matte',
    physics: {
      shape: 'cylinder',
      length: 0.160,
      radius: 0.0052,
      density: {
        label: 'PC + Rubber Grip',
        barrel: 920,
        cap: 820,
        grip: 1280,
        tail: 1020,
        button: 1120,
        clip: 7850,
        collar: 2400,
      },
      mass: 0.0155,
      friction: 0.45,
      restitution: 0.18,
      linearDamping: 0.48,
      angularDamping: 0.84,
      capRadiusScale: 1.07,
      capLengthRatio: 0.30,
      gripLengthRatio: 0.24,
      tailLengthRatio: 0.055,
      gripFriction: 0.68,
      gripRestitution: 0.14,
      barrelFriction: 0.32,
      barrelRestitution: 0.20,
      capFriction: 0.34,
      capRestitution: 0.20,
      tailFriction: 0.30,
      tailRestitution: 0.20,
      clipFriction: 0.60,
      clipRestitution: 0.20,
      clipProtrusion: 0.0031,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0015,
      rollingResistance: 0.025,
      staticFrictionBoost: 1.36,
    },
    visual: {
      barrelColor: '#b7c7d9',
      barrelSecondary: '#1f5094',
      barrelMetalness: 0.10,
      barrelRoughness: 0.28,
      barrelOpacity: 0.86,
      capColor: '#1d4d92',
      capMetalness: 0.14,
      capRoughness: 0.24,
      clipColor: '#cdd5de',
      clipMetalness: 0.88,
      gripColor: '#183f78',
      gripRoughness: 0.90,
      tailColor: '#1d4d92',
      accentColor: '#9fb8d8',
      inkColor: '#122f68',
      barrelPrint: 'GRIPPER',
      translucentBarrel: true,
    },
    stats: { weight: 3, grip: 5, bounce: 2, stability: 4 },
  },
  {
    id: 'megatop',
    lookalikeName: 'MegaTop',
    realName: 'Montex Megatop',
    tagline: 'Weighted cap · loves to spin',
    tradeoff: 'Top-heavy cap curves shots off straight lines',
    soundClass: 'plastic',
    physics: {
      shape: 'compound-cap-heavy',
      length: 0.164,
      radius: 0.0052,
      density: {
        label: 'Weighted-Cap Resin',
        barrel: 660,
        cap: 1920,
        grip: 1020,
        tail: 780,
        button: 2400,
        clip: 7850,
        collar: 2600,
      },
      mass: 0.0206,
      friction: 0.29,
      restitution: 0.24,
      linearDamping: 0.34,
      angularDamping: 0.44,
      capRadiusScale: 1.18,
      capLengthRatio: 0.35,
      gripLengthRatio: 0.14,
      tailLengthRatio: 0.05,
      gripFriction: 0.48,
      gripRestitution: 0.18,
      barrelFriction: 0.26,
      barrelRestitution: 0.24,
      capFriction: 0.31,
      capRestitution: 0.26,
      tailFriction: 0.26,
      tailRestitution: 0.22,
      clipFriction: 0.64,
      clipRestitution: 0.22,
      clipProtrusion: 0.0036,
      clipWidthRatio: 0.50,
      clipLengthRatio: 0.80,
      clipLipHeight: 0.0017,
      rollingResistance: 0.015,
      staticFrictionBoost: 1.24,
    },
    visual: {
      barrelColor: '#22354f',
      barrelSecondary: '#c43e2d',
      barrelMetalness: 0.18,
      barrelRoughness: 0.22,
      capColor: '#b43025',
      capMetalness: 0.24,
      capRoughness: 0.20,
      clipColor: '#d7dde4',
      clipMetalness: 0.90,
      gripColor: '#1d2633',
      gripRoughness: 0.80,
      tailColor: '#1a273b',
      accentColor: '#e0a93e',
      inkColor: '#172d5e',
      barrelPrint: 'MEGATOP',
    },
    stats: { weight: 4, grip: 3, bounce: 3, stability: 2 },
  },
  {
    id: 'addgel',
    lookalikeName: 'Add-Gel',
    realName: 'Add Gel',
    tagline: 'Planted & firm shove',
    tradeoff: 'Shorter glide on soft flicks',
    soundClass: 'matte',
    physics: {
      shape: 'cylinder',
      length: 0.160,
      radius: 0.0054,
      density: {
        label: 'Dense Gel Polymer',
        barrel: 920,
        cap: 860,
        grip: 1120,
        tail: 1020,
        button: 1800,
        clip: 7850,
        collar: 2400,
      },
      mass: 0.0160,
      friction: 0.37,
      restitution: 0.18,
      linearDamping: 0.42,
      angularDamping: 0.68,
      capRadiusScale: 1.07,
      capLengthRatio: 0.31,
      gripLengthRatio: 0.16,
      tailLengthRatio: 0.055,
      gripFriction: 0.58,
      gripRestitution: 0.16,
      barrelFriction: 0.33,
      barrelRestitution: 0.18,
      capFriction: 0.35,
      capRestitution: 0.20,
      tailFriction: 0.30,
      tailRestitution: 0.20,
      clipFriction: 0.60,
      clipRestitution: 0.22,
      clipProtrusion: 0.0031,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0015,
      rollingResistance: 0.020,
      staticFrictionBoost: 1.30,
    },
    visual: {
      barrelColor: '#1d5a59',
      barrelSecondary: '#d4b362',
      barrelMetalness: 0.14,
      barrelRoughness: 0.26,
      capColor: '#164847',
      capMetalness: 0.20,
      capRoughness: 0.22,
      clipColor: '#d6be78',
      clipMetalness: 0.88,
      gripColor: '#123635',
      gripRoughness: 0.78,
      tailColor: '#164847',
      accentColor: '#d4b362',
      inkColor: '#123160',
      barrelPrint: 'ADD-GEL',
    },
    stats: { weight: 3, grip: 4, bounce: 2, stability: 4 },
  },
  {
    id: 'vector',
    lookalikeName: 'P-Vector',
    realName: 'Parker Vector',
    tagline: 'Brushed stainless steel ram',
    tradeoff: 'Heavy metal momentum & bold arrow clip catch hard',
    soundClass: 'metal',
    physics: {
      shape: 'cylinder',
      length: 0.152,
      radius: 0.0052,
      density: {
        label: 'Stainless Steel',
        barrel: 1720,
        cap: 1900,
        grip: 1800,
        tail: 2800,
        button: 4200,
        clip: 7850,
        collar: 7850,
      },
      mass: 0.0285,
      friction: 0.23,
      restitution: 0.32,
      linearDamping: 0.26,
      angularDamping: 0.38,
      capRadiusScale: 1.09,
      capLengthRatio: 0.36,
      gripLengthRatio: 0.0,
      tailLengthRatio: 0.05,
      gripFriction: 0.25,
      gripRestitution: 0.28,
      barrelFriction: 0.21,
      barrelRestitution: 0.32,
      capFriction: 0.23,
      capRestitution: 0.34,
      tailFriction: 0.20,
      tailRestitution: 0.34,
      clipFriction: 0.66,
      clipRestitution: 0.30,
      clipProtrusion: 0.0038,
      clipWidthRatio: 0.54,
      clipLengthRatio: 0.84,
      clipLipHeight: 0.0019,
      rollingResistance: 0.012,
      staticFrictionBoost: 1.28,
    },
    visual: {
      barrelColor: '#b9bfc7',
      barrelSecondary: '#20242a',
      barrelMetalness: 0.90,
      barrelRoughness: 0.22,
      capColor: '#c5cad1',
      capMetalness: 0.94,
      capRoughness: 0.18,
      clipColor: '#e4e8ed',
      clipMetalness: 0.96,
      gripColor: '#22262c',
      gripRoughness: 0.42,
      tailColor: '#a6adb5',
      accentColor: '#2a2e36',
      inkColor: '#0e244c',
      barrelPrint: 'VECTOR SS',
    },
    stats: { weight: 5, grip: 2, bounce: 4, stability: 3 },
  },
  {
    id: 'octane',
    lookalikeName: 'Octane',
    realName: 'Classmate Octane',
    tagline: 'Light & nimble gel pen',
    tradeoff: 'Gets shoved easily by denser pens',
    soundClass: 'plastic',
    physics: {
      shape: 'cylinder',
      length: 0.156,
      radius: 0.0047,
      density: {
        label: 'Light PP Plastic',
        barrel: 760,
        cap: 700,
        grip: 960,
        tail: 840,
        button: 900,
        clip: 1080,
        collar: 1200,
      },
      mass: 0.0092,
      friction: 0.25,
      restitution: 0.30,
      linearDamping: 0.32,
      angularDamping: 0.46,
      capRadiusScale: 1.07,
      capLengthRatio: 0.30,
      gripLengthRatio: 0.18,
      tailLengthRatio: 0.06,
      gripFriction: 0.46,
      gripRestitution: 0.22,
      barrelFriction: 0.23,
      barrelRestitution: 0.30,
      capFriction: 0.26,
      capRestitution: 0.28,
      tailFriction: 0.24,
      tailRestitution: 0.26,
      clipFriction: 0.52,
      clipRestitution: 0.24,
      clipProtrusion: 0.0028,
      clipWidthRatio: 0.44,
      clipLengthRatio: 0.74,
      clipLipHeight: 0.0013,
      rollingResistance: 0.015,
      staticFrictionBoost: 1.20,
    },
    visual: {
      barrelColor: '#eef2f6',
      barrelSecondary: '#ef6b2d',
      barrelMetalness: 0.06,
      barrelRoughness: 0.24,
      capColor: '#1f6bd3',
      capMetalness: 0.12,
      capRoughness: 0.20,
      clipColor: '#f1f4f8',
      clipMetalness: 0.24,
      gripColor: '#ef6b2d',
      gripRoughness: 0.68,
      tailColor: '#1f6bd3',
      accentColor: '#1f6bd3',
      inkColor: '#123980',
      barrelPrint: 'OCTANE',
    },
    stats: { weight: 1, grip: 2, bounce: 4, stability: 2 },
  },
  {
    id: 'writometer',
    lookalikeName: 'Writo-Meter',
    realName: 'Flair Writometer',
    tagline: 'Extra-long slim glider',
    tradeoff: 'Long barrel needs more desk room to brake',
    soundClass: 'plastic',
    physics: {
      shape: 'cylinder',
      length: 0.186,
      radius: 0.0046,
      density: {
        label: 'Clear Acrylic + Ink',
        barrel: 1020,
        cap: 820,
        grip: 960,
        tail: 1080,
        button: 1120,
        clip: 1180,
        collar: 1400,
      },
      mass: 0.0126,
      friction: 0.20,
      restitution: 0.22,
      linearDamping: 0.24,
      angularDamping: 0.36,
      capRadiusScale: 1.07,
      capLengthRatio: 0.25,
      gripLengthRatio: 0.0,
      tailLengthRatio: 0.055,
      gripFriction: 0.22,
      gripRestitution: 0.22,
      barrelFriction: 0.18,
      barrelRestitution: 0.22,
      capFriction: 0.23,
      capRestitution: 0.22,
      tailFriction: 0.21,
      tailRestitution: 0.22,
      clipFriction: 0.54,
      clipRestitution: 0.18,
      clipProtrusion: 0.0028,
      clipWidthRatio: 0.44,
      clipLengthRatio: 0.76,
      clipLipHeight: 0.0013,
      rollingResistance: 0.011,
      staticFrictionBoost: 1.20,
    },
    visual: {
      barrelColor: '#dce5ee',
      barrelSecondary: '#1f539e',
      barrelMetalness: 0.08,
      barrelRoughness: 0.14,
      barrelOpacity: 0.68,
      capColor: '#1f5096',
      capMetalness: 0.10,
      capRoughness: 0.20,
      clipColor: '#1f5096',
      clipMetalness: 0.18,
      gripColor: '#ccd6e0',
      gripRoughness: 0.24,
      tailColor: '#d03a2f',
      accentColor: '#d63e32',
      inkColor: '#153a7a',
      barrelPrint: 'WRITO 10KM',
      translucentBarrel: true,
      hasMeterTicks: true,
    },
    stats: { weight: 2, grip: 1, bounce: 3, stability: 3 },
  },
  {
    id: 'butterflow',
    lookalikeName: 'Butter-Flow',
    realName: 'Cello Butterflow',
    tagline: 'Calm low-bounce balance',
    tradeoff: 'Softer snap on sharp carom shots',
    soundClass: 'matte',
    physics: {
      shape: 'cylinder',
      length: 0.162,
      radius: 0.0054,
      density: {
        label: 'Matte ABS + Brass',
        barrel: 880,
        cap: 820,
        grip: 1080,
        tail: 960,
        button: 1800,
        clip: 7850,
        collar: 2200,
      },
      mass: 0.0158,
      friction: 0.34,
      restitution: 0.13,
      linearDamping: 0.40,
      angularDamping: 0.62,
      capRadiusScale: 1.06,
      capLengthRatio: 0.31,
      gripLengthRatio: 0.18,
      tailLengthRatio: 0.055,
      gripFriction: 0.52,
      gripRestitution: 0.12,
      barrelFriction: 0.31,
      barrelRestitution: 0.13,
      capFriction: 0.33,
      capRestitution: 0.14,
      tailFriction: 0.29,
      tailRestitution: 0.14,
      clipFriction: 0.58,
      clipRestitution: 0.18,
      clipProtrusion: 0.0030,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0014,
      rollingResistance: 0.018,
      staticFrictionBoost: 1.28,
    },
    visual: {
      barrelColor: '#233b72',
      barrelSecondary: '#d8dde6',
      barrelMetalness: 0.18,
      barrelRoughness: 0.32,
      capColor: '#1d3262',
      capMetalness: 0.22,
      capRoughness: 0.26,
      clipColor: '#d8bc6e',
      clipMetalness: 0.88,
      gripColor: '#19294d',
      gripRoughness: 0.72,
      tailColor: '#19294d',
      accentColor: '#d8bc6e',
      inkColor: '#122959',
      barrelPrint: 'BUTTERFLOW',
    },
    stats: { weight: 3, grip: 3, bounce: 1, stability: 4 },
  },
  {
    id: 'ocean',
    lookalikeName: 'L-Ocean',
    realName: 'Linc Ocean',
    tagline: 'Glossy & lively bounce',
    tradeoff: 'Sideways deflections are harder to predict',
    soundClass: 'plastic',
    physics: {
      shape: 'cylinder',
      length: 0.160,
      radius: 0.0050,
      density: {
        label: 'Glossy PC + Chrome',
        barrel: 960,
        cap: 880,
        grip: 1080,
        tail: 1040,
        button: 1400,
        clip: 7850,
        collar: 2200,
      },
      mass: 0.0140,
      friction: 0.24,
      restitution: 0.46,
      linearDamping: 0.30,
      angularDamping: 0.40,
      capRadiusScale: 1.07,
      capLengthRatio: 0.30,
      gripLengthRatio: 0.12,
      tailLengthRatio: 0.055,
      gripFriction: 0.38,
      gripRestitution: 0.36,
      barrelFriction: 0.21,
      barrelRestitution: 0.48,
      capFriction: 0.25,
      capRestitution: 0.44,
      tailFriction: 0.22,
      tailRestitution: 0.40,
      clipFriction: 0.56,
      clipRestitution: 0.32,
      clipProtrusion: 0.0031,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0015,
      rollingResistance: 0.013,
      staticFrictionBoost: 1.20,
    },
    visual: {
      barrelColor: '#127d87',
      barrelSecondary: '#58c9c7',
      barrelMetalness: 0.22,
      barrelRoughness: 0.14,
      barrelOpacity: 0.88,
      capColor: '#0e666e',
      capMetalness: 0.26,
      capRoughness: 0.14,
      clipColor: '#d5dde3',
      clipMetalness: 0.90,
      gripColor: '#0f5c63',
      gripRoughness: 0.42,
      tailColor: '#0e666e',
      accentColor: '#69deda',
      inkColor: '#0f365c',
      barrelPrint: 'L-OCEAN',
      translucentBarrel: true,
    },
    stats: { weight: 3, grip: 2, bounce: 5, stability: 2 },
  },
  {
    id: 'racergel',
    lookalikeName: 'Racer-Gel',
    realName: 'Reynolds Racer Gel',
    tagline: 'Wide planted rubber grip',
    tradeoff: 'Higher drag demands stronger follow-through',
    soundClass: 'matte',
    physics: {
      shape: 'cylinder',
      length: 0.163,
      radius: 0.0056,
      density: {
        label: 'ABS + Thick Rubber',
        barrel: 880,
        cap: 820,
        grip: 1240,
        tail: 960,
        button: 1080,
        clip: 7850,
        collar: 1900,
      },
      mass: 0.0178,
      friction: 0.50,
      restitution: 0.16,
      linearDamping: 0.52,
      angularDamping: 0.88,
      capRadiusScale: 1.07,
      capLengthRatio: 0.30,
      gripLengthRatio: 0.26,
      tailLengthRatio: 0.055,
      gripFriction: 0.74,
      gripRestitution: 0.12,
      barrelFriction: 0.36,
      barrelRestitution: 0.18,
      capFriction: 0.38,
      capRestitution: 0.18,
      tailFriction: 0.34,
      tailRestitution: 0.18,
      clipFriction: 0.62,
      clipRestitution: 0.18,
      clipProtrusion: 0.0031,
      clipWidthRatio: 0.46,
      clipLengthRatio: 0.78,
      clipLipHeight: 0.0015,
      rollingResistance: 0.028,
      staticFrictionBoost: 1.40,
    },
    visual: {
      barrelColor: '#a3222b',
      barrelSecondary: '#20242c',
      barrelMetalness: 0.12,
      barrelRoughness: 0.28,
      capColor: '#8d1b23',
      capMetalness: 0.16,
      capRoughness: 0.24,
      clipColor: '#ced4dc',
      clipMetalness: 0.86,
      gripColor: '#1f232a',
      gripRoughness: 0.92,
      tailColor: '#1f232a',
      accentColor: '#e5e8ec',
      inkColor: '#1d2d5e',
      barrelPrint: 'RACER GEL',
    },
    stats: { weight: 4, grip: 5, bounce: 1, stability: 4 },
  },
  {
    id: 'trimax',
    lookalikeName: 'Tri-Max',
    realName: 'Reynolds Trimax',
    tagline: 'Triangular · resists roll',
    tradeoff: 'Lighter than steel P-Vector, wider flat face',
    soundClass: 'matte',
    physics: {
      shape: 'triangular',
      length: 0.166,
      radius: 0.0067,
      density: {
        label: 'Matte Composite',
        barrel: 1020,
        cap: 920,
        grip: 1120,
        tail: 1060,
        button: 1800,
        clip: 7850,
        collar: 2400,
      },
      mass: 0.0172,
      friction: 0.28,
      restitution: 0.20,
      linearDamping: 0.34,
      angularDamping: 0.70,
      capRadiusScale: 1.07,
      capLengthRatio: 0.33,
      gripLengthRatio: 0.16,
      tailLengthRatio: 0.055,
      gripFriction: 0.44,
      gripRestitution: 0.16,
      barrelFriction: 0.26,
      barrelRestitution: 0.20,
      capFriction: 0.29,
      capRestitution: 0.22,
      tailFriction: 0.26,
      tailRestitution: 0.20,
      clipFriction: 0.65,
      clipRestitution: 0.22,
      clipProtrusion: 0.0036,
      clipWidthRatio: 0.48,
      clipLengthRatio: 0.80,
      clipLipHeight: 0.0017,
      rollingResistance: 0.042,
      staticFrictionBoost: 1.32,
    },
    visual: {
      barrelColor: '#1b3e7c',
      barrelSecondary: '#c7cfd9',
      barrelMetalness: 0.28,
      barrelRoughness: 0.26,
      capColor: '#17356a',
      capMetalness: 0.34,
      capRoughness: 0.22,
      clipColor: '#d9dfe6',
      clipMetalness: 0.92,
      gripColor: '#162849',
      gripRoughness: 0.65,
      tailColor: '#162849',
      accentColor: '#cf342a',
      inkColor: '#133166',
      barrelPrint: 'TRI-MAX',
    },
    stats: { weight: 3, grip: 3, bounce: 2, stability: 5 },
  },
] as const;

export const PEN_BY_ID: Record<PenId, PenDefinition> = Object.fromEntries(
  PEN_ROSTER.map((p) => [p.id, p]),
) as Record<PenId, PenDefinition>;

export function getPenDisplayName(pen: PenDefinition, mode: PenNamingMode = PEN_NAMING_MODE): string {
  return mode === 'REAL' ? pen.realName : pen.lookalikeName;
}

export function getPenById(id: string): PenDefinition {
  if (id in PEN_BY_ID) {
    return PEN_BY_ID[id as PenId];
  }
  return PEN_ROSTER[0]!;
}

export const DEFAULT_SEAT_PENS: readonly PenId[] = [
  '045',
  'trimax',
  'vector',
  'racergel',
  'v5',
  'megatop',
];
