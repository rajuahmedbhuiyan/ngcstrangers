/** Stand-in bubbles: whose side, and how big. The big one is like a photo. */
const BUBBLES = [
  "w-40 h-10",
  "w-56 h-10",
  "mine w-48 h-10",
  "w-64 h-16",
  "mine w-32 h-10",
  "mine w-60 h-16",
  "w-44 h-40",
  "mine w-52 h-10",
];

/** Stand-in messages while a friend chat loads. */
export function MessagesSkeleton() {
  return (
    <div role="status" aria-label="Loading messages" className="flex animate-pulse flex-col">
      <span className="my-1 h-3.5 w-44 self-center rounded-full bg-fg/7" />
      {BUBBLES.map((b, i) => {
        const mine = b.startsWith("mine");
        const grouped = i > 0 && BUBBLES[i - 1].startsWith("mine") === mine;
        return (
          <span
            key={i}
            className={`max-w-[78%] rounded-[20px] ${grouped ? "mt-0.5" : "mt-3"} ${b.replace("mine ", "")} ${
              mine ? "self-end rounded-br-md bg-violet-500/25" : "rounded-bl-md bg-fg/10"
            }`}
          />
        );
      })}
    </div>
  );
}

/** The whole friend chat page, before it knows whose chat it is. Laid out like the real one. */
export function FriendChatSkeleton() {
  return (
    <div className="flex h-dvh flex-col bg-[radial-gradient(var(--dot)_1px,transparent_1px)] bg-size-[22px_22px]">
      <div className="px-3 pt-3 sm:px-4">
        <div className="mx-auto w-full max-w-3xl rounded-[28px] border border-line bg-surface/85 py-2.5 pr-3 pl-2 shadow-lg shadow-black/20">
          <div className="ml-12 flex h-13 animate-pulse items-center gap-3">
            <span className="size-10 shrink-0 rounded-full bg-fg/10" />
            <span className="flex flex-col gap-2.5">
              <span className="h-3.5 w-28 rounded-full bg-fg/10" />
              <span className="h-3 w-14 rounded-full bg-fg/7" />
            </span>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        <div className="mx-auto w-full max-w-3xl px-4 pt-5">
          <MessagesSkeleton />
        </div>
      </div>
      <div className="px-3 pb-3 sm:px-4" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
        <div className="mx-auto mt-7 h-15.5 w-full max-w-3xl rounded-[30px] border border-line-strong bg-surface/90" />
      </div>
    </div>
  );
}
