type Message = { subject: string; html: string; text: string; to: string };
export class DeliveryError extends Error {
  constructor(message: string, readonly permanent = false) { super(message); }
}

export function resendConfigured() {
  return Boolean(Deno.env.get("RESEND_API_KEY")?.trim() && Deno.env.get("EMAIL_FROM")?.trim());
}

export async function sendEmail(message: Message, id?: string) {
  if (!resendConfigured()) throw new DeliveryError("Configure Resend and EMAIL_FROM");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(8000),
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")!.trim()}`, "Content-Type": "application/json",
      ...(id ? { "Idempotency-Key": `ams/${id}` } : {}) },
    body: JSON.stringify({ ...message, from: Deno.env.get("EMAIL_FROM")!.trim(), reply_to: Deno.env.get("SUPPORT_EMAIL") || undefined }),
  });
  if (!response.ok) throw new DeliveryError(`Resend HTTP ${response.status}`, [400, 401, 403, 404, 422].includes(response.status));
  const body = await response.json();
  if (!body.id) throw new DeliveryError("Provider did not confirm acceptance");
  return String(body.id);
}
