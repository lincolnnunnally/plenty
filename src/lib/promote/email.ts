import { emailsStopped, recordPromoSend } from "@/lib/db/queries";
import { eachFew, mailConfigured, newsConfigured, sendNewsEmail, sendServiceEmail } from "@/lib/shared-mail";

export function resendConfigured() {
  return mailConfigured();
}

/** Flyers need the shared email service: it adds the unsubscribe link and checks who asked us to stop. */
export function flyerEmailConfigured() {
  return newsConfigured();
}

/**
 * The flyer, one email per person, so nobody sees who else uses the pantry. Anyone who has asked any of our
 * apps to stop is left out, even when their address was pasted in again.
 */
export async function sendFlyerEmail(input: {
  pantryId: string;
  audience: string;
  to: string[];
  subject: string;
  html: string;
  flyer: { filename: string; content: Uint8Array };
}): Promise<{ sent: number; stopped: number; failed: number }> {
  const record = (toCount: number, status: string, error = "") =>
    recordPromoSend({ pantryId: input.pantryId, channel: "email", audience: input.audience, toCount, status, error });
  if (!input.to.length) throw new Error("No email addresses to send to.");
  if (!flyerEmailConfigured()) {
    await record(0, "failed", "SHARED_EMAIL_KEY is not set. Email is not sent.");
    throw new Error("Email sending is not configured yet. You can still copy the message or use mailto.");
  }
  // A failed read throws, so nobody is emailed on a guess.
  const off = await emailsStopped(input.to);
  const people = input.to.filter((email) => !off.has(email));
  const askedAt = new Date();
  const results = await eachFew(people, (to) =>
    sendNewsEmail({ to, subject: input.subject, html: input.html, attachment: input.flyer }, askedAt)
  );
  const sent = results.filter((r) => r.ok).length;
  const stopped = off.size + results.filter((r) => r.stopped).length;
  const bad = results.filter((r) => !r.ok && !r.stopped);
  const notes = [stopped ? `${stopped} asked not to be emailed` : "", bad[0]?.error || ""].filter(Boolean).join("; ");
  await record(sent, sent ? (bad.length ? "partial" : "sent") : "failed", notes.slice(0, 400));
  return { sent, stopped, failed: bad.length };
}

/** A donor's receipt, with the PDF. Throws when it did not go, so the gift is not marked as receipted. */
export async function sendReceiptEmail(input: {
  pantryId: string;
  to: string;
  subject: string;
  html: string;
  receipt: { filename: string; content: Uint8Array };
}) {
  const result = await sendServiceEmail({ to: input.to, subject: input.subject, html: input.html, attachment: input.receipt });
  await recordPromoSend({
    pantryId: input.pantryId,
    channel: "email",
    audience: "donors",
    toCount: 1,
    status: result.ok ? "sent" : "failed",
    error: result.error
  });
  if (!result.ok) throw new Error(result.error);
}
