/** 1 point earned per whole CAD dollar of merchandise subtotal. */
export function pointsForSubtotal(subtotal: number): number {
  return Math.max(0, Math.floor(Number(subtotal) || 0));
}

/** 100 points = $1 CAD store credit. */
export const POINTS_PER_CAD = 100;

/** Minimum balance required before points can be applied at checkout. */
export const MIN_REDEEM_POINTS = 500;

export function pointsToCad(points: number): number {
  const pts = Math.max(0, Math.floor(Number(points) || 0));
  return Math.floor(pts / POINTS_PER_CAD);
}

export function cadToPoints(cad: number): number {
  return Math.max(0, Math.floor(Number(cad) || 0)) * POINTS_PER_CAD;
}

/**
 * Max points redeemable for an order. Requires balance ≥ MIN_REDEEM_POINTS.
 * Credits are whole dollars only (multiples of POINTS_PER_CAD).
 */
export function maxRedeemablePoints(
  balance: number,
  maxCadCredit: number
): number {
  const bal = Math.max(0, Math.floor(Number(balance) || 0));
  if (bal < MIN_REDEEM_POINTS) return 0;
  const fromBalance = Math.floor(bal / POINTS_PER_CAD) * POINTS_PER_CAD;
  const fromOrder = cadToPoints(maxCadCredit);
  return Math.min(fromBalance, fromOrder);
}

export function redeemProgress(balance: number): {
  balance: number;
  goal: number;
  ratio: number;
  remaining: number;
  unlocked: boolean;
} {
  const bal = Math.max(0, Math.floor(Number(balance) || 0));
  const remaining = Math.max(0, MIN_REDEEM_POINTS - bal);
  return {
    balance: bal,
    goal: MIN_REDEEM_POINTS,
    ratio: Math.min(1, bal / MIN_REDEEM_POINTS),
    remaining,
    unlocked: bal >= MIN_REDEEM_POINTS,
  };
}
