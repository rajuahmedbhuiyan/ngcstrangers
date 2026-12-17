import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Journal } from "./journal.js";
import type { Entry } from "./types.js";

const entry = (n: number): Entry => ({ type: "reactions", messageId: String(n), reactions: [] });
const ids = (entries: Entry[]) => entries.map((e) => (e.type === "reactions" ? e.messageId : "?"));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "journal-"));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quiet = { flushMs: 10, maxRetryMs: 20 };

test("writes everything in order and cleans up its files", async () => {
  const dir = tmp();
  const saved: string[] = [];
  const j = new Journal({ dir, ...quiet, write: async (e) => void saved.push(...ids(e)) });
  for (let i = 0; i < 50; i++) {
    j.add(entry(i));
    if (i % 10 === 0) await wait(12);
  }
  await j.finish();
  assert.deepEqual(
    saved,
    Array.from({ length: 50 }, (_, i) => String(i)),
  );
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("database down: nothing is lost, and it catches up in order", async () => {
  const dir = tmp();
  const saved: string[] = [];
  let down = true;
  const write = async (e: Entry[]) => {
    if (down) throw new Error("down");
    saved.push(...ids(e));
  };
  const j = new Journal({ dir, ...quiet, write });
  for (let i = 0; i < 20; i++) {
    j.add(entry(i));
    await wait(5);
  }
  assert.equal(saved.length, 0);
  down = false;
  await wait(60);
  await j.finish();
  assert.deepEqual(
    saved,
    Array.from({ length: 20 }, (_, i) => String(i)),
  );
  assert.deepEqual(fs.readdirSync(dir), []);
});

test("crash: the next start saves what was left, before anything new", async () => {
  const dir = tmp();
  const crashed = new Journal({ dir, flushMs: 1e6, write: () => new Promise(() => {}) });
  for (let i = 0; i < 5; i++) crashed.add(entry(i));
  fs.appendFileSync(path.join(dir, fs.readdirSync(dir)[0]), '{"type":"reac'); // cut off mid-write

  const saved: string[] = [];
  const j = new Journal({ dir, ...quiet, write: async (e) => void saved.push(...ids(e)) });
  j.add(entry(5));
  await j.recovered;
  await j.finish();
  assert.deepEqual(saved, ["0", "1", "2", "3", "4", "5"]);
});

test("folder can't be used: still saves from memory", async () => {
  const saved: string[] = [];
  let down = true;
  const write = async (e: Entry[]) => {
    if (down) throw new Error("down");
    saved.push(...ids(e));
  };
  const j = new Journal({ dir: "/dev/null/nope", ...quiet, write });
  j.add(entry(1));
  await wait(40);
  down = false;
  j.add(entry(2));
  await wait(40);
  await j.finish();
  assert.deepEqual(saved, ["1", "2"]);
});
