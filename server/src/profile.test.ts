import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

Object.assign(process.env, {
  R2_ENDPOINT: "https://account.example.com/photos",
  R2_BUCKET: "photos",
  R2_ACCESS_KEY_ID: "id",
  R2_SECRET_ACCESS_KEY: "secret",
  R2_PUBLIC_URL: "https://pics.example.com/",
});
const { cleanProfile } = await import("./profile.js");

const random = "ab".repeat(16);
const fileOf = (clientId: string) =>
  `${random}-${createHash("sha256").update(`${clientId}:${random}`).digest("hex").slice(0, 32)}.webp`;
const photo = (url: unknown) => cleanProfile({ name: "Raju", photo: url }, "me").photo;

test("my own photo is shown, always from our bucket", () => {
  const mine = `https://pics.example.com/profile/${fileOf("me")}`;
  assert.equal(photo(mine), mine);
  assert.equal(photo(`https://evil.example/${fileOf("me")}`), mine);
});

test("other addresses and other people's photos are dropped", () => {
  for (const bad of [
    "https://evil.example/track.png",
    `https://pics.example.com/profile/${fileOf("someone else")}`,
    `https://pics.example.com/profile/${fileOf("me")}?x`,
    "javascript:alert(1)",
    42,
    undefined,
  ]) {
    assert.equal(photo(bad), null, String(bad));
  }
});

test("an empty profile (what a hidden person sends) shows nothing", () => {
  assert.deepEqual(cleanProfile({ name: null, gender: null, photo: null }, "me"), {
    name: null,
    gender: null,
    photo: null,
  });
});
