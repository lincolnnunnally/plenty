/**
 * Plenty's email. It goes through the service every app shares (AppEngine source-of-truth/shared-email.md),
 * one person per email, so nobody ever sees who else a pantry writes to.
 *
 * - Service email (a shift, a pickup, a receipt) falls back to Plenty's own sender, but only when the shared
 *   service says it sent nothing. Otherwise a person could get two copies.
 * - News (a flyer, a new place) never falls back: only the shared service adds the unsubscribe link and
 *   checks the do-not-contact list.
 */
const SHARED_URL = "https://uqhqulrqcygsmmzdzemx.supabase.co/functions/v1/shared-email/v1/send";

export type OneEmail = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachment?: { filename: string; content: Uint8Array };
};
export type MailResult = { ok: boolean; error: string; id: string; stopped?: boolean };

const sharedKey = () => (process.env.SHARED_EMAIL_KEY || "").trim();
const ownKey = () => (process.env.RESEND_API_KEY || "").trim();
const files = (mail: OneEmail) =>
  mail.attachment
    ? { attachments: [{ filename: mail.attachment.filename, content: Buffer.from(mail.attachment.content).toString("base64") }] }
    : {};
const failed = (error: string): MailResult => ({ ok: false, error, id: "" });

export function mailConfigured() {
  return Boolean(sharedKey() || ownKey());
}

export function newsConfigured() {
  return Boolean(sharedKey());
}

export function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sendOwn(mail: OneEmail, fetcher: typeof fetch): Promise<MailResult> {
  try {
    const res = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${ownKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "Plenty food pantry <no-reply@emails.unitedundergod.org>",
        to: [mail.to],
        subject: mail.subject,
        html: mail.html,
        ...(mail.text ? { text: mail.text } : {}),
        ...files(mail)
      })
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; error?: { message?: string } };
    if (!res.ok) return failed(body.error?.message || body.message || `Resend ${res.status}`);
    return { ok: true, error: "", id: String(body.id || "") };
  } catch (err) {
    return failed(err instanceof Error ? err.message : "Email did not send.");
  }
}

/** `sentNothing` is true only when the service answered before anything could go out. */
async function sendShared(mail: OneEmail, extra: Record<string, unknown>, fetcher: typeof fetch): Promise<MailResult & { sentNothing?: boolean }> {
  try {
    const res = await fetcher(SHARED_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${sharedKey()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        ...(mail.text ? { text: mail.text } : {}),
        ...files(mail),
        external_ref: crypto.randomUUID(),
        ...extra
      }),
      signal: AbortSignal.timeout(28_000)
    });
    const body = (await res.json().catch(() => ({}))) as {
      send?: { status?: string; detail?: string; provider_id?: string };
      error?: string;
    };
    const status = body.send?.status;
    if (res.ok && status === "sent") return { ok: true, error: "", id: String(body.send?.provider_id || "") };
    if (res.ok && status === "stopped") return { ...failed("Asked not to be emailed."), stopped: true };
    return {
      ...failed(body.error || body.send?.detail || `Email service ${res.status}`),
      sentNothing: [401, 429, 503].includes(res.status) || (res.ok && status === "failed")
    };
  } catch {
    return failed("No answer from the email service. It may have gone out.");
  }
}

export async function sendServiceEmail(mail: OneEmail, fetcher: typeof fetch = fetch): Promise<MailResult> {
  if (!sharedKey()) return ownKey() ? sendOwn(mail, fetcher) : failed("Email sending is not configured.");
  const { sentNothing, ...result } = await sendShared(mail, { kind: "service" }, fetcher);
  if (result.ok || !sentNothing || !ownKey()) return result;
  console.error("[plenty] shared email did not send, using our own sender:", result.error.slice(0, 120));
  return sendOwn(mail, fetcher);
}

/** One person's copy of pantry news. `askedAt` is when they, or the pantry for them, said they want it. */
export async function sendNewsEmail(mail: OneEmail, askedAt: Date, fetcher: typeof fetch = fetch): Promise<MailResult> {
  if (!sharedKey()) return failed("Email sending is not configured.");
  const { sentNothing: _, ...result } = await sendShared(mail, { kind: "marketing", opted_in_at: askedAt.toISOString() }, fetcher);
  return result;
}

/** Runs `work` over every item, a few at a time, keeping the order of the answers. */
export async function eachFew<T, R>(items: T[], work: (item: T) => Promise<R>, atOnce = 4): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(atOnce, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]);
      }
    })
  );
  return out;
}
