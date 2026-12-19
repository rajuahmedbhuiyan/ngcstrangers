"use client";

import { useState } from "react";
import { friendHue } from "@/lib/friends";

export function FriendAvatar({
  id,
  name,
  photo,
  onOpenPhoto,
  online,
  size = "md",
}: {
  id: string;
  name: string;
  /** Address of the photo they show. Without one (or if it's gone) it's the first letter of their name. */
  photo?: string | null;
  /** Makes the photo a button. Without a photo there's nothing to open. */
  onOpenPhoto?: () => void;
  online?: boolean;
  size?: "md" | "lg";
}) {
  const [broken, setBroken] = useState<string | null>(null);
  const hue = friendHue(id);
  const dim = size === "lg" ? "size-11 text-lg" : "size-10 text-base";
  const picture = photo && photo !== broken && (
    // eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage
    <img
      src={photo}
      alt=""
      onError={() => setBroken(photo)}
      className={`${dim} rounded-full bg-fg/10 object-cover`}
    />
  );
  return (
    <span className="relative shrink-0">
      {picture && onOpenPhoto ? (
        <button
          type="button"
          onClick={onOpenPhoto}
          aria-label={`See ${name}'s photo`}
          className="block rounded-full transition-transform duration-200 hover:scale-105 active:scale-95"
        >
          {picture}
        </button>
      ) : picture ? (
        picture
      ) : (
        <span
          className={`flex ${dim} items-center justify-center rounded-full font-bold text-white`}
          style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 55%), hsl(${(hue + 50) % 360} 75% 45%))` }}
          aria-hidden
        >
          {name.startsWith("Friend from") ? "F" : name.trim().charAt(0).toUpperCase() || "F"}
        </span>
      )}
      {online !== undefined && (
        <span
          className={`pointer-events-none absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full border-2 border-surface ${
            online ? "bg-emerald-400" : "bg-surface-3"
          }`}
          title={online ? "Online" : "Offline"}
        />
      )}
    </span>
  );
}
