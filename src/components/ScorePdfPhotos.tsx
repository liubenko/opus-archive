"use client";

import { Camera, Rows3 } from "lucide-react";
import { PhotoHistory, shortDate } from "@/components/ScorePdfLayerTools";
import type { PhotoVersion } from "@/lib/pencil-history";

/** Everything photographed for this work: the dated versions of the open part, then the other parts. */

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d4af6a]/70";

export interface PhotoLayer {
  layerId: number;
  title: string;
  /** Newest first */
  versions: PhotoVersion[];
}
export interface PhotoPart {
  fileId: number;
  label: string;
  /** Date of its last photo */
  last: string;
}

export function PhotosMenu({
  partName,
  layers,
  others,
  open,
  signedIn,
  onAdd,
  onOpenVersion,
  onOpenPart,
  onCompare,
}: {
  partName: string;
  layers: PhotoLayer[];
  others: PhotoPart[];
  /** The version on the page */
  open: { layerId: number; stamp: string } | null;
  signedIn: boolean;
  onAdd: () => void;
  onOpenVersion: (layerId: number, version: PhotoVersion | null) => void;
  onOpenPart: (fileId: number) => void;
  onCompare: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Photos"
      className="absolute right-0 top-full z-50 mt-1.5 max-h-[70vh] w-80 overflow-y-auto rounded-xl border border-stone-700/90 bg-stone-950 p-3 text-left text-xs text-stone-300 shadow-2xl max-sm:fixed max-sm:inset-x-2 max-sm:top-12 max-sm:w-auto"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate font-serif text-[15px] text-[#f3efe6]">{partName}</h3>
        <button
          type="button"
          onClick={onAdd}
          className={`inline-flex h-9 sm:h-8 shrink-0 items-center gap-1.5 rounded-md bg-[#d4af6a] px-3 font-semibold text-[#161411] hover:bg-[#e3c27d] cursor-pointer ${FOCUS}`}
        >
          <Camera className="h-3.5 w-3.5" aria-hidden />
          Add photo
        </button>
      </div>

      {layers.length === 0 ? (
        <p className="mt-2 leading-relaxed text-stone-400">
          No photos of this part yet. Photograph a marked page and its bowings are saved here under the date of the photo.
        </p>
      ) : (
        <div className="mt-2 space-y-2">
          {layers.map((l) => (
            <PhotoHistory
              key={l.layerId}
              label={layers.length > 1 ? l.title : null}
              versions={l.versions}
              open={open?.layerId === l.layerId ? open.stamp : null}
              onOpen={(v) => onOpenVersion(l.layerId, v)}
            />
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-stone-400">
        {signedIn
          ? "The marks are saved to your account, and only you see them unless you share the layer. The photo itself isn't kept."
          : "Sign in before adding a photo, or its marks are lost when you close the score."}
      </p>

      {others.length > 0 && (
        <div className="mt-3 border-t border-stone-800 pt-2">
          <div className="text-[11px] text-stone-400">Other parts</div>
          <ul className="-mx-1.5 mt-0.5">
            {others.map((p) => (
              <li key={p.fileId}>
                <button
                  type="button"
                  onClick={() => onOpenPart(p.fileId)}
                  className={`flex w-full items-baseline justify-between gap-3 rounded-md px-1.5 py-2 sm:py-1.5 text-left hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
                >
                  <span className="min-w-0 truncate font-medium">{p.label}</span>
                  <span className="shrink-0 text-[11px] text-stone-400">{shortDate(p.last)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        type="button"
        onClick={onCompare}
        className={`mt-2 inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-md border border-stone-700 px-3 hover:bg-white/[0.06] hover:text-stone-100 cursor-pointer ${FOCUS}`}
      >
        <Rows3 className="h-3.5 w-3.5 text-[#d4af6a]" aria-hidden />
        Compare parts bar by bar
      </button>
    </div>
  );
}
