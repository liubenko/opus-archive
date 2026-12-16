"use client";

/** The Layers and View panels of the score viewer. */

import { useState } from "react";
import { ChevronDown, GitFork, Loader2 } from "lucide-react";
import { InkPicker, PhotoHistory } from "@/components/ScorePdfLayerTools";
import { VButton, VFOCUS, VSegmented, VSlider, VStepper, VSwitch } from "@/components/ScoreViewerUi";
import type { PhotoVersion } from "@/lib/pencil-history";

export interface LayerRow {
  id: number;
  title: string;
  type: string;
  author: string;
  /** The part it was written on, when that isn't the open one */
  part?: string | null;
  visible: boolean;
  /** Colour it is drawn in */
  dot: string;
  /** Colour chosen for the whole layer; null = as written */
  ink: string | null;
  /** Pages with marks, as the layer numbers them */
  pages: number[];
  owned: boolean;
  canFork: boolean;
  versions: PhotoVersion[];
  openVersion: string | null;
  /** "12 down-bows, 3 slurs" still shown as handwriting */
  toPrint: string | null;
  /** Some signs were changed from pencil to print */
  printed: boolean;
  /** …and are shown as handwriting again */
  handwriting: boolean;
}

const kind = (t: string) => t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** A switch row: what the layer is, and whether it is on the page */
function LayerHead({ layer, onToggle }: { layer: LayerRow; onToggle: (id: number, keepOthers: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={layer.visible}
      onClick={(e) => onToggle(layer.id, e.shiftKey)}
      className={`flex w-full items-center gap-3 rounded-xl text-left cursor-pointer ${VFOCUS}`}
    >
      <span
        className={`h-3 w-3 shrink-0 rounded-full shadow-[0_0_0_1.5px_rgba(255,255,255,0.3)] ${layer.visible ? "" : "opacity-40"}`}
        style={{ backgroundColor: layer.dot }}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-medium leading-snug ${layer.visible ? "text-[#f3efe6]" : "text-stone-300"}`}>
          {layer.title}
        </span>
        <span className="block truncate text-xs text-stone-400">
          {[kind(layer.type), layer.part, layer.author].filter(Boolean).join(", ")}
        </span>
      </span>
      <span
        aria-hidden
        className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-150 ${layer.visible ? "bg-[#d4af6a]" : "bg-white/15"}`}
      >
        <span
          className={`h-[18px] w-[18px] rounded-full transition-transform duration-150 motion-reduce:transition-none ${
            layer.visible ? "translate-x-[19px] bg-[#161411]" : "translate-x-[3px] bg-stone-200"
          }`}
        />
      </span>
    </button>
  );
}

