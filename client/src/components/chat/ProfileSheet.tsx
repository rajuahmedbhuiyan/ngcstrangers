"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/Sheet";
import { Toggle } from "@/components/Toggle";
import { squarePhoto, type Shrunk } from "@/lib/image";
import { type Gender, NAME_MAX, getProfile, setProfile } from "@/lib/profile";
import { getSocket } from "@/lib/socket";
import { PersonIcon } from "./Icons";

const GENDERS: { id: Gender | null; label: string }[] = [
  { id: null, label: "Don't say" },
  { id: "male", label: "Male" },
  { id: "female", label: "Female" },
];

const UPLOAD_ERRORS: Record<string, string> = {
  not_set_up: "Photo upload isn't available right now.",
  bad_image: "Couldn't use that photo. Try another one.",
  rate_limited: "Too many photo changes. Try again in a few minutes.",
};
const UPLOAD_FAILED = "Couldn't upload the photo. Check your connection and try again.";

async function upload({ blob, w, h }: Shrunk): Promise<{ url?: string; error?: string }> {
  try {
    const data = await blob.arrayBuffer();
    return await getSocket().timeout(30_000).emitWithAck("set_photo", { data, w, h });
  } catch {
    return { error: "failed" };
  }
}

/** Optional photo, name and gender that strangers and friends see, and a switch to hide them all. Nothing is required. */
export function ProfileSheet({ onClose }: { onClose: () => void }) {
  const [saved] = useState(getProfile);
  const [name, setName] = useState(saved.name ?? "");
  const [gender, setGender] = useState<Gender | null>(saved.gender);
  const [visible, setVisible] = useState(saved.visible);
  /** The photo shown: the saved one, a newly picked one (uploaded on Save), or none. */
  const [photo, setPhoto] = useState<string | null>(saved.photo);
  const [picked, setPicked] = useState<Shrunk | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  useEffect(() => {
    if (photo?.startsWith("blob:")) return () => URL.revokeObjectURL(photo);
  }, [photo]);

  const pick = async (file: File) => {
    setError(null);
    try {
      const square = await squarePhoto(file);
      if (!open.current) return;
      setPicked(square);
      setPhoto(URL.createObjectURL(square.blob));
    } catch {
      setError("Couldn't open that photo. Try another one.");
    }
  };

  const save = async (close: () => void) => {
    if (saving) return;
    setError(null);
    let url = photo;
    if (picked) {
      setSaving(true);
      const res = await upload(picked);
      // Closed while it was uploading: that means cancel.
      if (!open.current) return void (res.url && getSocket().emit("remove_photo", res.url));
      setSaving(false);
      if (!res.url) return setError(UPLOAD_ERRORS[res.error ?? ""] ?? UPLOAD_FAILED);
      url = res.url;
    }
    setProfile({ name, gender, photo: url, visible });
    if (saved.photo && saved.photo !== url) getSocket().emit("remove_photo", saved.photo);
    close();
  };

  return (
    <Sheet onClose={onClose} label="Your profile">
      {(close) => (
        <>
          <h2 className="text-lg font-semibold">Your profile</h2>
          <p className="mt-1 text-sm text-muted">
            Everything here is optional and public: strangers you chat with and your friends can see it.
          </p>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save(close);
            }}
          >
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={saving}
                aria-label={photo ? "Change photo" : "Add photo"}
                className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-surface-2/50 text-muted hover:text-fg"
              >
                {photo ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a local picture or one straight from storage
                  <img src={photo} alt="Your photo" className="size-full object-cover" />
                ) : (
                  <PersonIcon className="size-8" />
                )}
              </button>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={saving}
                  className="rounded-2xl bg-surface-2 px-4 py-2.5 text-sm font-semibold hover:bg-surface-3"
                >
                  {photo ? "Change photo" : "Add photo"}
                </button>
                {photo && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoto(null);
                      setPicked(null);
                      setError(null);
                    }}
                    disabled={saving}
                    className="rounded-2xl px-3 py-2.5 text-sm font-semibold text-danger-fg hover:bg-fg/5"
                  >
                    Remove
                  </button>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // so the same photo can be picked again
                  if (file) void pick(file);
                }}
              />
            </div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              placeholder="Name (optional)"
              autoComplete="off"
              className="mt-4 w-full rounded-2xl border border-line-strong bg-surface-2/50 px-4 py-3 text-[15px] outline-none placeholder:text-subtle focus:border-violet-500"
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
            <button
              type="button"
              role="switch"
              aria-checked={visible}
              onClick={() => setVisible(!visible)}
              className="mt-4 flex w-full items-center gap-3 text-left"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[15px] font-semibold">Visible to others</span>
                <span className="text-[13px] text-muted">
                  {visible ? "Strangers and friends see your photo, name and gender." : "Hidden from strangers and friends."}
                </span>
              </span>
              <Toggle on={visible} />
            </button>
            {error && (
              <p role="alert" className="mt-3 text-sm font-medium text-danger-fg">
                {error}
              </p>
            )}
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
                disabled={saving}
                className="rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 py-3 font-semibold text-white disabled:opacity-60"
              >
                {saving ? "Uploading…" : "Save"}
              </button>
            </div>
          </form>
        </>
      )}
    </Sheet>
  );
}
