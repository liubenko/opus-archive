"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Globe2,
  Loader2,
  Lock,
  Music2,
  Sparkles,
  User as UserIcon,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { UserProfile } from "@/types/database";
import {
  INSTRUMENT_GROUPS,
  isValidHandle,
  MUSICIAN_ERAS,
  MUSICIAN_ROLES,
  normalizeHandle,
  suggestHandleFromEmailOrName,
  type MusicianRole,
} from "@/lib/musician-profile";

interface MusicianOnboardingModalProps {
  userId: string;
  userEmail?: string | null;
  existingProfile: UserProfile | null;
  mode: "onboarding" | "edit";
  onComplete: (profile: UserProfile) => void;
  onDismiss: () => void;
}

export function MusicianOnboardingModal({
  userId,
  userEmail,
  existingProfile,
  mode,
  onComplete,
  onDismiss,
}: MusicianOnboardingModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [displayName, setDisplayName] = useState(
    existingProfile?.display_name ?? ""
  );
  const [handle, setHandle] = useState(
    existingProfile?.handle ??
      suggestHandleFromEmailOrName(existingProfile?.display_name, userEmail)
  );
  const [role, setRole] = useState<MusicianRole>(
    (existingProfile?.role as MusicianRole) || "performer"
  );
  const [location, setLocation] = useState(existingProfile?.location ?? "");
  const [instruments, setInstruments] = useState<string[]>(
    existingProfile?.primary_instruments ?? []
  );
  const [eras, setEras] = useState<string[]>(
    existingProfile?.favorite_eras ?? []
  );
  const [bio, setBio] = useState(existingProfile?.bio ?? "");
  const [isPublic, setIsPublic] = useState<boolean>(
    existingProfile?.is_public ?? true
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function toggleInstrument(name: string) {
    setInstruments((prev) =>
      prev.includes(name)
        ? prev.filter((x) => x !== name)
        : prev.length < 8
          ? [...prev, name]
          : prev
    );
  }

  function toggleEra(era: string) {
    setEras((prev) =>
      prev.includes(era) ? prev.filter((x) => x !== era) : [...prev, era]
    );
  }

  async function handleSave(skipOnboarding = false) {
    setSaving(true);
    setErrorMsg(null);
    try {
      const cleanHandle = handle.trim() ? normalizeHandle(handle) : null;
      if (cleanHandle && !isValidHandle(cleanHandle)) {
        setErrorMsg(
          "Handle must be 3–30 characters (lowercase letters, numbers, hyphens, underscores)."
        );
        setStep(1);
        setSaving(false);
        return;
      }

      const payload = {
        user_id: userId,
        display_name: displayName.trim() || null,
        handle: cleanHandle,
        role,
        primary_instruments: instruments,
        favorite_eras: eras,
        bio: bio.trim() || null,
        location: location.trim() || null,
        is_public: isPublic,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from("user_profiles")
        .upsert(payload, { onConflict: "user_id" })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") {
          setErrorMsg("That @handle is already taken — please pick another.");
          setStep(1);
        } else {
          setErrorMsg(error.message);
        }
        return;
      }

      if (data) {
        onComplete(data as UserProfile);
      } else if (skipOnboarding) {
        onDismiss();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Musician Profile Setup"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#191714] rounded-3xl border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="px-6 py-5 border-b border-stone-200/80 dark:border-stone-800 flex items-start justify-between gap-3 bg-[#faf8f4]/70 dark:bg-[#141210]/70">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] font-semibold text-[#9a7432] dark:text-[#d4af6a]">
              <Sparkles className="w-3 h-3" />
              {mode === "onboarding"
                ? `Welcome to Opus Studio · Step ${step} of 3`
                : "Musician Profile Settings"}
            </span>
            <h2 className="font-serif text-2xl font-bold text-stone-900 dark:text-[#f3efe6]">
              {step === 1
                ? "Your Musician Identity"
                : step === 2
                  ? "Your Instrument(s)"
                  : "Repertoire Focus & Bio"}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => (mode === "onboarding" ? handleSave(true) : onDismiss())}
            className="p-1.5 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
            title={mode === "onboarding" ? "Skip for now" : "Close"}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Progress Pills */}
        <div className="px-6 pt-4 flex items-center gap-2">
          {([1, 2, 3] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(s)}
              className={`flex-1 h-1.5 rounded-full transition-colors cursor-pointer ${
                s <= step
                  ? "bg-[#9a7432] dark:bg-[#d4af6a]"
                  : "bg-stone-200 dark:bg-stone-800"
              }`}
              aria-label={`Step ${s}`}
            />
          ))}
        </div>

        {/* Step Content */}
        <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDisplayName(val);
                      if (!existingProfile?.handle && !handle) {
                        setHandle(suggestHandleFromEmailOrName(val, userEmail));
                      }
                    }}
                    placeholder="e.g. Clara Schumann"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                    Public @handle
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 text-sm font-mono">
                      @
                    </span>
                    <input
                      type="text"
                      value={handle}
                      onChange={(e) => setHandle(normalizeHandle(e.target.value))}
                      placeholder="your-handle"
                      className="w-full pl-7 pr-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm font-mono text-stone-900 dark:text-stone-100"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-2">
                  How do you use Opus Archive?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {MUSICIAN_ROLES.map((r) => {
                    const active = role === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRole(r.id)}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          active
                            ? "bg-amber-50/90 dark:bg-amber-950/50 border-[#9a7432] dark:border-[#d4af6a]"
                            : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200/80 dark:border-stone-800 hover:border-stone-400 dark:hover:border-stone-600"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-stone-900 dark:text-[#f3efe6]">
                            {r.label}
                          </span>
                          {active && (
                            <Check className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                          )}
                        </div>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                          {r.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                  City / Conservatory / Orchestra (optional)
                </label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Vienna · Leipzig · Kyiv"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Select your primary instrument(s). We use this to tailor{" "}
                <strong>From Your Likes</strong> recital suggestions and
                repertoire defaults in My Studio.
              </p>

              {INSTRUMENT_GROUPS.map((grp) => (
                <div key={grp.group} className="space-y-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                    {grp.group}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {grp.items.map((inst) => {
                      const active = instruments.includes(inst);
                      return (
                        <button
                          key={inst}
                          type="button"
                          onClick={() => toggleInstrument(inst)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                              : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-[#d4af6a]"
                          }`}
                        >
                          <Music2 className="w-3 h-3 opacity-70" />
                          {inst}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 block">
                  Favorite Musical Eras
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MUSICIAN_ERAS.map((era) => {
                    const active = eras.includes(era);
                    return (
                      <button
                        key={era}
                        type="button"
                        onClick={() => toggleEra(era)}
                        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? "bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] border-transparent"
                            : "bg-[#faf8f4] dark:bg-[#141210] border-stone-200 dark:border-stone-800 text-stone-700 dark:text-stone-300 hover:border-[#d4af6a]"
                        }`}
                      >
                        {era}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mb-1">
                  Short Musician Bio (optional)
                </label>
                <textarea
                  rows={3}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Share your ensemble, current projects, or repertoire passions..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-[#faf8f4] dark:bg-[#141210] text-sm text-stone-900 dark:text-stone-100 resize-none"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#faf8f4] dark:bg-[#141210] border border-stone-200/80 dark:border-stone-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-stone-900 dark:text-[#f3efe6] flex items-center gap-1.5">
                    {isPublic ? (
                      <Globe2 className="w-3.5 h-3.5 text-[#9a7432] dark:text-[#d4af6a]" />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-stone-400" />
                    )}
                    Public Musician Profile
                  </span>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400">
                    Allows other musicians to view your profile at{" "}
                    <code className="font-mono">
                      /musicians/{handle || "your-handle"}
                    </code>{" "}
                    along with your public recital programs and shared score
                    layers.
                  </p>
                </div>
              </label>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between gap-3 bg-[#faf8f4]/50 dark:bg-[#141210]/50">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                mode === "onboarding" ? handleSave(true) : onDismiss()
              }
              className="text-xs text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 cursor-pointer"
            >
              {mode === "onboarding" ? "Skip for now" : "Cancel"}
            </button>
          )}

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer"
              >
                Continue
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1a1816] dark:bg-[#d4af6a] text-white dark:text-[#11100e] text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-60"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserIcon className="w-3.5 h-3.5" />
                )}
                {mode === "onboarding" ? "Finish Setup" : "Save Profile"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
