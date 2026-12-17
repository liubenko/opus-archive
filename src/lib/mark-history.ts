/**
 * The history of a part: what was written, changed or taken away, and when. Every mark carries its own
 * dates, so any earlier state of a page can be shown again and no second copy of it is stored.
 *
 *  - On paper: the photo a mark first appeared in (`takenOn`) and the one it was gone from (`erasedOn`).
 *  - In the app: when it was written (`since`), became another sign (`changedOn`) or was removed (`gone`).
 *    For marks from a photo, `since` and `gone` say when that photo arrived here.
 *
 * `dateEdits` sets the app's dates when a page is stored. `momentsOf` groups everything into the points
 * of a timeline, `newsOf` finds what arrived since the reader last looked, `marksAt` shows a page as it
 * was. Marks from before this was kept have no dates: they are the starting point.
 */

import { countSigns, inkOf, isCurrent, SAME_SITTING, sameSitting, signOf, stampTime, toPencil, toPrinted } from "./pencil-history";
import type { OverlayMark, OverlayStroke } from "./score-backbone";

export interface DatedPage {
  marks: OverlayMark[];
  strokes: OverlayStroke[];
}
export type DatedPages = Record<number, DatedPage>;

const ms = (stamp: string | undefined) => (stamp ? stampTime(stamp) : null);

export const liveStrokes = (strokes: OverlayStroke[]) => (strokes.some((s) => s.gone) ? strokes.filter((s) => !s.gone) : strokes);

// ---- Storing ----

/** How far a mark may be nudged and still be the same one on the same note (share of the page) */
const NUDGE = 0.012;

const sameMark = (a: OverlayMark, b: OverlayMark) =>
  (signOf(a) ?? a.type) === (signOf(b) ?? b.type) &&
  (a.text ?? "") === (b.text ?? "") &&
  Math.abs(a.x - b.x) < NUDGE &&
  Math.abs(a.y - b.y) < NUDGE &&
  (a.x2 === undefined || b.x2 === undefined || Math.abs(a.x2 - b.x2) < 2 * NUDGE);

/** Naming handwriting that was misread corrects the reading; nothing has changed in the music */
function correctsReading(a: OverlayMark, b: OverlayMark): boolean {
  if (!inkOf(a) || !inkOf(b)) return false;
  // Turning it between pencil and print moves the mark to where its sign belongs
  if (Boolean(a.written) !== Boolean(b.written)) return true;
  const [from, to] = [signOf(a), signOf(b)];
  return from !== to && (!from || !to || from === "slur" || to === "slur");
}

/** When a mark arrived as it is now */
const cameOn = (m: OverlayMark) => m.changedOn ?? m.since ?? m.takenOn;

/**
 * Puts dates on what was changed in the app since the page was last stored. What was written and
 * changed again within one sitting counts once; what was taken back leaves no trace.
 * `reread`: photos whose marks were replaced by a new reading of them.
 */
