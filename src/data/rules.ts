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

/** Feature flag: expose read-only ?watch=XXXXXX spectator link inside Friend Lobby */
export const SPECTATOR_MODE_ENABLED = true;

export function getTargetWinsForPlayerCount(playerCount: number): number {
  return playerCount >= 4 ? 2 : 3;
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
