"use client";

import { useOnlineCount } from "@/lib/socket";

export function OnlineBadge({ compact = false }: { compact?: boolean }) {
  const online = useOnlineCount();
  const label = online === null ? "…" : online.toLocaleString();
  return (
    <span
      title={online === null ? "Connecting…" : `${label} online`}
      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/10 text-ok-fg ${
        compact ? "px-2.5 py-1 text-xs" : "px-3 py-1 text-sm"
      }`}
    >
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
        <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
      </span>
      {online === null ? (compact ? "…" : "Connecting…") : compact ? label : `${label} online`}
    </span>
  );
}
