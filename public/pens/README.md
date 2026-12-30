# Real Pen Texture Drop-In (`public/pens/`)

All 12 pens render procedurally as detailed 3D PBR models out of the box.
To swap any pen to a real photographed barrel wrap:

1. Place a seamless horizontal barrel texture PNG/JPG/WebP here (recommended `1024×256` px, transparent background not required).
2. Name it to match the pen ID in `src/data/pens.ts`, e.g.:
   - `045.png`
   - `v5.png`
   - `gripper.png`
   - `megatop.png`
   - `addgel.png`
   - `vector.png`
   - `octane.png`
   - `writometer.png`
   - `butterflow.png`
   - `ocean.png`
   - `racergel.png`
   - `trimax.png`
3. Set `photoTextureUrl: '/pens/<id>.png'` on the corresponding entry inside `src/data/pens.ts`.

The 3D pen builder automatically maps it onto the barrel cylinder or triangular prism while keeping the cap, clip, grip rings, and nib intact.
