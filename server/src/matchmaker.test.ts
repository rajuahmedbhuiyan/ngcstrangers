import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Server, Socket } from "socket.io";

const WAIT_MS = 60;
process.env.SAME_PERSON_WAIT_MS = String(WAIT_MS);
const { Matchmaker } = await import("./matchmaker.js");

/** A matchmaker with pretend connections. `partner(x)` is who x is in an open chat with right now. */
function setup(friendId: string | null = null) {
  /** The latest friend state each one was sent. */
  const friendStates = new Map<string, { eligible: boolean; me: string; them: string; friendId: string | null }>();
  const sockets = new Map<string, Socket>();
  const rooms = new Map<string, string>();
  const io = {
    sockets: { sockets },
    to: (id: string) => ({
      emit: (event: string, data: { roomId: string; eligible: boolean; me: string; them: string; friendId: string | null }) => {
        if (event === "friend_state") friendStates.set(id, data);
        if (event === "matched") rooms.set(id, data.roomId);
        if (event === "partner_left") rooms.delete(id);
      },
    }),
  } as unknown as Server;
  /** Messages also taken back in the friend chat. */
  const unsentKept: string[] = [];
  const mm = new Matchmaker(
    io,
    {
      friendshipOf: async () => friendId,
      makeFriends: async () => "f",
      keepMessages: async () => {},
      markRead: async () => {},
      unsendKept: async (_, sourceId) => void unsentKept.push(sourceId),
    },
    () => {},
  );
  const join = (id: string, answer?: () => Promise<boolean>, hidesFriends = false) => {
    const socket = {
      id,
      connected: true,
      data: { clientId: `client-${id}`, canCheck: !!answer, hidesFriends },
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
  return { mm, join, find, skip, partner, friendStates, unsentKept };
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

async function paired(friendId: string | null, hidesFriends = false) {
  const t = setup(friendId);
  t.join("a");
  t.join("b", undefined, hidesFriends);
  await t.find("a");
  await t.find("b");
  await sleep(0);
  assert.equal(t.partner("a"), "b");
  return t;
}

test("friends who are matched are both told so, without the friend card", async () => {
  const { friendStates } = await paired("f1");
  for (const id of ["a", "b"]) {
    assert.equal(friendStates.get(id)?.friendId, "f1");
    assert.equal(friendStates.get(id)?.eligible, false);
  }
});

test("strangers aren't told anything about being friends", async () => {
  const { friendStates } = await paired(null);
  assert.equal(friendStates.size, 0);
});

test("becoming friends elsewhere, and unfriending, shows in the open chat", async () => {
  const { mm, friendStates } = await paired(null);
  mm.friendshipChanged("client-b", "client-a", "f2");
  assert.equal(friendStates.get("a")?.friendId, "f2");
  assert.equal(friendStates.get("b")?.eligible, true);
  mm.friendshipChanged("client-a", "client-b", null);
  assert.equal(friendStates.get("a")?.friendId, null);
  assert.equal(friendStates.get("b")?.eligible, false);
});

test("neither is told they're friends when one of them hides it", async () => {
  const { mm, friendStates } = await paired("f1", true);
  mm.friendshipChanged("client-a", "client-b", "f1");
  assert.equal(friendStates.size, 0);
});

test("a friend request after a \"No thanks\" arrives as a new one, and can be accepted", async () => {
  const { mm, friendStates } = await paired(null);
  const between = () => [friendStates.get("a")?.me, friendStates.get("a")?.them];
  await mm.friendRespond("a", true);
  await mm.friendRespond("b", false);
  assert.deepEqual(between(), ["requested", "declined"]);
  await mm.friendRespond("a", true);
  assert.deepEqual(between(), ["requested", "none"]);
  assert.equal(friendStates.get("b")?.friendId, null);
  await mm.friendRespond("b", true);
  assert.equal(friendStates.get("b")?.friendId, "f");
});

test("someone who said \"No thanks\" can still send a request", async () => {
  const { mm, friendStates } = await paired(null);
  await mm.friendRespond("a", true);
  await mm.friendRespond("b", false);
  await mm.friendRespond("b", true); // a still wants to
  assert.equal(friendStates.get("a")?.friendId, "f");
});

/** What one of them sees after reloading the page. */
const seenBy = (mm: InstanceType<typeof Matchmaker>, id: string) => mm.transcriptFor(id)!.messages;
const UNSENT = "This message was unsent";

test("an unsent message only says so for both, also in quotes and the friend chat", async () => {
  const { mm, unsentKept } = await paired("f1");
  mm.message("a", "secret", "t1", null);
  const id = mm.snapshot()[0].messages[0].id;
  mm.message("b", "what?", "t2", id);
  mm.react("b", id, "😂");
  assert.equal(mm.unsend("b", id), false); // not theirs
  assert.equal(mm.unsend("a", id), true);
  assert.equal(mm.unsend("a", id), false); // already done
  mm.react("b", id, "😂");
  for (const who of ["a", "b"]) {
    const [first, reply] = seenBy(mm, who);
    assert.deepEqual([first.text, first.unsent, first.reactions], [UNSENT, true, {}]);
    assert.deepEqual([reply.text, reply.replyTo?.text], ["what?", UNSENT]);
  }
  assert.ok(!JSON.stringify(mm.snapshot()).includes("secret"));
  assert.deepEqual(unsentKept, [id]);
});

test("a message unsent in the friend chat is unsent in the open stranger chat too", async () => {
  const { mm } = await paired("f1");
  mm.message("a", "one", "t1", null);
  mm.message("a", "two", "t2", null);
  const [, two] = mm.snapshot()[0].messages;
  mm.unsentByFriend(two.id, "client-b"); // not theirs
  assert.equal(seenBy(mm, "b")[1].text, "two");
  mm.unsentByFriend(two.id, "client-a");
  assert.deepEqual(seenBy(mm, "b").map((m) => m.text), ["one", UNSENT]);
});
