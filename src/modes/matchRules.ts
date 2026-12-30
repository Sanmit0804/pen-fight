import { getPenById } from '@/data/pens';
import type { HouseRules } from '@/data/rules';
import { getPenWorldEndpoints } from '@/engine/physics/physicsWorld';
import type { DeskSpec, PenBodyTransform } from '@/engine/physics/types';
import type { MatchSeat, RoundOutcome } from './types';

/**
 * Evaluate which surviving pens are considered OUT under the active Edge Rule.
 * Returns seat indices newly out this shot, ordered by fall time when available.
 */
export function evaluateOutSeats(
  transforms: PenBodyTransform[],
  droppedOrder: number[],
  alreadyEliminated: ReadonlySet<number>,
  desk: DeskSpec,
  rules: HouseRules,
): number[] {
  const halfW = desk.width * 0.5;
  const halfD = desk.depth * 0.5;
  const newlyOut: number[] = [];

  const pushUnique = (seat: number) => {
    if (!alreadyEliminated.has(seat) && !newlyOut.includes(seat)) {
      newlyOut.push(seat);
    }
  };

  // First record actual physical falls in exact drop order (always out under every edge rule)
  for (const seat of droppedOrder) {
    pushUnique(seat);
  }
  for (const t of transforms) {
    if (t.hasFallen) {
      pushUnique(t.seatIndex);
    }
  }

  if (rules.edgeRule === 'centre') {
    for (const t of transforms) {
      if (alreadyEliminated.has(t.seatIndex) || newlyOut.includes(t.seatIndex)) continue;
      if (Math.abs(t.position.x) > halfW || Math.abs(t.position.z) > halfD) {
        pushUnique(t.seatIndex);
      }
    }
  } else if (rules.edgeRule === 'overhang') {
    for (const t of transforms) {
      if (alreadyEliminated.has(t.seatIndex) || newlyOut.includes(t.seatIndex)) continue;
      const pen = getPenById(t.penId);
      const { nib, cap } = getPenWorldEndpoints(t, pen);
      const nibOut = Math.abs(nib.x) > halfW || Math.abs(nib.z) > halfD;
      const capOut = Math.abs(cap.x) > halfW || Math.abs(cap.z) > halfD;
      if (nibOut || capOut) {
        pushUnique(t.seatIndex);
      }
    }
  }

  return newlyOut;
}

/**
 * Pure rule evaluation after a shot settles.
 * Handles:
 * - 2-player Duel (Self-Out, Opponent-Out, Double-Out Replay vs Shooter-Loses)
 * - 3–6 player Last Pen Standing (eliminates fallen pens, skips knocked-out seats,
 *   replays if last surviving pens drop simultaneously or Shooter-Loses awards survivor)
 */
export function resolveShotOutcome(
  seats: MatchSeat[],
  shooterSeatIndex: number,
  transforms: PenBodyTransform[],
  droppedOrder: number[],
  desk: DeskSpec,
  rules: HouseRules,
): RoundOutcome {
  const alreadyEliminated = new Set(seats.filter((s) => s.eliminated).map((s) => s.seatIndex));
  const newlyEliminated = evaluateOutSeats(transforms, droppedOrder, alreadyEliminated, desk, rules);

  const survivors = seats
    .filter((s) => !alreadyEliminated.has(s.seatIndex) && !newlyEliminated.includes(s.seatIndex))
    .map((s) => s.seatIndex);

  const shooterName = seats.find((s) => s.seatIndex === shooterSeatIndex)?.name ?? 'Shooter';

  // Nobody went out -> round continues
  if (newlyEliminated.length === 0) {
    return {
      kind: 'continue',
      winnerSeatIndex: null,
      loserSeatIndex: null,
      newlyEliminated: [],
      message: '',
    };
  }

  // All remaining pens went out simultaneously (double-out or multi-out wipe)
  if (survivors.length === 0) {
    if (rules.doubleOutRule === 'shooter-loses' && newlyEliminated.length >= 2) {
      // Shooter loses tie-breaker; pick non-shooter (in 2P, the opponent; in multi, last-falling non-shooter)
      const nonShooters = newlyEliminated.filter((idx) => idx !== shooterSeatIndex);
      const winnerIdx = nonShooters[nonShooters.length - 1] ?? null;
      const winnerName = seats.find((s) => s.seatIndex === winnerIdx)?.name ?? 'Opponent';
      return {
        kind: 'winner',
        winnerSeatIndex: winnerIdx,
        loserSeatIndex: shooterSeatIndex,
        newlyEliminated,
        message: `Double-out! ${shooterName} went out too — point to ${winnerName}.`,
      };
    }
    return {
      kind: 'double-out-replay',
      winnerSeatIndex: null,
      loserSeatIndex: null,
      newlyEliminated,
      message: 'Double-out! Replay the round.',
    };
  }

  // Exactly one survivor remains -> round win!
  if (survivors.length === 1) {
    const winnerSeatIndex = survivors[0]!;
    const winnerName = seats.find((s) => s.seatIndex === winnerSeatIndex)?.name ?? 'Winner';
    const shooterSelfOut =
      seats.length === 2 && newlyEliminated.length === 1 && newlyEliminated[0] === shooterSeatIndex;

    if (shooterSelfOut) {
      return {
        kind: 'self-out',
        winnerSeatIndex,
        loserSeatIndex: shooterSeatIndex,
        newlyEliminated,
        message: `Self-out! ${shooterName} slipped off — point to ${winnerName}.`,
      };
    }

    return {
      kind: 'winner',
      winnerSeatIndex,
      loserSeatIndex: newlyEliminated[0] ?? null,
      newlyEliminated,
      message: `${winnerName} wins the round!`,
    };
  }

  // 2+ survivors remain (3–6P Last Pen Standing continues!)
  const outNames = newlyEliminated
    .map((idx) => seats.find((s) => s.seatIndex === idx)?.name ?? `Seat ${idx + 1}`)
    .join(', ');
  return {
    kind: 'continue',
    winnerSeatIndex: null,
    loserSeatIndex: null,
    newlyEliminated,
    message: `${outNames} knocked out! ${survivors.length} pens left.`,
  };
}

/**
 * Find the next active surviving seat in clockwise order, skipping eliminated seats.
 */
export function getNextTurnSeatIndex(
  seats: MatchSeat[],
  currentSeatIndex: number,
  extraEliminated: ReadonlySet<number> = new Set(),
): number {
  const n = seats.length;
  for (let step = 1; step <= n; step++) {
    const idx = (currentSeatIndex + step) % n;
    const seat = seats[idx];
    if (seat && !seat.eliminated && !extraEliminated.has(seat.seatIndex)) {
      return seat.seatIndex;
    }
  }
  return currentSeatIndex;
}

/**
 * Rotate opening shooter sequentially after each completed round.
 */
export function getNextOpeningSeatIndex(playerCount: number, currentOpening: number): number {
  return (currentOpening + 1) % playerCount;
}

/**
 * Check if any player reached the match win target.
 */
export function getMatchWinnerSeatIndex(seats: MatchSeat[], targetWins: number): number | null {
  for (const seat of seats) {
    if (seat.wins >= targetWins) {
      return seat.seatIndex;
    }
  }
  return null;
}
