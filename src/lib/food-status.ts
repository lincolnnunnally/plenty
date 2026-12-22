/**
 * Is Plenty giving out food right now?
 *
 * Lincoln, 2026-12-22: "plenty is not giving out food at this time." The pantry has no food on hand, so the
 * site must not promise free groceries or take delivery requests it cannot keep.
 * While this is off, /need-food and the home page say so plainly, point people to the pantries a Plenty
 * volunteer confirmed in person (/around) and to 211, and new household delivery requests are refused.
 *
 * Turn it back on only when food is on hand: set PLENTY_GIVING_FOOD=on on the Vercel project and redeploy.
 */
export function givingFood(env: Record<string, string | undefined> = process.env): boolean {
  return String(env.PLENTY_GIVING_FOOD || "").trim().toLowerCase() === "on";
}

/** Shown to anyone who tries to ask for a delivery while Plenty is not giving out food. */
export const NOT_GIVING_FOOD_MESSAGE =
  "Plenty is not giving out food yet, so we cannot bring groceries. Food pantries open now in Vidalia and Lyons are at plenty.unitedundergod.org/around, or call 211.";
