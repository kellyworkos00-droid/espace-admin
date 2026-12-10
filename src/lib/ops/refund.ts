export type RefundChecks = {
  escrow_held: boolean;
  settled: boolean;
  single_live_refund: boolean;
  amount_ok: boolean;
  abuse_ok: boolean;
  history_30d: number;
};

/** Every check passes, or Refund now stays disabled. */
export function allPass(c: RefundChecks) {
  return c.escrow_held && c.settled && c.single_live_refund && c.amount_ok && c.abuse_ok;
}
