import { fail, ok, readJson, requireStewardFor, str, requireDeskPantry } from "@/lib/api";
import { emailsForAudience } from "@/lib/db/queries";
import { givingFood } from "@/lib/food-status";
import { kitFor } from "@/lib/promote/facts";
import { flyerPdf } from "@/lib/promote/pdf";
import { sendFlyerEmail } from "@/lib/promote/email";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PEOPLE = 300;

export async function POST(request: Request) {
  const desk = await requireDeskPantry();
  if (desk.error || !desk.pantry) return desk.error || fail("No pantry is set up yet.", 503);
  const pantry = desk.pantry;
  const user = desk.user;
  const body = await readJson(request);
  if (!body) return fail("Send a JSON body.");
  const audience = str(body.audience) || "families";
  // The families flyer promises free food (Lincoln, 2026-12-22: not while Plenty has none to give).
  if (audience !== "volunteers" && audience !== "donors" && !givingFood()) {
    return fail("Plenty is not giving out food yet, so this flyer cannot go out. The volunteer and donor flyers can.");
  }
  const extra = str(body.extra);
  const pasted = str(body.to)
    .split(/[,;\s]+/)
    .map((row) => row.trim().toLowerCase())
    .filter((row) => row.includes("@"));
  const roster = str(body.useRoster) === "on" || body.useRoster === true || body.useRoster === "true";
  const fromRoster = roster ? await emailsForAudience(pantry.id, audience) : [];
  const to = [...new Set([...fromRoster.map((row) => row.email), ...pasted])];
  if (!to.length) return fail("Add at least one email, or send to the roster for this audience.");
  if (to.length > MAX_PEOPLE) return fail(`Send to up to ${MAX_PEOPLE} people at a time.`);
  if (str(body.asked) !== "on" && body.asked !== true) {
    return fail("Please confirm these people asked this pantry for news by email. We do not send to people who did not ask.");
  }
  const { kit } = await kitFor(pantry, audience, extra);
  try {
    const pdf = await flyerPdf(kit, "flyer");
    const result = await sendFlyerEmail({
      pantryId: pantry.id,
      audience,
      to,
      subject: str(body.subject) || kit.emailSubject,
      html: kit.emailHtml,
      flyer: { filename: `plenty-flyer-${audience.replace(/[^\w-]/g, "")}.pdf`, content: pdf }
    });
    const notes = [
      result.stopped ? `${result.stopped} asked not to be emailed, so we left them out.` : "",
      result.failed ? `${result.failed} did not go through.` : ""
    ].filter(Boolean).join(" ");
    if (!result.sent) return fail(`Nothing was sent. ${notes}`.trim(), result.failed ? 503 : 400);
    return ok({
      message: `Sent to ${result.sent} ${result.sent === 1 ? "person" : "people"}, each with their own copy. A flyer was attached. ${notes}`.trim(),
      count: result.sent
    });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not send the email.", 503);
  }
}
