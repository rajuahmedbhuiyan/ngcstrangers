import Link from "next/link";
import { BACK } from "@/lib/nav";
import { LogoMark } from "./LogoMark";

export function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const lg = size === "lg";
  return (
    <Link
      href="/"
      transitionTypes={BACK}
      aria-label="NGC Strangers home"
      className="group inline-flex items-center gap-2.5"
    >
      <LogoMark
        className={`${lg ? "size-12" : "size-8"} drop-shadow-[0_4px_12px_rgba(168,85,247,0.35)] transition group-hover:scale-105`}
      />
      <span className={`${lg ? "text-4xl" : "text-xl"} leading-none tracking-tight`}>
        <span className="bg-linear-to-r from-violet-400 to-fuchsia-400 bg-clip-text font-black text-transparent">
          NGC
        </span>{" "}
        <span className="font-semibold text-fg">Strangers</span>
      </span>
    </Link>
  );
}
