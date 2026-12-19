import Link from "next/link";
import { BACK } from "@/lib/nav";
import { Hero } from "./home/Hero";
import { LogoMark } from "./LogoMark";

export function Logo({
  size = "md",
  mascot = false,
}: {
  size?: "md" | "lg";
  /** The cartoon robot instead of the chat bubbles (home page). */
  mascot?: boolean;
}) {
  const lg = size === "lg";
  return (
    <Link
      href="/"
      transitionTypes={BACK}
      aria-label="NGC Strangers home"
      className="group inline-flex items-center gap-2.5"
    >
      {mascot ? (
        // Taller than the header's row on purpose; the negative margin keeps the header as high as it was.
        <Hero className="-my-1 w-[58px] shrink-0 sm:-my-1.5 sm:w-[62px] transition group-hover:scale-105 max-[374px]:-mx-1 max-[374px]:w-[50px] max-[359px]:w-11" />
      ) : (
        <LogoMark
          className={`${lg ? "size-12" : "size-8"} drop-shadow-[0_4px_12px_rgba(168,85,247,0.35)] transition group-hover:scale-105`}
        />
      )}
      <span
        className={`${lg ? "text-4xl" : mascot ? "text-xl max-[359px]:text-base" : "text-xl"} leading-none tracking-tight`}
      >
        <span className="bg-linear-to-r from-violet-400 to-fuchsia-400 bg-clip-text font-black text-transparent">
          NGC
        </span>{" "}
        <span className="font-semibold text-fg">Strangers</span>
      </span>
    </Link>
  );
}
