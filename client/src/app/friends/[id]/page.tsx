import { Suspense } from "react";
import { PageTransition } from "@/components/PageTransition";
import { FriendChat } from "./FriendChat";

export default function FriendChatPage({ params }: PageProps<"/friends/[id]">) {
  return (
    <PageTransition>
      <div className="page flex flex-1 flex-col">
        <Suspense fallback={<p className="p-8 text-center text-muted">Loading…</p>}>
          <FriendChat id={params.then((p) => p.id)} />
        </Suspense>
      </div>
    </PageTransition>
  );
}
