export type EdgeRule = 'fall' | 'centre' | 'overhang';
export type DoubleOutRule = 'replay' | 'shooter-loses';

export interface HouseRules {
  edgeRule: EdgeRule;
  doubleOutRule: DoubleOutRule;
}

export const DEFAULT_HOUSE_RULES: HouseRules = {
  edgeRule: 'fall',
  doubleOutRule: 'replay',
};

export const MIN_FRIEND_PLAYERS = 2;
export const MAX_FRIEND_PLAYERS = 10;

export function clampFriendMaxPlayers(raw: unknown): number {
  const n = typeof raw === 'number' ? Math.floor(raw) : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n)) return MIN_FRIEND_PLAYERS;
  return Math.max(MIN_FRIEND_PLAYERS, Math.min(MAX_FRIEND_PLAYERS, n));
}

/** Feature flag: expose read-only ?watch=XXXXXX spectator link inside Friend Lobby */
export const SPECTATOR_MODE_ENABLED = true;

export function getTargetWinsForPlayerCount(playerCount: number): number {
  return playerCount >= 4 ? 2 : 3;
}

export function getDeskTierLabel(playerCount: number): string {
  if (playerCount >= 7) return 'Grand Party Desk';
  if (playerCount >= 4) return 'Wider Party Desk';
  return 'Standard School Desk';
}

export function getEdgeRuleLabel(rule: EdgeRule): string {
  switch (rule) {
    case 'fall':
      return 'Fall Rule (Standard)';
    case 'centre':
      return 'Centre Past Edge';
    case 'overhang':
      return 'Any Overhang';
  }
}

export function getDoubleOutLabel(rule: DoubleOutRule): string {
  switch (rule) {
    case 'replay':
      return 'Replay Round';
    case 'shooter-loses':
      return 'Shooter Loses';
  }
}