export function LayersPanel({
  layers,
  others,
  loading,
  unmatched,
  signedIn,
  saving,
  openPage,
  onToggle,
  onPage,
  onInk,
  onHandwriting,
  onConvert,
  onOpenVersion,
  onFork,
}: {
  layers: LayerRow[];
  /** Written on another part or edition */
  others: LayerRow[];
  loading: boolean;
  unmatched: boolean;
  signedIn: boolean;
  saving: boolean;
  openPage: number;
  onToggle: (id: number, keepOthers: boolean) => void;
  onPage: (page: number) => void;
  onInk: (id: number, color: string | null) => void;
  onHandwriting: (id: number, on: boolean) => void;
  onConvert: (id: number, toPrint: boolean) => void;
  onOpenVersion: (id: number, v: PhotoVersion | null) => void;
  onFork: (id: number) => void;
}) {
  const [showOthers, setShowOthers] = useState(false);
  const sameKind = layers.some((l, i) => layers.findIndex((x) => x.type === l.type) !== i);
  return (
    <div className="space-y-5">
      {loading && layers.length === 0 ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
          Looking up layers
        </p>
      ) : layers.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-stone-400">
          {unmatched
            ? "Nobody has shared marks for this edition yet. Marks from other editions stay hidden, because they wouldn't land on the right notes. "
            : "Nobody has shared marks for this part yet. "}
          {signedIn ? "Press Annotate to write the first ones." : "Press Annotate to write your own, and sign in to keep them."}
        </p>
      ) : (
        <ul className="space-y-5">
          {layers.map((l) => (
            <li key={l.id}>
              <LayerHead layer={l} onToggle={onToggle} />
              {l.visible && (
                <div className="mt-3 space-y-3 pl-6">
                  {l.pages.length > 0 && (
                    <div className="-ml-1.5 flex flex-wrap items-center" role="group" aria-label={`Pages with marks of ${l.title}`}>
                      <span className="mr-1 pl-1.5 text-xs text-stone-400">{l.pages.length > 1 ? "Pages" : "Page"}</span>
                      {l.pages.map((p) => (
                        <button
                          key={p}
                          type="button"
                          aria-current={p === openPage || undefined}
                          onClick={() => onPage(p)}
                          className={`h-7 min-w-7 rounded-full px-1.5 text-xs font-medium tabular-nums transition-colors duration-150 cursor-pointer ${VFOCUS} ${
                            p === openPage ? "bg-[#f3efe6] text-[#161411]" : "text-stone-300 hover:bg-white/[0.08]"
                          }`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  )}
                  <InkPicker value={l.ink} onChange={(c) => onInk(l.id, c)} label={`Colour of ${l.title}`} />
                  {l.printed && (
                    <VSegmented
                      label="Show the signs as"
                      value={l.handwriting ? "hand" : "print"}
                      options={[
                        { value: "print", label: "Printed signs" },
                        { value: "hand", label: "Handwriting" },
                      ]}
                      onChange={(v) => onHandwriting(l.id, v === "hand")}
                    />
                  )}
                  {l.owned && l.toPrint && (
                    <div className="text-xs leading-relaxed text-stone-400">
                      {l.toPrint} in pencil.{" "}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => onConvert(l.id, true)}
                        className={`rounded font-medium text-[#e3c27d] hover:text-[#f3efe6] cursor-pointer disabled:opacity-40 ${VFOCUS}`}
                      >
                        Change to printed signs
                      </button>
                    </div>
                  )}
                  {l.owned && l.printed && l.handwriting && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => onConvert(l.id, false)}
                      className={`rounded text-xs font-medium text-[#e3c27d] hover:text-[#f3efe6] cursor-pointer disabled:opacity-40 ${VFOCUS}`}
                    >
                      Keep all of it as pencil
                    </button>
                  )}
                  {l.versions.length > 0 && (
                    <PhotoHistory versions={l.versions} open={l.openVersion} onOpen={(v) => onOpenVersion(l.id, v)} />
                  )}
                  {l.canFork && (
                    <VButton size="sm" kind="soft" onClick={() => onFork(l.id)} title="Makes your own copy of this layer to write on">
                      <GitFork className="h-3.5 w-3.5" aria-hidden />
                      Copy to edit
                    </VButton>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {sameKind && (
        <p className="text-xs leading-relaxed text-stone-400">
          Showing a layer hides others of its kind. Hold Shift to see both.
        </p>
      )}

      {others.length > 0 && (
        <section className="border-t border-white/[0.08] pt-3">
          <button
            type="button"
            onClick={() => setShowOthers((v) => !v)}
            aria-expanded={showOthers}
            className={`flex h-9 w-full items-center justify-between rounded-lg text-[13px] font-medium text-stone-300 hover:text-stone-50 cursor-pointer ${VFOCUS}`}
          >
            Written on other parts ({others.length})
            <ChevronDown
              className={`h-4 w-4 text-stone-400 transition-transform duration-150 motion-reduce:transition-none ${showOthers ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>
          {showOthers && (
            <>
              <p className="mb-4 mt-1 text-xs leading-relaxed text-stone-400">These may not land on the right notes here.</p>
              <ul className="space-y-4">
                {others.map((l) => (
                  <li key={l.id}>
                    <LayerHead layer={l} onToggle={onToggle} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

export function ViewPanel({
  markScale,
  onMarkScale,
  opacity,
  onOpacity,
  autoTurn,
  onAutoTurn,
  pageOffset,
  onPageOffset,
  currentPage,
  layerPage,
  listing,
  beta,
}: {
  markScale: number;
  onMarkScale: (v: number) => void;
  opacity: number;
  onOpacity: (v: number) => void;
  autoTurn: boolean;
  onAutoTurn: (v: boolean) => void;
  pageOffset: number;
  onPageOffset: (v: number) => void;
  currentPage: number;
  layerPage: number;
  /** Set when this PDF can be added to the archive */
  listing: { busy: boolean; matched: boolean; onSave: () => void } | null;
  /** Note recognition, admins only */
  beta: { on: boolean; onChange: (v: boolean) => void } | null;
}) {
  return (
    <div className="space-y-6">
      <VSwitch
        label="Turn pages with the music"
        hint="Needs bars or placed rehearsal marks in this part."
        checked={autoTurn}
        onChange={onAutoTurn}
      />
      <section className="space-y-4">
        <VSlider label="Size of marks" min={0.65} max={1.7} step={0.05} value={markScale} display={`${Math.round(markScale * 100)}%`} onChange={onMarkScale} />
        <VSlider label="Strength of marks" min={0.2} max={1} step={0.05} value={opacity} display={`${Math.round(opacity * 100)}%`} onChange={onOpacity} />
      </section>
      <section>
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-stone-200">Shift marks by pages</span>
          <VStepper
            value={pageOffset > 0 ? `+${pageOffset}` : pageOffset}
            onDown={() => onPageOffset(pageOffset - 1)}
            onUp={() => onPageOffset(pageOffset + 1)}
            downLabel="One page back"
            upLabel="One page on"
          />
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-stone-400">
          {pageOffset === 0
            ? "For a PDF with an extra cover page, when marks land on the wrong page."
            : `Page ${currentPage} of this PDF shows the marks of page ${layerPage}.`}
        </p>
      </section>
      {listing && (
        <section className="border-t border-white/[0.08] pt-5">
          <p className="text-[13px] text-stone-200">{listing.matched ? "This PDF is in the archive" : "Add this PDF to the archive"}</p>
          <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">
            The archive keeps its fingerprint, never the file, so the next reader with the same PDF finds its layers and bars.
          </p>
          <VButton kind="soft" onClick={listing.onSave} disabled={listing.busy}>
            {listing.busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
            {listing.matched ? "Update its fingerprint" : "Add it"}
          </VButton>
        </section>
      )}
      {beta && (
        <section className="border-t border-white/[0.08] pt-5">
          <VSwitch
            label="Note recognition (beta)"
            hint="Reads pitches from the page and suggests cello fingerings. Only admins see this."
            checked={beta.on}
            onChange={beta.onChange}
          />
        </section>
      )}
    </div>
  );
}
