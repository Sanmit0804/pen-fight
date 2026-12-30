export const THOUGHTS_FOR_THE_DAY: readonly string[] = [
  'Silence is golden — unless the teacher leaves.',
  'Last bench sees everything first.',
  'Do not flick when PT sir walks past.',
  'Work hard, keep your pen on the wood.',
  'Every champion started with an R-045.',
  'Borrow a rubber, lose a match.',
  'Bell rings in two minutes. Make it count.',
  'A steady wrist beats a heavy pocket.',
  'Keep eyes on the desk, ears on the corridor.',
  'Geometry box is not just for triangles.',
  'Mind the ink stain near the left corner.',
  'Patience wins more rounds than anger.',
];

export function pickThought(seed: number): string {
  const idx = Math.abs(Math.floor(seed)) % THOUGHTS_FOR_THE_DAY.length;
  return THOUGHTS_FOR_THE_DAY[idx] ?? THOUGHTS_FOR_THE_DAY[0]!;
}
