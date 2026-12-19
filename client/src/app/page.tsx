import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon, ChatIcon, PeopleIcon, SearchIcon } from "@/components/chat/Icons";
import { Alien } from "@/components/home/Alien";
import { ChatDemo } from "@/components/home/ChatDemo";
import { HomeActions } from "@/components/HomeActions";
import { Logo } from "@/components/Logo";
import { OnlineBadge } from "@/components/OnlineBadge";
import { PageTransition } from "@/components/PageTransition";
import { StoryTray } from "@/components/stories/StoryTray";
import { SITE_URL } from "@/lib/config";
import { FORWARD } from "@/lib/nav";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Tells Google the site's name, so results say "NGC Strangers" and not "vercel.app". */
const siteData = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "NGC Strangers",
  alternateName: ["NGCstrangers", "Noakhali Gov't College Strangers", "ngcstrangers.vercel.app"],
  url: `${SITE_URL}/`,
};

const steps = [
  { icon: SearchIcon, title: "Tap find", body: "We pair you with the next person who's looking for a chat too." },
  { icon: ChatIcon, title: "Just talk", body: "No sign-up, no names. Tap any message to reply or react." },
  {
    icon: PeopleIcon,
    title: "Skip or stay in touch",
    body: "Not a match? Skip. Hit it off? Keep each other as friends.",
  },
];

/** Staggered entrance for the hero. */
const rise = (ms: number) => ({
  className: "intro",
  style: { animationDelay: `${ms}ms` },
});

export default function Home() {
  return (
    <PageTransition>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(siteData) }} />
      <div className="page relative flex flex-1 flex-col overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--dot)_1px,transparent_1px)] mask-[linear-gradient(black,transparent_70%)] bg-size-[22px_22px]"
        />
        {/* Glows are gradients, not blur(): blurring big moving shapes makes phones stutter */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-64 left-[2%] size-[680px] bg-[radial-gradient(closest-side,rgb(124_58_237/0.22),rgb(124_58_237/0.15)_45%,transparent)] will-change-transform [animation:drift_16s_ease-in-out_infinite_alternate]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute top-4 right-[-4%] size-[580px] bg-[radial-gradient(closest-side,rgb(192_38_211/0.14),rgb(192_38_211/0.09)_45%,transparent)] will-change-transform [animation:drift_20s_ease-in-out_infinite_alternate-reverse]"
        />

        <header className="relative mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5">
          <Logo mascot />
          <HomeActions />
        </header>

        <main className="relative mx-auto w-full max-w-5xl flex-1 px-5 pb-14">
          <StoryTray />
          <section className="grid items-center gap-12 pt-8 pb-16 sm:pt-12 lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pb-20">
            <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
              <div {...rise(0)}>
                <OnlineBadge />
              </div>
              <div {...rise(80)}>
                <h1 className="mt-6 text-[44px] leading-[1.05] font-extrabold tracking-tight sm:text-6xl">
                  Talk to a <br />
                  <span className="bg-linear-to-r from-violet-400 via-fuchsia-400 to-violet-400 bg-size-[200%_100%] bg-clip-text text-transparent [animation:shimmer_6s_linear_infinite]">
                    stranger
                  </span>
                  .
                </h1>
              </div>
              <div {...rise(160)}>
                <p className="mt-5 text-xl leading-snug font-semibold text-balance text-fg">
                  Chat with Noakhali Gov&apos;t College Strangers
                </p>
                <p className="mt-2 max-w-md text-lg text-pretty text-muted">
                  Say hi, have fun, and skip whenever you want.
                </p>
              </div>
              <div {...rise(240)} className={`${rise(0).className} mt-9 w-full sm:w-auto`}>
                <div className="relative isolate">
                  <span
                    aria-hidden
                    className="absolute inset-0 -z-10 rounded-full bg-fuchsia-500/40 [animation:halo_2.6s_ease-out_infinite]"
                  />
                  <Link
                    href="/chat"
                    transitionTypes={FORWARD}
                    className="group relative flex h-16 w-full items-center justify-center gap-3 rounded-full bg-linear-to-r from-violet-600 to-fuchsia-600 px-10 text-lg font-semibold text-white shadow-xl shadow-violet-900/40 transition duration-200 hover:-translate-y-0.5 hover:shadow-violet-700/50 hover:brightness-110 active:translate-y-0 active:scale-[0.98] sm:w-auto"
                  >
                    Find a stranger
                    <ArrowRightIcon className="size-5 transition-transform duration-200 group-hover:translate-x-1" />
                  </Link>
                </div>
                <p className="mt-4 text-center text-sm text-subtle">No sign-up needed. Leave anytime.</p>
              </div>
            </div>

            <div {...rise(320)} className={`${rise(0).className} flex justify-center lg:justify-end`}>
              <ChatDemo />
            </div>
          </section>

          <section aria-labelledby="how">
            <h2 id="how" className="scroll-reveal text-center text-2xl font-bold tracking-tight lg:text-left">
              How it works
            </h2>
            <ol className="mt-6 grid gap-3 sm:grid-cols-3 sm:gap-4">
              {steps.map(({ icon: Icon, title, body }) => (
                <li
                  key={title}
                  className="scroll-reveal group flex items-start gap-4 rounded-3xl border border-line bg-surface/50 p-5 transition-colors duration-200 hover:border-violet-400/40 hover:bg-surface sm:flex-col"
                >
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-violet-500/15 text-accent-fg transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6">
                    <Icon />
                  </span>
                  <div>
                    <h3 className="font-semibold text-fg">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-muted">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </main>

        <footer className="relative px-5 py-6 text-center text-xs text-subtle">
          <p className="flex items-center justify-center gap-1 text-sm font-medium text-muted">
            Developed by <Alien className="h-12 w-auto" />
          </p>
        </footer>
      </div>
    </PageTransition>
  );
}
