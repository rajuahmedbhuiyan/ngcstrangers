import assert from "node:assert/strict";
import { test } from "node:test";
import { isPushService } from "./push.js";

test("notifications only go to the push services of browsers", () => {
  const yes = [
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QAbc",
    "https://wns2-par02p.notify.windows.com/w/?token=abc",
  ];
  const no = [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/x",
    "https://fcm.googleapis.com.evil.example/x",
    "https://evilpush.apple.com/x",
    "https://127.0.0.1/x",
    "https://user@localhost/x",
    "not an address",
    null,
  ];
  for (const e of yes) assert.equal(isPushService(e), true, e);
  for (const e of no) assert.equal(isPushService(e), false, String(e));
});