export function dateEdits(before: DatedPage, after: DatedPage, now: string, reread: string[] = []): DatedPage {
  const tag = Date.parse(now).toString(36);
  const had = new Map(before.marks.map((m) => [m.id, m]));
  const marks: OverlayMark[] = [];
  const settled = new Set<string>();
  /** The state a mark had until now, kept for the history */
  const past = (m: OverlayMark): OverlayMark => ({ ...m, id: `${m.id}~${tag}`, gone: now });
  for (const m of after.marks) {
    if (m.type === "whiteout") {
      marks.push(m);
      continue;
    }
    const old = had.get(m.id);
    if (!old) {
      // The same photo read again is no news
      const twin = m.takenOn && !m.since ? before.marks.find((o) => sameSitting(o.takenOn, m.takenOn)) : undefined;
      marks.push(m.since ? m : { ...m, since: (twin && (twin.since ?? twin.takenOn)) ?? now });
      continue;
    }
    const dates = { since: old.since, changedOn: old.changedOn };
    const kept: OverlayMark = { ...m, ...dates };
    if (!isCurrent(old)) {
      // Still history, or back on the page
      if (!isCurrent(m)) marks.push({ ...kept, gone: m.gone ?? old.gone });
      else if (old.leftOut || old.erasedOn || sameSitting(old.gone, now)) marks.push({ ...kept, gone: undefined });
      else marks.push({ ...old, id: `${old.id}~${tag}` }, { ...kept, gone: undefined, changedOn: now });
      continue;
    }
    const fresh = sameSitting(cameOn(old), now);
    // Changed a moment ago and back to what it was before that
    const prior = fresh && old.changedOn && before.marks.find((o) => o.gone === old.changedOn && o.id.startsWith(`${m.id}~`));
    if (prior && isCurrent(m) && sameMark(prior, m)) {
      settled.add(prior.id);
      marks.push({ ...m, since: prior.since, changedOn: prior.changedOn });
      continue;
    }
    if (m.erasedOn) marks.push({ ...kept, gone: now });
    // A sign taken off the page was a decision; anything else that came with the photo wasn't music
    else if (m.leftOut) marks.push(!fresh && signOf(old) ? { ...old, gone: now } : kept);
    else if (!isCurrent(m) || fresh || sameMark(old, m) || correctsReading(old, m)) marks.push(kept);
    else marks.push(past(old), { ...kept, changedOn: now });
  }
  const ids = new Set(after.marks.map((m) => m.id));
  for (const m of before.marks) {
    if (ids.has(m.id) || settled.has(m.id) || m.type === "whiteout") continue;
    if (reread.some((stamp) => sameSitting(m.takenOn, stamp))) continue;
    if (m.gone && !m.erasedOn) marks.push(m);
    else if (!isCurrent(m)) continue;
    else if (!m.takenOn && !sameSitting(cameOn(m), now)) marks.push({ ...m, gone: now });
  }

  const hadStrokes = new Map(before.strokes.map((s) => [s.id, s]));
  const strokes = after.strokes.map((s) => {
    const old = hadStrokes.get(s.id);
    return old ? { ...s, since: old.since } : s.since ? s : { ...s, since: now };
  });
  const left = new Set(after.strokes.map((s) => s.id));
  for (const s of before.strokes) if (!left.has(s.id) && (s.gone || !sameSitting(s.since, now))) strokes.push(s.gone ? s : { ...s, gone: now });
  return { marks: marks.filter((m) => !settled.has(m.id)).map(tidy), strokes };
}

/** Without the empty dates: they would make equal marks look different */
function tidy(m: OverlayMark): OverlayMark {
  if (!("since" in m || "changedOn" in m || "gone" in m)) return m;
  const { since, changedOn, gone, ...rest } = m;
  return { ...rest, ...(since ? { since } : {}), ...(changedOn ? { changedOn } : {}), ...(gone ? { gone } : {}) };
}

/** A page without what one photo brought, for reading that photo again */
export function withoutPhoto(marks: OverlayMark[], taken: string): OverlayMark[] {
  return marks.flatMap((m) => {
    if (sameSitting(m.takenOn, taken)) return [];
    if (!m.erasedOn || !sameSitting(m.erasedOn, taken)) return [m];
    const { erasedOn: _e, gone: _g, wasPrinted, ...back } = m;
    return [wasPrinted ? toPrinted(back) : back];
  });
}

// ---- Reading it back ----

/** One thing on a page, with the moments it came and went */
interface Dated {
  mark: OverlayMark;
  /** On the timeline: the date of the photo, or of the edit */
  start: number | null;
  end: number | null;
  /** When it got here */
  came: number | null;
  went: number | null;
  photoStart: boolean;
  photoEnd: boolean;
}

/** A pen stroke, listed among the marks by the box it takes up */
export function strokeAsMark(s: OverlayStroke): OverlayMark {
  const xs = s.points.map((p) => p[0]);
  const ys = s.points.map((p) => p[1]);
  return {
    id: s.id,
    type: "line",
    x: Math.min(...xs),
    y: Math.min(...ys),
    x2: Math.max(...xs),
    y2: Math.max(...ys),
    text: s.tool,
    color: s.color,
    since: s.since,
    gone: s.gone,
  };
}

const shownAs = (m: OverlayMark) => (m.erasedOn && m.wasPrinted ? toPrinted(m) : m);

function datedOn(page: DatedPage): Dated[] {
  const marks = page.marks.filter((m) => !m.leftOut && m.type !== "whiteout");
  return [...marks, ...page.strokes.map(strokeAsMark)].flatMap((m) => {
    const start = ms(m.changedOn ?? m.takenOn ?? m.since);
    const end = ms(m.erasedOn ?? m.gone);
    if (start !== null && end !== null && end <= start) return [];
    return [
      {
        mark: shownAs(m),
        start,
        end,
        came: ms(cameOn(m)),
        went: ms(m.gone ?? m.erasedOn),
        photoStart: Boolean(m.takenOn && !m.changedOn),
        photoEnd: Boolean(m.erasedOn),
      },
    ];
  });
}

