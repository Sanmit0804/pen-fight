import { describe, expect, it } from 'vitest';
import { STANDARD_DESK } from '@/engine/physics/constants';
import type { PenBodyTransform } from '@/engine/physics/types';
import {
  getMatchWinnerSeatIndex,
  getNextOpeningSeatIndex,
  getNextTurnSeatIndex,
  resolveShotOutcome,
} from './matchRules';
import type { MatchSeat } from './types';
import { generateRoomCode, isValidRoomCode, normalizeRoomCode, parseEntryQuery } from '@/utils/roomCode';
import { validateDisplayName } from '@/utils/sanitize';

function makeSeat(seatIndex: number, name: string, eliminated = false, wins = 0): MatchSeat {
  return {
    seatIndex,
    playerId: `p-${seatIndex}`,
    name,
    penId: '045',
    wins,
    seriesWins: 0,
    eliminated,
    connected: true,
    ready: true,
    idleStrikes: 0,
  };
}

function makeTransform(
  seatIndex: number,
  x: number,
  z: number,
  hasFallen = false,
  droppedAtStep: number | null = null,
): PenBodyTransform {
  return {
    seatIndex,
    penId: '045',
    position: { x, y: hasFallen ? -0.5 : 0.009, z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    linVel: { x: 0, y: 0, z: 0 },
    angVel: { x: 0, y: 0, z: 0 },
    hasFallen,
    droppedAtStep,
  };
}

describe('matchRules', () => {
  it('handles 2P Self-Out awarding point to opponent', () => {
    const seats = [makeSeat(0, 'Aarav'), makeSeat(1, 'Riya')];
    const outcome = resolveShotOutcome(
      seats,
      0,
      [makeTransform(0, 0.7, 0, true, 50), makeTransform(1, 0, -0.1, false)],
      [0],
      STANDARD_DESK,
      { edgeRule: 'fall', doubleOutRule: 'replay' },
    );
    expect(outcome.kind).toBe('self-out');
    expect(outcome.winnerSeatIndex).toBe(1);
    expect(outcome.loserSeatIndex).toBe(0);
  });

  it('handles Double-Out under both Replay and Shooter-Loses rules', () => {
    const seats = [makeSeat(0, 'Aarav'), makeSeat(1, 'Riya')];
    const transforms = [
      makeTransform(0, 0.7, 0, true, 40),
      makeTransform(1, -0.7, 0, true, 42),
    ];

    const replayOutcome = resolveShotOutcome(
      seats,
      0,
      transforms,
      [0, 1],
      STANDARD_DESK,
      { edgeRule: 'fall', doubleOutRule: 'replay' },
    );
    expect(replayOutcome.kind).toBe('double-out-replay');
    expect(replayOutcome.winnerSeatIndex).toBeNull();

    const shooterLosesOutcome = resolveShotOutcome(
      seats,
      0,
      transforms,
      [0, 1],
      STANDARD_DESK,
      { edgeRule: 'fall', doubleOutRule: 'shooter-loses' },
    );
    expect(shooterLosesOutcome.kind).toBe('winner');
    expect(shooterLosesOutcome.winnerSeatIndex).toBe(1);
    expect(shooterLosesOutcome.loserSeatIndex).toBe(0);
  });

  it('supports Centre and Any-Overhang edge rules', () => {
    const seats = [makeSeat(0, 'Aarav'), makeSeat(1, 'Riya')];
    // Riya's pen center is at z=-0.27 (inside halfDepth=0.31), but half-length=0.084 overhangs to -0.354!
    const t = [makeTransform(0, 0, 0.1), makeTransform(1, 0, -0.27)];

    const fallOut = resolveShotOutcome(seats, 0, t, [], STANDARD_DESK, {
      edgeRule: 'fall',
      doubleOutRule: 'replay',
    });
    expect(fallOut.kind).toBe('continue');

    const overhangOut = resolveShotOutcome(seats, 0, t, [], STANDARD_DESK, {
      edgeRule: 'overhang',
      doubleOutRule: 'replay',
    });
    expect(overhangOut.kind).toBe('winner');
    expect(overhangOut.winnerSeatIndex).toBe(0);

    const centreT = [makeTransform(0, 0, 0.1), makeTransform(1, 0, -0.33)];
    const centreOut = resolveShotOutcome(seats, 0, centreT, [], STANDARD_DESK, {
      edgeRule: 'centre',
      doubleOutRule: 'replay',
    });
    expect(centreOut.kind).toBe('winner');
    expect(centreOut.winnerSeatIndex).toBe(0);
  });

  it('skips eliminated seats in 4–6P Last Pen Standing and rotates opener', () => {
    const seats = [
      makeSeat(0, 'A', false),
      makeSeat(1, 'B', true),
      makeSeat(2, 'C', true),
      makeSeat(3, 'D', false),
    ];
    expect(getNextTurnSeatIndex(seats, 0)).toBe(3);
    expect(getNextTurnSeatIndex(seats, 3)).toBe(0);
    expect(getNextOpeningSeatIndex(4, 3)).toBe(0);
    expect(getNextOpeningSeatIndex(2, 0)).toBe(1);
    expect(getMatchWinnerSeatIndex([makeSeat(0, 'A', false, 2), makeSeat(1, 'B', false, 1)], 2)).toBe(0);
  });
});

describe('roomCode & sanitize', () => {
  it('generates 6-char room codes omitting 0, O, 1, I and parses URLs cleanly', () => {
    for (let i = 0; i < 40; i++) {
      const code = generateRoomCode();
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[0O1I]/);
    }
    expect(normalizeRoomCode('https://example.com/?room=k7m4px')).toBe('K7M4PX');
    expect(parseEntryQuery('?watch=k7m4px')).toEqual({ roomCode: null, watchCode: 'K7M4PX' });
  });

  it('sanitizes names and rejects emails, phones, and profanity', () => {
    expect(validateDisplayName('<b>Kabir</b>').sanitized).toBe('Kabir');
    expect(validateDisplayName('test@example.com').ok).toBe(false);
    expect(validateDisplayName('+91 98765 43210').ok).toBe(false);
    expect(validateDisplayName('A').ok).toBe(false);
    expect(validateDisplayName('Rohan').ok).toBe(true);
  });
});
