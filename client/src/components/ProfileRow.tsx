"use client";

import { PersonIcon } from "@/components/chat/Icons";
import { MenuAction } from "@/components/MenuPopover";
import { genderLabel, useProfile } from "@/lib/profile";

/** "Your profile" in a menu, with what's in it now. */
export function ProfileRow({ onSelect }: { onSelect: () => void }) {
  const { visible, name, gender, photo } = useProfile();
  const text = [!visible && "Hidden", name, genderLabel(gender)].filter(Boolean).join(" · ");
  return (
    <MenuAction onSelect={onSelect}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage
        <img src={photo} alt="" className="size-5 rounded-full object-cover" />
      ) : (
        <PersonIcon className="size-5 text-muted" />
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="whitespace-nowrap">Your profile</span>
        <span className="truncate text-[13px] font-normal text-muted">{text || "Photo, name & gender"}</span>
      </span>
    </MenuAction>
  );
}
