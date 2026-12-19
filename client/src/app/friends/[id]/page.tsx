import { Suspense } from "react";
import { FriendChatSkeleton } from "@/components/friends/ChatSkeleton";
import { PageTransition } from "@/components/PageTransition";
import { FriendChat } from "./FriendChat";

export default function FriendChatPage({ params }: PageProps<"/friends/[id]">) {
  return (
    <PageTransition>
      <div className="page flex flex-1 flex-col">
        <Suspense fallback={<FriendChatSkeleton />}>
          <FriendChat id={params.then((p) => p.id)} />
        </Suspense>
      </div>
    </PageTransition>
  );
}
