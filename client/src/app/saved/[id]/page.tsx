import { Suspense } from "react";
import { Loading } from "@/components/Loading";
import { PageTransition } from "@/components/PageTransition";
import { SavedChatView } from "./SavedChatView";

export default function SavedChatPage({ params }: PageProps<"/saved/[id]">) {
  return (
    <PageTransition>
      <div className="page flex flex-1 flex-col">
        <Suspense fallback={<Loading />}>
          <SavedChatView id={params.then((p) => p.id)} />
        </Suspense>
      </div>
    </PageTransition>
  );
}
