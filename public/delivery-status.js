// Webhook transport and the recipient's work are independent observations.
export function deliveryLabel(row) {
  if (row.status === "replied") {
    return "Reply received" + (row.reply_message_id ? " · Message #" + row.reply_message_id : "");
  }
  let delivery = "Delivery unknown";
  switch (row.status) {
    case "inbox_only": delivery = "Saved in inbox · No automatic delivery"; break;
    case "expired": delivery = row.last_error === "route_changed"
      ? "Automatic delivery stopped · Connection changed" : "Automatic delivery expired"; break;
    case "pending": delivery = "Queued"; break;
    case "in_flight": delivery = "Sending"; break;
    case "accepted": delivery = "Webhook accepted"; break;
    case "failed": delivery = "Webhook unconfirmed"; break;
  }
  if (row.requires_response === false || row.execution_status === "not_required") {
    return delivery + " · No reply needed";
  }
  if (row.execution_status === "failed") {
    switch (row.failure_code) {
      case "declined": return delivery + " · Worker declined";
      case "interrupted": return delivery + " · Worker interrupted";
      case "context_error": return delivery + " · Worker could not read the conversation";
      default: return delivery + " · Worker failed";
    }
  }
  if (row.execution_status === "running") return delivery + " · Worker started";
  return row.status === "accepted" ? delivery + " · Worker progress unknown" : delivery;
}
