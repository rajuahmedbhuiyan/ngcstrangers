import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { test } from "node:test";
import { addressOf, limitPer } from "./limits.js";

const from = (headers: Record<string, string>, remoteAddress = "10.0.0.1") =>
  ({ headers, socket: { remoteAddress } }) as unknown as IncomingMessage;

test("counts each key on its own, and starts again after the window", async () => {
  const allow = limitPer(2, 50);
  assert.deepEqual([allow("a"), allow("a"), allow("a"), allow("b")], [true, true, false, true]);
  assert.ok([1, 2, 3, 4].every(() => allow(null)));
  // The window's own timer doesn't keep the process going; this one does.
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(allow("a"), true);
});

test("on Render the address is the one Cloudflare gives, and a faked one is ignored", () => {
  assert.equal(addressOf(from({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" }), true), "1.2.3.4");
  assert.equal(addressOf(from({ "x-forwarded-for": "9.9.9.9" }), true), null);
  assert.equal(addressOf(from({ "cf-connecting-ip": "1.2.3.4" }), false), "10.0.0.1");
});

test("one IPv6 connection counts as one, however many addresses it uses", () => {
  const at = (ip: string) => addressOf(from({ "cf-connecting-ip": ip }), true);
  assert.equal(at("2001:db8:1:2:aaaa::1"), at("2001:DB8:1:2:bbbb:cccc:dddd:eeee"));
  assert.notEqual(at("2001:db8:1:2::1"), at("2001:db8:1:3::1"));
  assert.equal(at("2001:db8::1"), "2001:db8:0:0");
  assert.equal(at("::ffff:1.2.3.4"), "::ffff:1.2.3.4");
});
