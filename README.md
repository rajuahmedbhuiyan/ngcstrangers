# ngcstrangers

Chat anonymously with random strangers in real time.

- **client/**: Next.js 16 + Tailwind (home, chat, saved chats)
- **server/**: Express + Socket.IO (online count, matching, chat) + MongoDB/Mongoose (saved chats)

## Run locally

```bash
npm run install:all

# server/.env  (copy from server/.env.example)
#   MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>.mongodb.net/ngcstrangers
# client/.env.local  (copy from client/.env.example)
#   NEXT_PUBLIC_SERVER_URL=http://localhost:4000

npm run dev
```

The frontend runs at http://localhost:3000 and the server at http://localhost:4000.
To test, open two browser windows (one normal, one private/incognito) and press "Find a stranger" in both.

## How it works

- Each browser gets an anonymous id stored in localStorage. No login.
- The server keeps one waiting queue and pairs people first come, first served. It never pairs you with yourself in another tab.
- Messages, typing status and leave/disconnect notices go through Socket.IO.
- **Save chat** stores the transcript in MongoDB under your browser's id. Saved chats are listed at `/saved`.
- `Esc` skips (press twice to confirm) or starts a new chat.
- Open chats survive a server restart or deploy: they're written to MongoDB on shutdown (SIGTERM), removed when someone
  returns, and expire after 15 minutes. A hard crash still loses them.
- If your connection drops for too long, **Reconnect** reopens the chat as long as the stranger is still there.
- Reloading keeps you in the chat (a per-tab resume token; the chat waits 15s for you).
- Reply (tap a message or swipe right) and react (😂 ❤️ 😮 😢 😠 👍).
- Abusive words (English, Bangla, Banglish) are blocked by the server in stranger and friend chats. Edit the list in
  `server/src/moderation/words.ts`, then run `npm test` in `server/`.
- **Profile** (⋮ menu, optional): photo, name and gender, shown to the strangers you chat with. **Visible to strangers** turns
  all of it off at once. Photos are turned into WebP and kept in Cloudflare R2 (see Deploy), the rest only in the browser.
- Links in messages are clickable and open in a new tab.
- ⋮ menu: end chat, report (stored in `reports` with recent messages), block (never matched again), save,
  sound, dark/light mode, message alerts.
- **Friends:** send a friend request from the ⋮ menu anytime, or use the "Stay in touch" card suggested after both people
  send 10 messages (`FRIEND_MIN_MESSAGES`). If both say yes they become friends, and their chat so far (and the rest of it)
  is kept in the friend chat at `/friends/:id`, which also has replies, reactions, online status, typing and Seen.
- **Backup code:** your anonymous browser id shown as a code. Using it in another browser restores friends,
  saved chats and blocks.

Env knobs for testing (server): `CHAT_GRACE_MS` (reconnect grace, default 15000),
`FRIEND_MIN_MESSAGES` (default 10).

## Chat history in MongoDB

Every message between strangers is saved, whether or not anyone presses "Save chat". Two collections:

- `conversations`: one per chat. `_id`, `participants` (two anonymous browser ids), `status` (`active`/`ended`), `startedAt`,
  `endedAt`, `endedBy`, `endReason` (`left`, `disconnected`, `server_stopped`), `messageCount`, `lastMessageAt`.
- `messages`: one per message. `_id`, `conversationId`, `seq` (1, 2, 3… in the chat), `sender`, `text`, `at`,
  `replyTo` (`messageId`, `sender`, `text`), `reactions` (`by`, `emoji`).

Read one chat in order: `db.messages.find({ conversationId: "…" }).sort({ seq: 1 })`.
Friend chats are in `friendships` and `friendmessages`. Messages blocked by the word filter aren't saved.

Chats never wait for the database. A message is first added to a file in `server/data/journal` (change with `JOURNAL_DIR`),
then delivered, and written to MongoDB in a batch about once a second. The file is deleted only after MongoDB confirms, so
messages survive a server crash and a database outage. Each running server needs its own journal folder. On hosts whose disk
is wiped after a crash, up to about a second of messages (or the length of a database outage) depends on that disk.

## Deploy

**Server (Render):** https://ngcstrangers.onrender.com (`/health` shows if it's up)

- Root Directory `server`, Build Command `npm install --include=dev && npm run build`, Start Command `npm start`.
- Environment: `MONGODB_URI`. https://ngcstrangers.vercel.app is always allowed; list other frontends in `CLIENT_ORIGIN`,
  separated by commas.
- Photos (profile and friend chats) need a Cloudflare R2 bucket with public access on (a custom domain, or its `r2.dev` address, which is
  rate-limited). Set `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_PUBLIC_URL`; see
  `server/.env.example`. Without them, profile photos are off and friends' photos are kept in MongoDB.
  Friends' photos are only ever sent through the server, to the two friends: their address in the bucket stays secret.
- Keep it at one instance: waiting people are matched in memory.
- It pings itself every 12 minutes so the free plan doesn't put it to sleep (`src/keepAwake.ts`, only active on Render).

**Client (Vercel):** https://ngcstrangers.vercel.app. Root Directory `client`. Production builds use the Render server above; set `NEXT_PUBLIC_SERVER_URL` to
use another one.

**Search and link previews:** titles and texts are in `client/src/app/layout.tsx`, the preview picture is
`client/src/app/opengraph-image.png` (1200×630), the address is `SITE_URL` in `client/src/lib/config.ts`. For Google Search
Console, set `GOOGLE_SITE_VERIFICATION` on Vercel. `robots.ts` keeps search bots out of `/chat` so nobody is matched with one.

**Google Analytics:** set `NEXT_PUBLIC_GA_ID` (the `G-…` measurement ID) on Vercel and redeploy; without it nothing is loaded.
Turn **Enhanced measurement off** for the web stream: it would count pages twice and send Google the real chat addresses and
the links people tap in messages. `client/src/components/Analytics.tsx` sends the page views, with chat ids hidden.
