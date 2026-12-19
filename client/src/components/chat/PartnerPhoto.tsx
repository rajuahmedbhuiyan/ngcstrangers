"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { genderLabel, type Profile } from "@/lib/profile";

/** Someone's profile photo, big. */
export function ProfilePhotoSheet({
  photo,
  name,
  gender,
  onClose,
}: {
  photo: string;
  name: string;
  gender: string | null;
  onClose: () => void;
}) {
  return (
    <Sheet onClose={onClose} label={`${name}'s photo`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage */}
      <img src={photo} alt={`${name}'s photo`} className="aspect-square w-full rounded-2xl object-cover" />
      <p className="mt-3 text-center font-semibold">
        {name}
        {gender && <span className="font-normal text-muted"> · {gender}</span>}
      </p>
    </Sheet>
  );
}

/** The stranger's photo in the header, if they show one. Tap to see it bigger. Give it the address as `key`. */
export function PartnerPhoto({ partner }: { partner: Profile | null }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  if (!partner?.photo || broken) return null;
  const name = partner.name || "Stranger";
  const gender = genderLabel(partner.gender);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`See ${name}'s photo`}
        className="size-10 shrink-0 overflow-hidden rounded-full bg-fg/10 transition-transform duration-200 [animation:fade-in_200ms_ease-out] hover:scale-105 active:scale-95"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage */}
        <img src={partner.photo} alt="" onError={() => setBroken(true)} className="size-full object-cover" />
      </button>
      {open && (
        <ProfilePhotoSheet photo={partner.photo} name={name} gender={gender} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
