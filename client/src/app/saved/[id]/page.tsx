import { Suspense } from "react";
import { PageTransition } from "@/components/PageTransition";
import { SavedChatView } from "./SavedChatView";

export default function SavedChatPage({ params }: PageProps<"/saved/[id]">) {
  return (
    <PageTransition>
      <div className="page flex flex-1 flex-col">
        <Suspense fallback={<p className="p-8 text-center text-muted">Loading…</p>}>
          <SavedChatView id={params.then((p) => p.id)} />
        </Suspense>
      </div>
    </PageTransition>
  );
}
