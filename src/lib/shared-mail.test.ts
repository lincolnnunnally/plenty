import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { runPlannedSend } from "./pickup-routes.ts";
import { eachFew, escapeHtml, mailConfigured, newsConfigured, sendNewsEmail, sendServiceEmail } from "./shared-mail.ts";

const mail = { to: "qa-delete-me@example.com", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
const asked = new Date("2026-12-23T00:00:00Z");
type Call = { url: string; body: Record<string, unknown> };

function answers(...list: ({ status: number; body: unknown } | Error)[]) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    const next = list.shift();
    if (!next || next instanceof Error) throw next || new Error("no answer");
    return new Response(JSON.stringify(next.body), { status: next.status });
  }) as unknown as typeof fetch;
  return { calls, fetcher };
}
const sent = { status: 200, body: { send: { status: "sent", provider_id: "p1" } } };
const own = { status: 200, body: { id: "own1" } };

beforeEach(() => {
  process.env.SHARED_EMAIL_KEY = "shared";
  process.env.RESEND_API_KEY = "own";
});

test("a notice goes to one person through the shared service, once", async () => {
  const { calls, fetcher } = answers(sent);
  assert.deepEqual(await sendServiceEmail(mail, fetcher), { ok: true, error: "", id: "p1" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /shared-email\/v1\/send$/);
  assert.equal(calls[0].body.to, mail.to);
  assert.equal(calls[0].body.kind, "service");
  assert.ok(calls[0].body.external_ref);
});

test("our own sender steps in only when the service says nothing went out", async () => {
  for (const status of [401, 429, 503]) {
    const { calls, fetcher } = answers({ status, body: { error: "no" } }, own);
    assert.equal((await sendServiceEmail(mail, fetcher)).id, "own1");
    assert.deepEqual(calls[1].body.to, [mail.to]);
  }
  for (const unclear of [{ status: 500, body: {} }, { status: 200, body: { send: { status: "unknown" } } }, new Error("timeout")]) {
    const { calls, fetcher } = answers(unclear, own);
    assert.equal((await sendServiceEmail(mail, fetcher)).ok, false);
    assert.equal(calls.length, 1);
  }
});

test("news never uses our own sender, which has no unsubscribe link", async () => {
  const down = answers({ status: 503, body: { error: "down" } }, own);
  assert.equal((await sendNewsEmail(mail, asked, down.fetcher)).ok, false);
  assert.equal(down.calls.length, 1);
  assert.equal(down.calls[0].body.kind, "marketing");
  assert.equal(down.calls[0].body.opted_in_at, asked.toISOString());

  const off = await sendNewsEmail(mail, asked, answers({ status: 200, body: { send: { status: "stopped" } } }).fetcher);
  assert.equal(off.ok, false);
  assert.equal(off.stopped, true);

  delete process.env.SHARED_EMAIL_KEY;
  const none = answers(own);
  assert.equal((await sendNewsEmail(mail, asked, none.fetcher)).ok, false);
  assert.equal(none.calls.length, 0);
  assert.equal(newsConfigured(), false);
  assert.equal(mailConfigured(), true);
});

test("a PDF arrives whole by either sender", async () => {
  const content = new Uint8Array([37, 80, 68, 70, 0, 255]);
  const { calls, fetcher } = answers({ status: 503, body: {} }, own);
  await sendServiceEmail({ ...mail, attachment: { filename: "a.pdf", content } }, fetcher);
  for (const call of calls) {
    const [file] = call.body.attachments as { filename: string; content: string }[];
    assert.equal(file.filename, "a.pdf");
    assert.deepEqual(new Uint8Array(Buffer.from(file.content, "base64")), content);
  }
  assert.equal(calls.length, 2);
});

test("typed text cannot become markup, and answers keep their order", async () => {
  assert.equal(escapeHtml(`<a href="x">A & B</a>`), `&lt;a href="x"&gt;A &amp; B&lt;/a&gt;`);
  const out = await eachFew([30, 1, 10, 2, 5], async (n) => {
    await new Promise((r) => setTimeout(r, n));
    return n * 2;
  }, 2);
  assert.deepEqual(out, [60, 2, 20, 4, 10]);
});

test("the pickup log records what happened to each person", async () => {
  const log: string[] = [];
  const result = await runPlannedSend({
    notice: "24h",
    routed: ["qa-delete-me-crew@example.com"],
    subject: "s",
    text: "t",
    send: async () => ({
      ok: true,
      error: "",
      id: "c1",
      each: {
        "qa-delete-me-crew@example.com": { ok: true, error: "", id: "c1" },
        "lincoln@unitedundergod.org": { ok: false, error: "refused", id: "" }
      }
    }),
    log: async (row) => { log.push(`${row.to}:${row.status}:${row.providerId}`); }
  });
  assert.deepEqual(log, ["qa-delete-me-crew@example.com:accepted:c1", "lincoln@unitedundergod.org:failed:"]);
  assert.equal(result.ok, false);
});
