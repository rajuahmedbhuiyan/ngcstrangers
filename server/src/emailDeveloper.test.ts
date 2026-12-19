import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { emailDeveloper } from "./emailDeveloper.js";

const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
  delete process.env.RESEND_API_KEY;
  delete process.env.DEVELOPER_EMAIL;
});

/** Catches what would be sent. */
function catchMail(answer = () => new Response("{}")) {
  const sent: { url: string; auth: string | null; body: Record<string, unknown> }[] = [];
  globalThis.fetch = async (url, init) => {
    const auth = new Headers(init?.headers).get("authorization");
    sent.push({ url: String(url), auth, body: JSON.parse(String(init?.body)) });
    return answer();
  };
  return sent;
}
const setUp = () => {
  process.env.RESEND_API_KEY = "key";
  process.env.DEVELOPER_EMAIL = "dev@example.com";
};

test("sends nothing until both settings are there", async () => {
  const sent = catchMail();
  await emailDeveloper("something broke", "");
  process.env.RESEND_API_KEY = "key";
  await emailDeveloper("something broke", "");
  assert.equal(sent.length, 0);
});

test("emails the report, and replying goes to the person", async () => {
  setUp();
  const sent = catchMail();
  await emailDeveloper("something broke", "someone@example.com");
  await emailDeveloper("something broke", "01712345678");
  await emailDeveloper("something broke", "");
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  assert.equal(sent[0].auth, "Bearer key");
  assert.deepEqual(sent[0].body.to, ["dev@example.com"]);
  assert.equal(sent[0].body.reply_to, "someone@example.com");
  assert.match(String(sent[0].body.text), /something broke[\s\S]*someone@example\.com/);
  assert.match(String(sent[1].body.text), /01712345678/);
  assert.equal(sent[1].body.reply_to, undefined);
  assert.match(String(sent[2].body.text), /No contact left/);
});

test("a failed email never throws", async () => {
  setUp();
  const logged: unknown[][] = [];
  console.error = (...args) => void logged.push(args);
  catchMail(() => new Response("no", { status: 403 }));
  await emailDeveloper("something broke", "");
  catchMail(() => {
    throw new Error("offline");
  });
  await emailDeveloper("something broke", "");
  assert.equal(logged.length, 2);
  assert.ok(!JSON.stringify(logged).includes("something broke"));
});
