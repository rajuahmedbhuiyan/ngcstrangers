import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Server, Socket } from "socket.io";

const WAIT_MS = 60;
process.env.SAME_PERSON_WAIT_MS = String(WAIT_MS);
const { Matchmaker } = await import("./matchmaker.js");

/** A matchmaker with pretend connections. `partner(x)` is who x is in an open chat with right now. */
function setup() {
  const sockets = new Map<string, Socket>();
  const rooms = new Map<string, string>();
  const io = {
    sockets: { sockets },
    to: (id: string) => ({
      emit: (event: string, data: { roomId: string }) => {
        if (event === "matched") rooms.set(id, data.roomId);
        if (event === "partner_left") rooms.delete(id);
      },
    }),
  } as unknown as Server;
  const mm = new Matchmaker(
    io,
    { makeFriends: async () => "f", keepMessages: async () => {}, markRead: async () => {} },
    () => {},
  );
  const join = (id: string, answer?: () => Promise<boolean>) => {
    const socket = {
      id,
      connected: true,
      data: { clientId: `client-${id}`, canCheck: !!answer },
      emit: () => {},
      timeout: () => ({
        emit: (_: string, cb: (err: null, yes: boolean) => void) => void answer!().then((yes) => cb(null, yes)),
      }),
    } as unknown as Socket;
    sockets.set(id, socket);
    return socket;
  };
  const find = (id: string) => {
    rooms.delete(id);
    return mm.find(sockets.get(id)!);
  };
  const skip = (id: string) => {
    mm.leave(id);
    rooms.delete(id);
  };
  const partner = (id: string) =>
    [...rooms].find(([other, room]) => other !== id && rooms.has(id) && room === rooms.get(id))?.[0] ?? null;
  return { mm, join, find, skip, partner };
}

async function skipped(...others: string[]) {
  const t = setup();
  ["a", "b", ...others].forEach((id) => t.join(id));
  await t.find("a");
  await t.find("b");
  assert.equal(t.partner("a"), "b");
  t.skip("a");
  return t;
}

test("after a skip, someone else in line comes before the skipped person", async () => {
  const { find, partner, mm } = await skipped("c");
  await find("b");
  // c can't be taken by b here: b is first in line, c second
  mm.addBlock("client-b", "client-c");
  await find("c");
  await find("a");
  assert.equal(partner("a"), "c");
  assert.equal(partner("b"), null);
});

test("waits a moment for someone else, who then gets one of them", async () => {
  const { find, partner } = await skipped("c");
  await find("b");
  await find("a");
  assert.equal(partner("a"), null);
  await find("c");
  assert.ok(partner("c"));
  await sleep(WAIT_MS * 2);
  assert.notEqual(partner("a"), "b");
});

test("pairs the same two again when nobody else comes", async () => {
  const { find, partner } = await skipped("c");
  await find("b");
  await find("a");
  assert.equal(partner("a"), null);
  await sleep(WAIT_MS * 2);
  assert.equal(partner("a"), "b");
});

test("pairs the same two right away when they are the only ones online", async () => {
  const { find, partner } = await skipped();
  await find("b");
  await find("a");
  assert.equal(partner("a"), "b");
});

test("cancelling during the wait doesn't pair them later", async () => {
  const { find, partner, mm } = await skipped("c");
  await find("b");
  await find("a");
  mm.cancel("a");
  await sleep(WAIT_MS * 2);
  assert.equal(partner("a"), null);
  assert.equal(partner("b"), null);
});

test("among people already met, the one met longest ago comes first", async () => {
  const { mm, find, skip, partner } = await skipped("c", "d");
  await find("c");
  await find("a");
  assert.equal(partner("a"), "c");
  skip("a");
  mm.addBlock("client-b", "client-c");
  await find("c");
  await find("b");
  await find("a");
  assert.equal(partner("a"), "b");
});

test("still settles if a newcomer was asking one of them and then gave up", async () => {
  const t = setup();
  let delay = 0;
  t.join("a");
  t.join("b", async () => {
    await sleep(delay);
    return true;
  });
  t.join("c");
  await t.find("b");
  await t.find("a");
  assert.equal(t.partner("a"), "b");
  t.skip("a");
  await t.find("a");
  await t.find("b"); // b holds out for someone else
  t.mm.addBlock("client-a", "client-c");
  delay = WAIT_MS * 1.5;
  const asking = t.find("c"); // takes b out of the line past b's wait…
  t.mm.cancel("c"); // …but gives up
  await asking;
  delay = 0;
  await sleep(WAIT_MS * 3);
  assert.equal(t.partner("a"), "b");
});
