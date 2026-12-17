import { NextIcon } from "@/components/chat/Icons";

const QUESTIONS = [
  {
    q: "What is NGCstrangers?",
    a: "A free website to chat with random strangers, made for Noakhali Government College (নোয়াখালী সরকারি কলেজ), also called NGC. Tap “Find a stranger” and you're talking to someone in seconds.",
  },
  {
    q: "Do I need an account or an app?",
    a: "No. It works in your phone or computer browser, and you never enter a name, number or email.",
  },
  {
    q: "Who will I be chatting with?",
    a: "Whoever else is looking for a chat right now. The link is open to everyone, so it may not be a student of the college.",
  },
  {
    q: "Is it private?",
    a: "The other person never sees who you are unless you tell them. Messages are stored on our server to keep chats working and to look into reports, so don't share passwords or personal details.",
  },
  {
    q: "What if someone is rude?",
    a: "Skip them, or use the ⋮ menu to report or block. You'll never be matched with someone you blocked.",
  },
  {
    q: "Is this an official college website?",
    a: "No. It's an independent fun project and isn't run by or connected to the college.",
  },
];

/** Closed by default so it stays short, but the text is on the page for search engines. */
export function Faq() {
  return (
    <section aria-labelledby="faq" className="mt-16">
      <h2 id="faq" className="scroll-reveal text-center text-2xl font-bold tracking-tight lg:text-left">
        Questions
      </h2>
      <div className="mt-6 grid items-start gap-3 lg:grid-cols-2">
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="smooth-details group rounded-3xl border border-line bg-surface/50">
            <summary className="flex list-none items-center gap-3 rounded-3xl px-5 py-4 transition-colors hover:bg-fg/5 [&::-webkit-details-marker]:hidden">
              <h3 className="flex-1 font-semibold">{q}</h3>
              <NextIcon className="size-4 text-muted transition-transform duration-200 group-open:rotate-90" />
            </summary>
            <p className="px-5 pb-5 text-[15px] leading-relaxed text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
