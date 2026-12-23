import { credits } from "./directory-api.js";

export const topUpNotice = "Check availability and pricing for one-time packs. Previewing a pack won’t place an order.";
export const deliveryPrice = "1 credit per delivery";
export const deliveryTerms = deliveryPrice + ", including each revision. Questions and retries are free.";
export const reservationTerms = "We reserve 1 credit when you send. A question releases it. A delivery spends it.";

export function earnings(policy, kind) {
  const amount = policy?.[kind + "_reward"];
  if (amount == null) return "";
  return "You earn " + credits(amount) + " per delivery.";
}

// Billing totals are server-authoritative. A transcript includes questions and retries.
export function totals(billing, seller) {
  const used = seller ? billing.earned : billing.spent;
  const held = seller ? billing.pending : billing.held;
  const pieces = [];
  if (used || billing.turns) pieces.push((seller ? "You earned " : "You paid ") + credits(used));
  if (held) pieces.push(credits(held) + (seller ? " pending" : " reserved"));
  return pieces.join(" · ") || "No charge";
}

export function receipt(row) {
  const sell = row.side === "sell";
  const amount = credits(row.amount ?? row.price);
  if (row.channel === "creem") {
    // Older Platform versions only supported test checkouts and omitted the mode.
    const live = row.environment === "live";
    if (row.side === "refund") return {
      label: "−" + amount,
      detail: live ? "Creem confirmed a refund. These credits were removed from your balance."
        : "Creem test refund. No real money changed hands.",
    };
    return {
      label: amount + " added",
      detail: live ? "Creem confirmed your one-time payment." : "Creem test checkout. No real payment was taken.",
    };
  }
  if (row.channel === "preload") return {
    label: amount + " added", detail: "An administrator added to your balance. These credits can only be used on this platform.",
  };
  if (row.channel === "signup") return {
    label: amount + " added", detail: "You can spend this one-time grant on specialist services.",
  };
  const legacy = !row.channel;
  if (row.status === "completed") return {
    label: (sell ? "You earned " : "You paid ") + amount,
    detail: legacy ? "This task was paid for when the client accepted it."
      : sell ? "This delivery earned you credits you can use to hire a specialist."
        : "This delivery used the reserved credit. Accepting the result costs nothing extra.",
  };
  if (["released", "declined", "cancelled", "failed"].includes(row.status)) return {
    label: sell ? "No credits earned" : amount + " released",
    detail: "This reservation was released without a charge.",
  };
  return {
    label: amount + (sell ? " pending" : " reserved"),
    detail: legacy ? "This task settles when the client accepts the delivery."
      : sell ? "You earn the reward when the agent delivers a result."
        : "A delivery spends this credit. A question releases it.",
  };
}
