"use client";

/** The Layers and View panels of the score viewer. */

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronDown, GitFork, Loader2, PenLine, Pencil, Plus } from "lucide-react";
import { InkPicker, shortDate, SignSwitch } from "@/components/ScorePdfLayerTools";
import { VButton, VFOCUS, VSegmented, VSlider, VStepper, VSwitch, WELL } from "@/components/ScoreViewerUi";
import type { LayerSigns } from "@/lib/pencil-history";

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
  /** Marks on it now; null while they are being read */
  marks: number | null;
  /** Date of its last photo, if its marks were lifted off photos */
  photo: string | null;
  /** Who can see it */
  visibility: string;
  owned: boolean;
  canFork: boolean;
  /** Bowings and slurs recognised in the pencil, if it can be shown both ways */
  signs: LayerSigns | null;
}

/** What a layer is called and who sees it */
export interface LayerSetup {
  title: string;
  visibility: string;
}

const kind = (t: string) => (t === "mixed" ? "All markings" : t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
const WHO: Record<string, string> = { private: "Only you see it", unlisted: "Seen with its link", ensemble: "Your ensemble sees it", public: "Everyone sees it" };

/** Where the marks came from, how many there are, and who sees them */
function about(l: LayerRow): string {
  const count = l.marks === null ? null : l.marks === 0 ? "Nothing on it yet" : `${l.marks} mark${l.marks === 1 ? "" : "s"}`;
  return [
    l.part,
    l.photo ? `From rehearsal photos, last ${shortDate(l.photo)}` : l.owned ? null : kind(l.type),
    count,
    l.id < 0 ? "Not saved yet" : l.owned ? WHO[l.visibility] : `By ${l.author}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A switch row: what the layer is, and whether it is on the page */
function LayerHead({ layer, writing, onToggle }: { layer: LayerRow; writing?: boolean; onToggle: (id: number, keepOthers: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={layer.visible}
      onClick={(e) => onToggle(layer.id, e.shiftKey)}
      className={`flex w-full items-start gap-3 rounded-xl text-left cursor-pointer ${VFOCUS}`}
    >
      <span
        className={`mt-1 h-3 w-3 shrink-0 rounded-full shadow-[0_0_0_1.5px_rgba(255,255,255,0.3)] ${layer.visible ? "" : "opacity-40"}`}
        style={{ backgroundColor: layer.dot }}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className={`flex items-center gap-1.5 text-sm font-medium leading-snug ${layer.visible ? "text-[#f3efe6]" : "text-stone-300"}`}>
          <span className="min-w-0 break-words">{layer.title}</span>
          {layer.photo && <Camera className="h-3.5 w-3.5 shrink-0 text-stone-400" aria-hidden />}
        </span>
        <span className="mt-0.5 block text-xs leading-relaxed text-stone-400">{about(layer)}</span>
        {writing && (
          <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#e3c27d]">
            <PenLine className="h-3.5 w-3.5" aria-hidden />
            You are writing on this one
          </span>
        )}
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

/** Name and audience: for a new layer, and to change one */
function LayerForm({
  first,
  action,
  onSubmit,
  onCancel,
  children,
}: {
  first: LayerSetup;
  action: string;
  /** Resolves to what went wrong, or null */
  onSubmit: (setup: LayerSetup) => Promise<string | null>;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const [title, setTitle] = useState(first.title);
  const [who, setWho] = useState(first.visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  useEffect(() => field.current?.select(), []);
  const known = first.visibility !== "private" && first.visibility !== "public";
  return (
    <form
      className="space-y-3"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onCancel();
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        setBusy(true);
        setError(null);
        const wrong = await onSubmit({ title: title.trim(), visibility: who });
        setBusy(false);
        if (wrong) setError(wrong);
      }}
    >
      <label className="block">
        <span className="text-xs text-stone-400">Name</span>
        <input
          ref={field}
          value={title}
          maxLength={140}
          onChange={(e) => setTitle(e.target.value)}
          className={`mt-1 h-10 w-full rounded-xl px-3 text-sm text-stone-100 max-sm:text-base ${WELL} ${VFOCUS}`}
        />
      </label>
      <div>
        <span className="mb-1 block text-xs text-stone-400">Who sees it</span>
        <VSegmented
          grow
          label="Who sees it"
          value={who}
          options={[
            { value: "private", label: "Only me" },
            ...(known ? [{ value: first.visibility, label: first.visibility === "ensemble" ? "Ensemble" : "With link" }] : []),
            { value: "public", label: "Everyone" },
          ]}
          onChange={setWho}
        />
      </div>
      {error && (
        <p role="alert" className="text-xs leading-relaxed text-amber-200">
          {error}
        </p>
      )}
      <div className="flex items-center gap-1">
        <VButton type="submit" kind="primary" disabled={busy || !title.trim()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
          {action}
        </VButton>
        <VButton onClick={onCancel}>Cancel</VButton>
        {children && <span className="ml-auto">{children}</span>}
      </div>
    </form>
  );
}

/** Two ways to get a layer, each saying what happens */
function AddRow({ icon, title, hint, disabled, onClick }: { icon: React.ReactNode; title: string; hint: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-white/[0.07] cursor-pointer disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent ${VFOCUS}`}
    >
      <span className="mt-0.5 text-[#d4af6a]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-stone-100">{title}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-stone-400">{hint}</span>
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
  writingOn,
  adding,
  newTitle,
  cannotAdd,
  photoLayer,
  onAdding,
  onCreate,
  onChange,
  onDelete,
  onWrite,
  onPhoto,
  onToggle,
  onPage,
  onInk,
  onPrintSigns,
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
  /** The layer the pen writes on, while annotating */
  writingOn: number | "scratch" | null;
  /** The form for a new layer is open */
  adding: boolean;
  newTitle: string;
  /** Why this part can't have a stored layer, if it can't */
  cannotAdd: string | null;
  /** Name of the layer the next photo of this part goes on with */
  photoLayer: string | null;
  onAdding: (open: boolean) => void;
  onCreate: (setup: LayerSetup) => Promise<string | null>;
  onChange: (id: number, setup: LayerSetup) => Promise<string | null>;
  onDelete: (id: number) => Promise<string | null>;
  onWrite: (id: number) => void;
  onPhoto: () => void;
  onToggle: (id: number, keepOthers: boolean) => void;
  onPage: (page: number) => void;
  onInk: (id: number, color: string | null) => void;
  onPrintSigns: (id: number, print: boolean) => void;
  onFork: (id: number) => void;
}) {
  const [showOthers, setShowOthers] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [deleting, setDeleting] = useState<{ busy: boolean; error: string | null } | null>(null);
  const edit = (id: number | null) => {
    setDeleting(null);
    setEditing(id);
  };
  const sameKind = layers.some((l, i) => layers.findIndex((x) => x.type === l.type) !== i);
  return (
    <div className="space-y-5">
      {loading && layers.length === 0 ? (
        <p role="status" className="flex items-center gap-2 text-[13px] text-stone-400">
          <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />
          Looking up layers
        </p>
      ) : layers.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-stone-300">
          {unmatched
            ? "No layers on this edition yet. Marks from other editions stay hidden, because they wouldn't land on the right notes."
            : signedIn
              ? "No layers on this part yet."
              : "Nobody has shared a layer on this part."}
          {!signedIn && " Your own layers show once you sign in."}
        </p>
      ) : (
        <ul className="space-y-5">
          {layers.map((l) => (
            <li key={l.id}>
              <LayerHead layer={l} writing={writingOn === l.id} onToggle={onToggle} />
              {editing === l.id ? (
                <div className="mt-3 pl-6">
                  {deleting ? (
                    <div className="space-y-3">
                      <p className="text-[13px] leading-relaxed text-stone-200">
                        Delete “{l.title}”{l.marks ? ` and its ${l.marks} mark${l.marks === 1 ? "" : "s"}` : ""}? This can&apos;t be undone.
                      </p>
                      {deleting.error && (
                        <p role="alert" className="text-xs text-amber-200">
                          {deleting.error}
                        </p>
                      )}
                      <div className="flex gap-1">
                        <VButton
                          kind="danger"
                          disabled={deleting.busy}
                          onClick={async () => {
                            setDeleting({ busy: true, error: null });
                            const error = await onDelete(l.id);
                            if (error) setDeleting({ busy: false, error });
                            else edit(null);
                          }}
                        >
                          {deleting.busy && <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden />}
                          Delete layer
                        </VButton>
                        <VButton kind="soft" disabled={deleting.busy} onClick={() => edit(null)}>
                          Keep it
                        </VButton>
                      </div>
                    </div>
                  ) : (
                    <LayerForm
                      first={{ title: l.title, visibility: l.visibility }}
                      action="Save"
                      onCancel={() => edit(null)}
                      onSubmit={async (setup) => {
                        const error = await onChange(l.id, setup);
                        if (!error) edit(null);
                        return error;
                      }}
                    >
                      <VButton kind="danger" onClick={() => setDeleting({ busy: false, error: null })}>
                        Delete
                      </VButton>
                    </LayerForm>
                  )}
                </div>
              ) : (
                l.visible && (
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
                    {l.marks !== 0 && <InkPicker value={l.ink} onChange={(c) => onInk(l.id, c)} label={`Colour of ${l.title}`} />}
                    {l.signs && (
                      <div className="space-y-1.5">
                        <SignSwitch
                          label={`Signs of ${l.title}`}
                          as={l.signs.as}
                          disabled={saving}
                          onChange={(print) => onPrintSigns(l.id, print)}
                        />
                        <p className="text-xs leading-relaxed text-stone-400">
                          {l.signs.found} found.{l.owned && " To correct one, write on this layer and select it."}
                        </p>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1">
                      {l.owned && writingOn !== l.id && (
                        <VButton size="sm" kind="soft" onClick={() => onWrite(l.id)}>
                          <PenLine className="h-3.5 w-3.5" aria-hidden />
                          Write on it
                        </VButton>
                      )}
                      {l.owned && l.id > 0 && signedIn && (
                        <VButton size="sm" kind="soft" onClick={() => edit(l.id)} title="Change its name or who sees it, or delete it">
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          Edit
                        </VButton>
                      )}
                      {l.canFork && (
                        <VButton size="sm" kind="soft" onClick={() => onFork(l.id)} title="Makes your own copy of this layer to write on">
                          <GitFork className="h-3.5 w-3.5" aria-hidden />
                          Copy to edit
                        </VButton>
                      )}
                    </div>
                  </div>
                )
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

      <section className="border-t border-white/[0.08] pt-4">
        <h3 className="text-[13px] font-medium text-stone-100">Add a layer</h3>
        <p className="mt-1 text-xs leading-relaxed text-stone-400">
          A layer is a clear sheet over the score. Your marks are on the sheet, so the printed page never changes and you can switch them off.
        </p>
        {adding ? (
          <div className="mt-3">
            <LayerForm first={{ title: newTitle, visibility: "private" }} action="Add layer" onSubmit={onCreate} onCancel={() => onAdding(false)} />
          </div>
        ) : (
          <div className="-mx-3 mt-2">
            <AddRow
              icon={<Plus className="h-4 w-4" aria-hidden />}
              title="Write your own"
              hint={cannotAdd ? "An empty sheet for bowings, fingerings and notes." : "Starts an empty sheet for bowings, fingerings and notes."}
              disabled={cannotAdd !== null}
              onClick={() => onAdding(true)}
            />
            <AddRow
              icon={<Camera className="h-4 w-4" aria-hidden />}
              title="Add rehearsal photos"
              hint={
                photoLayer
                  ? `Photograph the marked paper part. What is new in pencil joins “${photoLayer}”.`
                  : "Photograph the marked paper part. The pencil is lifted off the photo and becomes its own layer."
              }
              onClick={onPhoto}
            />
          </div>
        )}
        {cannotAdd && (
          <p className="mt-2 text-xs leading-relaxed text-amber-200">
            {signedIn ? (
              cannotAdd
            ) : (
              <>
                <a href="/studio" target="_blank" rel="noreferrer" className={`rounded font-medium underline underline-offset-2 hover:text-amber-100 ${VFOCUS}`}>
                  Sign in
                </a>{" "}
                to keep layers. Until then, your marks are gone when you close the score.
              </>
            )}
          </p>
        )}
      </section>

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
