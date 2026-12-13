"use client";

import { memo, useMemo } from "react";
import { ExternalLink, Mail, MapPin, Pause, Play, Route, X } from "lucide-react";
import { formatYearDate, type ExploreComposer, type ExploreMoment } from "@/lib/explore/types";
import type { LivingPlace } from "@/lib/explore/living";

interface FollowFeedProps {
  composer: ExploreComposer;
  /** Fractional year, quantised by the caller so this panel re-renders a few times a second at most. */
  t: number;
  moments: ExploreMoment[];
  place: LivingPlace | null;
  activeId: number | null;
  playing: boolean;
  speedLabel: string;
  onTogglePlay: () => void;
  onSpeed: () => void;
  onStop: () => void;
  onJump: (t: number) => void;
}

function handle(c: ExploreComposer) {
  const last = c.name.split(" ").pop() ?? c.name;
  return "@" + last.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function FollowFeedImpl({ composer: c, t, moments, place, activeId, playing, speedLabel, onTogglePlay, onSpeed, onStop, onJump }: FollowFeedProps) {
  const end = c.death ?? new Date().getFullYear();
  const life = Math.max(0, Math.min(1, (t - c.birth) / Math.max(1, end - c.birth)));
  const age = Math.max(0, Math.floor(t - c.birth - 0.08));
  const seen = useMemo(() => moments.filter((m) => m.t <= t + 1e-6).reverse(), [moments, t]);
  const upcoming = moments.length - seen.length;
  const dead = c.death != null && t > c.death + 0.002;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ── Who, when, where ── */}
      <div className="border-b border-white/5 px-5 pb-4 pt-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.22em] text-[#d4af6a]/85">
            <Route className="h-3 w-3" /> Following
          </span>
          <button
            type="button"
            onClick={onStop}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-stone-500 transition hover:bg-white/5 hover:text-stone-200"
            title="Stop following (Esc)"
          >
            <X className="h-3 w-3" /> Stop
          </button>
        </div>
        <div className="mt-3 flex items-center gap-3.5">
          <span
            className="relative grid h-14 w-14 shrink-0 place-items-center rounded-full"
            style={{ background: `conic-gradient(#f0d49a ${life * 360}deg, rgba(255,255,255,0.08) 0)` }}
            title={`${Math.round(life * 100)}% of a ${end - c.birth}-year life`}
          >
            <span className="grid h-[50px] w-[50px] place-items-center overflow-hidden rounded-full bg-[#1b1814] ring-2 ring-[#0f0e0c]">
              {c.avatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover object-top grayscale-[25%] sepia-[12%]" />
              ) : (
                <span className="font-serif text-lg text-[#e4d8c2]">{c.short.slice(0, 2)}</span>
              )}
            </span>
          </span>
          <div className="min-w-0">
            <div className="truncate font-serif text-[19px] leading-tight text-[#f3efe6]">{c.name}</div>
            <div className="mt-0.5 font-mono text-[11px] text-stone-400">
              {dead ? (
                <>Died {formatYearDate(c.death! + 0.5 / 365)} · aged {c.death! - c.birth}</>
              ) : (
                <>
                  <span className="text-[#f0d49a]">Age {age}</span> · {formatYearDate(t)}
                </>
              )}
            </div>
            {place && !dead && (
              <div className="mt-1 flex items-center gap-1 text-[12px] text-stone-300">
                <MapPin className="h-3 w-3 shrink-0 text-[#d4af6a]" />
                <span className="truncate">{place.travelling ? <>On the road: {place.label}</> : place.label}</span>
              </div>
            )}
          </div>
        </div>
        {place?.note && !place.travelling && !dead && <p className="mt-2.5 text-[12px] italic leading-snug text-stone-400">{place.note}</p>}

        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            onClick={onTogglePlay}
            className="flex h-8 items-center gap-1.5 rounded-full bg-[#d4af6a] px-3.5 text-[12px] font-medium text-[#14110c] transition hover:bg-[#e2c28a]"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? "Pause" : dead ? "Replay life" : "Live it"}
          </button>
          <button
            type="button"
            onClick={onSpeed}
            className="h-8 rounded-full border border-white/10 px-3 font-mono text-[10px] text-stone-400 transition hover:text-stone-100"
            title="Change speed"
          >
            {speedLabel}
          </button>
          <span className="ml-auto font-mono text-[10px] text-stone-500">{upcoming > 0 ? `${upcoming} still to come` : `${moments.length} moments`}</span>
        </div>
      </div>

      {/* ── The feed ── */}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-4 [scrollbar-width:thin]">
        {seen.length === 0 && (
          <p className="px-1 text-[12px] leading-relaxed text-stone-500">
            Nothing yet. Press <span className="text-stone-300">Live it</span> and posts, letters and turning points will appear here as the
            years pass.
          </p>
        )}
        <ol className="space-y-3">
          {seen.map((m) => {
            const fresh = m.id === activeId;
            if (m.kind === "milestone") {
              return (
                <li key={m.id} className={fresh ? "opus-panel-in" : ""}>
                  <button type="button" onClick={() => onJump(m.t)} className="flex w-full items-center gap-3 py-1 text-left">
                    <span className="h-px flex-1 bg-white/10" />
                    <span className="max-w-[78%] text-center text-[11.5px] leading-snug text-stone-400">
                      <span className="font-mono text-[10px] text-stone-500">{formatYearDate(m.t, m.precision)} · </span>
                      {m.body}
                    </span>
                    <span className="h-px flex-1 bg-white/10" />
                  </button>
                </li>
              );
            }
            if (m.kind === "letter") {
              return (
                <li
                  key={m.id}
                  className={`rounded-xl border bg-[#1a1611] px-4 py-3.5 transition ${fresh ? "opus-panel-in border-[#d4af6a]/45 shadow-[0_0_30px_-12px_rgba(212,175,106,0.6)]" : "border-[#d4af6a]/15"}`}
                >
                  <button type="button" onClick={() => onJump(m.t)} className="flex w-full items-center gap-1.5 text-left font-mono text-[10px] uppercase tracking-[0.14em] text-[#d4af6a]/80">
                    <Mail className="h-3 w-3" /> Letter to {m.to}
                    <span className="ml-auto normal-case tracking-normal text-stone-500">
                      {formatYearDate(m.t, m.precision)}
                      {m.place ? ` · ${m.place}` : ""}
                    </span>
                  </button>
                  <blockquote className="mt-2 font-serif text-[14px] italic leading-relaxed text-[#eadfca]">&ldquo;{m.body}&rdquo;</blockquote>
                  {m.source && (
                    <p className="mt-2 text-[10.5px] leading-snug text-stone-500">
                      {m.url ? (
                        <a href={m.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 hover:text-stone-300">
                          {m.source} <ExternalLink className="mt-[2px] h-2.5 w-2.5 shrink-0" />
                        </a>
                      ) : (
                        m.source
                      )}
                    </p>
                  )}
                </li>
              );
            }
            return (
              <li
                key={m.id}
                className={`rounded-xl border px-3.5 py-3 transition ${fresh ? "opus-panel-in border-[#d4af6a]/35 bg-white/[0.04]" : "border-white/[0.06] bg-white/[0.02]"}`}
              >
                <button type="button" onClick={() => onJump(m.t)} className="flex w-full items-center gap-2 text-left">
                  <span className="h-6 w-6 shrink-0 overflow-hidden rounded-full bg-[#1b1814]" style={{ boxShadow: `0 0 0 1.5px ${c.hex}` }}>
                    {c.avatar && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={c.avatar} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover object-top" />
                    )}
                  </span>
                  <span className="truncate text-[12.5px] font-medium text-stone-100">{c.short}</span>
                  <span className="truncate font-mono text-[10px] text-stone-500">{handle(c)}</span>
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-stone-500">{formatYearDate(m.t, m.precision)}</span>
                </button>
                <p className="mt-1.5 text-[13.5px] leading-snug text-stone-200">{m.body}</p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 font-mono text-[9.5px] uppercase tracking-[0.12em] text-stone-500">
                  {m.place && <span className="normal-case tracking-normal">{m.place}</span>}
                  <span
                    className="rounded border border-white/10 px-1 py-px text-stone-500"
                    title="Written by Opus Archive in the composer's voice, paraphrasing a documented event — not a quotation."
                  >
                    Paraphrase
                  </span>
                  {m.source && <span className="normal-case tracking-normal text-stone-600">{m.source}</span>}
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

export const FollowFeed = memo(FollowFeedImpl);
