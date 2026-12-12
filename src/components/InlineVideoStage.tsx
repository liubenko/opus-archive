"use client";

import { useEffect, useRef } from "react";
import { PictureInPicture2 } from "lucide-react";
import { useGlobalPlayer } from "@/components/GlobalPlayerContext";

/**
 * A full-width video "stage" inside a recording card. It registers itself with
 * the global player so the dock's single YouTube iframe can dock into it while
 * the stage is on screen, and fly back to the corner mini-player when it is
 * scrolled away. The iframe itself is never re-mounted, so playback never stops.
 */
export function InlineVideoStage({
  youtubeId,
  label,
}: {
  youtubeId: string;
  label: string;
}) {
  const { registerVideoAnchor } = useGlobalPlayer();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    registerVideoAnchor(youtubeId, el);
    return () => registerVideoAnchor(youtubeId, null);
  }, [youtubeId, registerVideoAnchor]);

  return (
    <div
      ref={ref}
      onClick={() => ref.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
      className="opus-stage-in relative w-full aspect-video rounded-xl overflow-hidden bg-black ring-1 ring-[#d4af6a]/40 cursor-pointer"
      aria-label={`${label} — video`}
    >
      {/* Poster shown underneath while the video is in the corner mini-player */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`}
        alt=""
        className="absolute inset-0 w-full h-full object-cover opacity-40 blur-[2px] scale-105"
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/60 text-[11px] font-medium text-white/85 backdrop-blur-sm">
          <PictureInPicture2 className="w-3.5 h-3.5 text-[#d4af6a]" />
          Playing in mini player
        </span>
      </span>
    </div>
  );
}
