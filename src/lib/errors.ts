import { DbError } from "./data/local-db";

/** Friendly copy for the error codes the database raises. `detail` wins when present. */
const MESSAGES: Record<string, string> = {
  not_authenticated: "Please sign in again.",
  not_member: "You're not a member of this business.",
  forbidden: "You don't have permission to do that.",
  offline: "You're offline. This needs a connection; nothing was saved.",
  insufficient_stock: "Not enough stock.",
  stock_reserved: "Those units are reserved for confirmed orders.",
  insufficient_funds: "That account doesn't have enough money recorded.",
  approval_required: "This needs a passed founder proposal first.",
  approval_exceeded: "The linked approval doesn't cover this amount.",
  unbalanced_entry: "Debits and credits must be equal.",
  idempotency_conflict: "This form was already submitted with different details. Refresh and try again.",
  invalid_state: "That isn't possible in the record's current state.",
  invalid_input: "Some details are missing or invalid.",
  invalid_amount: "Check the amount.",
  invalid_quantity: "Check the quantity.",
  reason_required: "Please add a reason.",
  duplicate_sku: "That SKU already exists.",
  duplicate_order: "An order with that channel reference already exists.",
  not_found: "That record could not be found.",
  voting_closed: "Voting on this proposal has closed.",
  already_voted: "You've already voted and votes can't be changed under current rules.",
  not_eligible: "You're not an eligible voter on this proposal.",
  governance_setting: "That setting changes only through a founder proposal.",
  refund_exceeds_paid: "A refund can't be more than what was paid.",
  evidence_required: "Add the transaction reference as evidence.",
  output_not_reconciled: "Outputs don't match the blanks used.",
  over_receipt: "More arrived than was ordered.",
  price_variance: "The price differs from the purchase order.",
  return_exceeds_dispatched: "You can't return more than was shipped.",
  already_dispatched: "This order has shipped; start a return instead.",
  reservation_expired: "The stock hold expired and the units are promised elsewhere.",
  no_invitation: "There's no invitation for this email. Ask a founder to invite you.",
  ownership_total_invalid: "Ownership must add up to exactly 100%.",
  sign_in_failed: "Sign-in failed.",
  not_configured: "The app isn't connected to its database yet.",
};

export function errorMessage(e: unknown): string {
  if (e instanceof DbError || (e && typeof e === "object" && "code" in e)) {
    const err = e as DbError;
    if (err.detail) return err.detail;
    return MESSAGES[err.code] ?? "Something went wrong. Nothing was saved.";
  }
  if (e instanceof Error) return e.message;
  return "Something went wrong. Nothing was saved.";
}
