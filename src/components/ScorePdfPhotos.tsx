"use client";

import { Camera, ChevronRight, Rows3 } from "lucide-react";
import { PhotoHistory, shortDate, SignSwitch } from "@/components/ScorePdfLayerTools";
import { VButton, VFOCUS } from "@/components/ScoreViewerUi";
import type { LayerSigns, PhotoVersion } from "@/lib/pencil-history";

/** Everything photographed for this work: the dated versions of the open part, then the other parts. */

export interface PhotoLayer {
  layerId: number;
  title: string;
  /** Newest first */
  versions: PhotoVersion[];
  /** What was recognised in it, if this reader can change how it is shown */
  signs: LayerSigns | null;
}
export interface PhotoPart {
  fileId: number;
  label: string;
  /** Date of its last photo */
  last: string;
}

export function PhotosPanel({
  layers,
  others,
  open,
  signedIn,
  saving,
  onPrintSigns,
  onAdd,
  onOpenVersion,
  onOpenPart,
  onCompare,
}: {
  layers: PhotoLayer[];
  others: PhotoPart[];
  /** The version on the page */
  open: { layerId: number; stamp: string } | null;
  signedIn: boolean;
  saving: boolean;
  onPrintSigns: (layerId: number, print: boolean) => void;
  onAdd: () => void;
  onOpenVersion: (layerId: number, version: PhotoVersion | null) => void;
  onOpenPart: (fileId: number) => void;
  onCompare: () => void;
}) {
  return (
    <div className="space-y-6">
      {layers.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-stone-400">
          Photograph a marked page of this part. Its bowings are lifted off the paper and kept here under the date of the photo.
        </p>
      ) : (
        <div className="space-y-5">
          {layers.map((l) => (
            <div key={l.layerId}>
              <PhotoHistory
                label={layers.length > 1 ? l.title : null}
                versions={l.versions}
                open={open?.layerId === l.layerId ? open.stamp : null}
                onOpen={(v) => onOpenVersion(l.layerId, v)}
              />
              {l.signs && (
                <div className="mt-2 space-y-1.5">
                  <SignSwitch
                    label={`Signs of ${l.title}`}
                    as={l.signs.as}
                    disabled={saving}
                    onChange={(print) => onPrintSigns(l.layerId, print)}
                  />
                  <p className="text-xs leading-relaxed text-stone-400">
                    {l.signs.found} found. To correct one, press Annotate and select it.
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div>
        <VButton kind="primary" size="lg" className="w-full" onClick={onAdd}>
          <Camera className="h-4 w-4" aria-hidden />
          Add a photo
        </VButton>
        <p className="mt-2.5 text-xs leading-relaxed text-stone-400">
          {signedIn
            ? "The marks go to your account, and only you see them unless you share the layer. The photo itself isn't kept."
            : "Sign in before adding a photo, or its marks are lost when you close the score."}
        </p>
      </div>

      <section>
        {others.length > 0 && (
          <>
            <h3 className="text-[13px] font-medium text-stone-200">Other parts</h3>
            <ul className="-mx-3 mt-1">
              {others.map((p) => (
                <li key={p.fileId}>
                  <button
                    type="button"
                    onClick={() => onOpenPart(p.fileId)}
                    className={`flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] text-stone-200 transition-colors duration-150 hover:bg-white/[0.07] cursor-pointer ${VFOCUS}`}
                  >
                    <span className="min-w-0 flex-1 truncate">{p.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-stone-400">{shortDate(p.last)}</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-stone-400" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <VButton kind="soft" className="mt-2 w-full" onClick={onCompare}>
          <Rows3 className="h-4 w-4" aria-hidden />
          Compare parts bar by bar
        </VButton>
      </section>
    </div>
  );
}