export interface MarkChange {
  /** The mark on the page, or the one that is gone */
  id: string;
  page: number;
  kind: "added" | "erased" | "changed";
  mark: OverlayMark;
  /** What it was before it changed */
  was?: OverlayMark;
  /** Seen on paper, as opposed to written in the app */
  photo: boolean;
}

const middle = (m: OverlayMark): [number, number] => {
  const ink = inkOf(m);
  if (ink) return [(ink.x + ink.x2) / 2, (ink.y + ink.y2) / 2];
  return [(m.x + (m.x2 ?? m.x)) / 2, (m.y + (m.y2 ?? m.y)) / 2];
};

const kindOf = (m: OverlayMark) => `${signOf(m) ?? m.type}:${m.type === "line" ? "" : (m.text ?? "")}`;

/** What came and went on one page within a stretch of time */
function changesOn(page: number, all: Dated[], within: (t: number | null) => boolean, from: "start" | "came", to: "end" | "went"): MarkChange[] {
  // The first photo of a page shows what was there already
  const firstPhoto = Math.min(...all.flatMap((d) => (d.mark.takenOn ? [(from === "came" ? ms(d.mark.since) : null) ?? stampTime(d.mark.takenOn)] : [])));
  const added: Dated[] = [];
  const erased: Dated[] = [];
  for (const d of all) {
    const came = within(d[from]);
    const went = within(d[to]);
    if (came === went) continue;
    if (went) erased.push(d);
    else if (!(d.photoStart && within(firstPhoto))) added.push(d);
  }
  const out: MarkChange[] = [];
  const gone = new Set(erased);
  for (const d of added) {
    const [x, y] = middle(d.mark);
    // Something else in the same place: one change, not two
    const old = [...gone].find((e) => {
      const [ex, ey] = middle(e.mark);
      return Math.abs(ex - x) < 0.018 && Math.abs(ey - y) < 0.02 && e.mark.type !== "line" && d.mark.type !== "line";
    });
    if (!old) {
      out.push({ id: d.mark.id, page, kind: "added", mark: d.mark, photo: d.photoStart });
      continue;
    }
    gone.delete(old);
    if (kindOf(old.mark) !== kindOf(d.mark)) out.push({ id: d.mark.id, page, kind: "changed", mark: d.mark, was: old.mark, photo: d.photoStart });
  }
  for (const e of gone) out.push({ id: e.mark.id, page, kind: "erased", mark: e.mark, photo: e.photoEnd });
  return out;
}

export interface HistorySource<K> {
  key: K;
  pages: DatedPages;
}

/** One point on the timeline: a photo, or an hour of writing in the app */
export interface Moment<K = number> {
  stamp: string;
  from: number;
  /** Last change that still belongs to it */
  until: number;
  photo: boolean;
  app: boolean;
  /** What changed, by source */
  changes: Map<K, MarkChange[]>;
  /** Pages photographed for the first time, by source */
  firstPages: Map<K, number[]>;
  added: number;
  erased: number;
  changed: number;
}

export const tally = (list: Iterable<MarkChange>) => {
  const n = { added: 0, erased: 0, changed: 0 };
  for (const c of list) n[c.kind]++;
  return n;
};

