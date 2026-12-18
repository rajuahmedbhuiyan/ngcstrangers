"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { type Gender, NAME_MAX, getProfile, setProfile } from "@/lib/profile";

const GENDERS: { id: Gender | null; label: string }[] = [
  { id: null, label: "Don't say" },
  { id: "male", label: "Male" },
  { id: "female", label: "Female" },
];

/** Optional name and gender that strangers see. Nothing is required. */
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(() => getProfile().name ?? "");
  const [gender, setGender] = useState<Gender | null>(() => getProfile().gender);

  return (
    <Sheet onClose={onClose} label="Name and gender">
      {(close) => (
        <>
          <h2 className="text-lg font-semibold">Name & gender</h2>
          <p className="mt-1 text-sm text-muted">Both optional. Strangers see what you fill in here.</p>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              setProfile({ name, gender });
              close();
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              placeholder="Name (optional)"
              autoComplete="off"
              className="w-full rounded-2xl border border-line-strong bg-surface-2/50 px-4 py-3 text-[15px] outline-none placeholder:text-subtle focus:border-violet-500"
            />
            <div role="radiogroup" aria-label="Gender" className="mt-3 grid grid-cols-3 gap-2">
              {GENDERS.map((g) => (
                <button
                  key={g.label}
                  type="button"
                  role="radio"
                  aria-checked={gender === g.id}
                  onClick={() => setGender(g.id)}
                  className={`rounded-2xl border py-2.5 text-sm font-semibold transition-colors ${
                    gender === g.id
                      ? "border-violet-500 bg-violet-600/15 text-fg"
                      : "border-line-strong bg-surface-2/50 text-muted hover:text-fg"
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 py-3 font-semibold text-white"
              >
                Save
              </button>
            </div>
          </form>
        </>
      )}
    </Sheet>
  );
}