/** Every point in the history of some layers, oldest first */
export function momentsOf<K>(sources: HistorySource<K>[]): Moment<K>[] {
  const read = sources.map((s) => ({
    key: s.key,
    pages: Object.entries(s.pages).map(([n, p]) => ({ page: Number(n), all: datedOn(p) })),
  }));
  const times = new Set<number>();
  for (const s of read) for (const p of s.pages) for (const d of p.all) for (const t of [d.start, d.end]) if (t !== null) times.add(t);
  const out: Moment<K>[] = [];
  for (const t of [...times].sort((a, b) => a - b)) {
    const last = out[out.length - 1];
    if (last && t - last.until <= SAME_SITTING) last.until = t;
    else
      out.push({
        stamp: new Date(t).toISOString(),
        from: t,
        until: t,
        photo: false,
        app: false,
        changes: new Map(),
        firstPages: new Map(),
        added: 0,
        erased: 0,
        changed: 0,
      });
  }
  for (const m of out) {
    const within = (t: number | null) => t !== null && t >= m.from && t <= m.until;
    for (const s of read) {
      const list = s.pages.flatMap((p) => changesOn(p.page, p.all, within, "start", "end"));
      if (list.length) m.changes.set(s.key, list);
      const first = s.pages
        .filter((p) => {
          const photos = p.all.filter((d) => d.mark.takenOn).map((d) => stampTime(d.mark.takenOn as string));
          return photos.length > 0 && within(Math.min(...photos));
        })
        .map((p) => p.page);
      if (first.length) m.firstPages.set(s.key, first);
      for (const p of s.pages)
        for (const d of p.all) {
          if (within(d.start)) m[d.photoStart ? "photo" : "app"] = true;
          if (within(d.end)) m[d.photoEnd ? "photo" : "app"] = true;
        }
      const n = tally(list);
      m.added += n.added;
      m.erased += n.erased;
      m.changed += n.changed;
    }
  }
  // Photos that showed nothing new still count as a look at the paper; an edit that came to nothing doesn't
  return out.filter((m) => m.photo || m.added + m.erased + m.changed > 0);
}

/** What arrived in a layer after the reader last looked, up to when it was opened now */
export function newsOf(pages: DatedPages, seen: number, opened: number): MarkChange[] {
  const within = (t: number | null) => t !== null && t > seen && t <= opened;
  return Object.entries(pages).flatMap(([n, p]) => changesOn(Number(n), datedOn(p), within, "came", "went"));
}

/** A page as it was at a moment (null = now). `pencil`: the handwriting instead of the printed signs */
export function marksAt(marks: OverlayMark[], until: number | null, pencil = false): OverlayMark[] {
  const on =
    until === null
      ? marks.filter(isCurrent)
      : marks.filter((m) => {
          if (m.leftOut) return false;
          const start = ms(m.changedOn ?? m.takenOn ?? m.since);
          const end = ms(m.erasedOn ?? m.gone);
          return (start === null || start <= until) && (end === null || end > until);
        });
  return pencil ? on.map((m) => toPencil(shownAs(m))) : on.map(shownAs);
}
export function strokesAt(strokes: OverlayStroke[], until: number | null): OverlayStroke[] {
  if (until === null) return liveStrokes(strokes);
  return strokes.filter((s) => {
    const start = ms(s.since);
    const end = ms(s.gone);
    return (start === null || start <= until) && (end === null || end > until);
  });
}

// ---- In words ----

const NAMES: Partial<Record<OverlayMark["type"], string>> = {
  down_bow: "down-bow",
  up_bow: "up-bow",
  slur: "slur",
  thumb: "thumb",
  shift: "shift",
  crescendo: "crescendo hairpin",
  decrescendo: "diminuendo hairpin",
  breath: "breath mark",
  fermata: "fermata",
  eyeglasses: "eyeglasses",
  harmonic: "harmonic",
  pizz: "pizz.",
  arco: "arco",
  cut: "cut",
  cut_box: "cut",
  pencil: "pencil mark",
  comment: "comment",
  arrow: "arrow",
};

export function nameOfMark(m: OverlayMark): string {
  const type = signOf(m) ?? m.type;
  const text = m.text?.trim();
  if (type === "line") return text === "highlighter" ? "highlighting" : text === "pen" ? "pen drawing" : "line";
  if (type === "fingering") return text ? `finger ${text}` : "fingering";
  if (type === "string" || type === "string_span") return text ? (/^[IV]+$/.test(text) ? `string ${text}` : text) : "string";
  if (type === "comment") return text ? `“${text}”` : "comment";
  return NAMES[type] ?? (text || "mark");
}

export function describe(c: MarkChange): string {
  const name = nameOfMark(c.mark);
  if (c.kind === "changed" && c.was) return `${nameOfMark(c.was)} became ${name}`;
  if (c.kind === "erased") return `${name} ${c.photo ? "rubbed out" : "removed"}`;
  return `new ${name}`;
}

/** "3 down-bows and 1 slur", or a plain count where there are other things too */
export function countThings(list: MarkChange[]): string {
  const signs = list.map((c) => signOf(c.mark));
  return signs.every(Boolean) ? countSigns(signs) : `${list.length} mark${list.length === 1 ? "" : "s"}`;
}
