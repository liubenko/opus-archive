# Opus Archive — Architecture & Codebase Map

> Quick orientation for contributors and coding agents.
> Stack: **Next.js 15 (App Router)** + **React 19** + **Tailwind CSS 4** + **TypeScript 5.8** deployed to **Cloudflare Workers** via **`vinext-cloudflare`** (`vite.config.ts`, `cloudflare.config.ts`), backed by **Supabase** (`composers`, `iyfzoobqtegrrvexcqkk`).

---

## 1. Directory Layout

```text
src/
  app/
    layout.tsx                  # Root layout: ThemeProvider, GlobalPlayerProvider, Navbar, SitePlayerDock
    globals.css                 # Tailwind v4 + custom keyframes (e.g. opus-avatar-pop)
    page.tsx                    # Homepage: Composer Directory, Masterwork of the Day, On This Day
    works/
      page.tsx                  # Master Works & Opus Index (server-backed search & filters)
      [slug]/page.tsx           # Work Detail Page (Listening, Movements, IMSLP/Layers, Opera Companion)
    composers/[slug]/page.tsx   # Composer profile, lifespan overlap bar, works catalog
    calendar/page.tsx           # Composer Birthdays & Memorials + multi-year anniversaries
    excerpts/                   # Orchestral Excerpts Lab (OSMD MusicXML, gesture editor, A-B loop)
    dictionary/                 # Interactive Music Dictionary (terms + cross-work references)
    explore/page.tsx            # Influence Graph, Alluvial Flow, Lifespan Timeline
    stage/                      # World Stage: MapLibre GL venues atlas, artists/[slug], venues/[slug]
    studio/page.tsx             # My Studio (Personal Cabinet 2.0)
    musicians/[handle]/page.tsx # Public musician profile
    programs/[slug]/page.tsx    # Shareable recital program sheet (print/PDF)
    admin/page.tsx              # Admin Panel (app_metadata.role = 'admin')
    docs/api/page.tsx           # Interactive API v1 playground
    api/
      v1/                       # Public & JWT-authenticated REST API
      admin/                    # Admin-only enrichment, dedup, import, moderation endpoints
  components/                   # UI & interactive client components
  lib/                          # Shared helpers (supabase, streaming, reflections, score-backbone, etc.)
  types/database.ts             # Full Supabase generated/maintained TypeScript types
scripts/                        # Node.js ingestion & enrichment scripts (OpenOpus, MB, IMSLP, Seasons)
supabase/                       # Local SQL migration reference files
```

---

## 2. Key Interactive Components

| Component | Responsibility |
| --- | --- |
| `src/components/GlobalPlayerContext.tsx` | Site-wide persistent playback state (YouTube `postMessage` sync, movements/chapters, rehearsal landmarks, Apple Music & Spotify switching). |
| `src/components/SitePlayerDock.tsx` | Fixed bottom concert-hall dock (`z-[60]`): 3-tier timeline (Movements → Sections → Rehearsal Letters), animated avatar-to-comic-bubble comments, expandable Structure & Comments drawer, Tap-to-Sync timings, corner YouTube mini-video. |
| `src/components/WorkListeningPanel.tsx` | Reference recordings list on `/works/[slug]`, YouTube thumbnails, World Stage performer avatars, and `RecordingFormEditor.tsx` (YouTube auto-fill). |
| `src/components/WorkMovementsSection.tsx` | Movements 2.0: Architectural Proportion Bar, With/No Repeats timing toggle, clickable `MetronomeBadge.tsx`, `attacca` bridge, dictionary popups, and Deep Study trigger. |
| `src/components/MovementDeepStudyDrawer.tsx` | Slide-over movement study drawer (`?movement=N`): provenance, formal architecture map, musicological analysis, sources, admin AI enrich/edit, community edit suggestions, and **Community Reflections** tab (`MovementReflectionsPanel.tsx`). |
| `src/components/WorkImslpEditions.tsx` | Unified IMSLP Scores, Parts & Shared Overlay Layers with batched `cdn.imslp.org` thumbnails, instrument pills, and left-anchored hover previews. |
| `src/components/ScorePdfPreviewModal.tsx` | Floating Live PDF Score viewer (`pdfjs-dist` + IndexedDB local vault). Layout: one dark window around the page. The header holds Back and the title, a capsule in the middle and the page/zoom controls with the ⋯ menu (export, full screen, switch PDF, rehearsal marks). The capsule (`NowCapsule` in `ScoreViewerChrome.tsx`) shows the sounding bar and how far the movement is, and opens to go to a bar or a rehearsal mark; while annotating it holds the layer, undo/redo, Save and Done. A rail on the left (`ViewerRail`; a tab bar along the bottom on phones) opens one panel at a time beside the page: Layers and View (`ScorePdfLayersPanel.tsx`), Photos, Bars; Compare opens under it. Panels are bottom sheets on phones. Annotating swaps the rail for the tool palette (`ScorePdfToolbar.tsx`). Related tools share a button (`TOOL_GROUPS`: pen and highlighter; eraser, cover print and clean-up; gestures and sweep) that shows the one used last; a long press, right-click or second click opens the rest. Everything a tool can be told is in one **Tool settings** menu behind the colour dot in the palette (a sliders icon when the tool writes no colour, no button when there is nothing to set): colour, pen and highlighter width (`STROKE_WIDTHS`, kept per browser), strings or piano, what a sweep does, snap, sign colours and font. The bar at the foot of the page is only for acting on selected marks. Shared controls live in `ScoreViewerUi.tsx`; the rule is parchment for where you are or what is chosen, gold for the tool in hand, the playing bar and the main action. Escape steps back one level at a time. Pages don't turn by themselves while annotating or checking a photo. Notices are toasts at the top of the page. Before a PDF is open, `ScoreOpening.tsx` shows an empty page of music whose staff lines behave like strings (`src/lib/staff-strings.ts`); while one opens, `OpeningStage` plays the file falling in, the strings ringing, the real first page coming in behind a gold line as fast as it loads, and the page growing into place, then the marks write themselves in (`writeMarksIn`). It is shorter when no empty page was showing, skipped by any click or key and with reduced motion. While open, the site dock becomes a hairline timeline with details on hover (`dockCompact`) and the YouTube frame moves into `ScoreViewerVideoTile.tsx` (`viewerVideoSlot`), a small 16:9 tile that stays in the corner it is dragged to and steps aside for open menus. Full screen uses the browser Fullscreen API, falling back to filling the window. Clicking a bar with nothing playing starts the recording with the most bar timings at that bar (`launchRecording`, registered by `WorkListeningPanel.tsx`). Features: gesture bowings/fingerings/slurs/stamps, strict edition-matched layers, Auto-Turn rehearsal follower, Rehearsal Stamp tool, admin-only Beta OMR toggle, and **Bars** (`ScorePdfBarMap.tsx` + `src/lib/score-bar-map.ts`): per-edition bar map built from detected barlines + a MusicXML measure list with repeats, endings and holds (`score_file_bar_maps`); bar timings per recording keyed by bar and pass, with skipped repeats in `settings` (`recording_bar_syncs`); performed-order playhead in five reader-chosen styles, click-a-bar seeking and page turns. Admins sync in a dock under the page: a large tap pad (start from any bar, pause key and hold-to-pause, 0.25× on YouTube, snippet scrubbing) and a timeline of bars whose downbeats can be dragged; an optional local audio file of the recording (`src/lib/local-audio.ts`, never uploaded) adds a waveform, note-attack snapping and playback down to 0.1×. Editing happens on the page: clicking a bar opens a floating toolbar (pin the printed number, bars in a multi-bar rest, split, add, delete, repeat signs, endings, pause), and a dock under the page holds Find bars, the bar list (MusicXML) and Save. Without a MusicXML file the bars are counted on the page: pinning the first bar as 1 numbers every box after it (`open` draft, saved with `OPEN_COUNT_SOURCE`), and **Last bar** on the movement's final bar closes the list (`COUNTED_SOURCE`). Find bars also counts multi-bar rests (`src/lib/score-rests.ts`: the rest blocks between the staff lines, or the thick bar with its printed number) and cuts each into its bars; a number it can't read leaves the rest as one bar and is named in the message. **Count long rests** does only that on an existing map and keeps hand-made corrections. An open list is never copied to another part. Boxes are fixed with edge handles and keys, and a false bar is folded into the bar before or after. **Clean up** (`ScorePdfCleanup.tsx` + `src/lib/pdf-printed-marks.ts`, runs only on request, in the browser) finds slurs, fingerings, bowings and string numbers printed in the PDF and covers them with `whiteout` marks that carry an ink outline (`mask`) and the staff-line pieces to redraw (`lines`); ties and bar counts are found but kept by default. Two modes: **Auto** starts from what was found; **By hand** starts empty and takes one clicked sign at a time. Barlines, stems and noteheads are never part of a mark. **Add pencil from a photo** (`ScorePdfPencil.tsx`, `src/lib/pencil-photo.ts`, run in `pencil-photo.worker.ts`) takes one or more photos of a marked paper part, finds which page of the open PDF each one shows, flattens it onto that page, subtracts the print and keeps what was written by hand as `pencil` marks (outline in `mask`, photo date in `takenOn`). Down-bows, up-bows and slurs are recognised (`src/lib/pencil-signs.ts`) and can be changed to printed signs all at once; each keeps its handwriting in `written`, so it can be shown or brought back. The same **Pencil / Printed signs** switch (`SignSwitch`, state from `signsIn`) stays with the saved layer under Photos and Layers, and a selected pencil mark can be named while annotating (`asSign`), on the page or in Compare. A later photo of a page is compared with the saved one (`src/lib/pencil-history.ts`): new marks get their own `takenOn`, rubbed-out ones stay in the layer with `erasedOn`, and the layer card lists every photo date with what was added (green) and erased (red outlines). Use `isCurrent` whenever marks are counted, edited or exported. One colour per layer is stored in `score_layers.color` (`ScorePdfLayerTools.tsx`). The photo never leaves the browser and is not kept. Its marks save themselves to a private `freehand` layer as soon as it is read and the reader's layers are loaded (so a second photo of a part continues its layer), and again after each correction (`savePencil`); Undo puts the layer back as it was, and leaving with unsaved photo marks asks first (`leave`). An IMSLP part the archive does not list yet is registered on that first save (`registerOpenPdf`). **Photos** in the rail (`ScorePdfPhotos.tsx`) lists every dated version of the open part and the other photographed parts of the work. **Compare** (`ScorePdfCompare.tsx`) stacks the same bars of every part, cut out of the PDFs kept in this browser (`src/lib/pdf-fit.ts` remembers how each lines up), with the current marks on them; each row is as tall as its fullest bar needs, a mark between two lines of music goes to the staff it belongs to, and the neighbouring line's print is faded; bars are matched by number, so each part needs a bar map. While annotating, every row takes the same tools as the page (`CompareDesk`: where on which page of which part the pen is; the viewer keeps one writing surface, `here()`, for both), and a mark on the open part shows in both places as it is drawn. Each part is written on its own layer: one of the reader's, or a blank one (negative id, `blankLayer`) that is created with its first Save. Save stores every unsaved page of every part. A new map starts from the bar list of another part of the work. **Export PDF with layers** (⋯ menu, `pdf-lib`) lays the visible layers, clean-up included, over the original pages. |
| `src/components/studio/MusicianStudio.tsx` | Personal Cabinet 2.0: Profile & `MusicianOnboardingModal.tsx`, Repertoire & Likes, Practice Timer & Stats, Recital Program Builder (`ProgramCoPilotPanel.tsx`), Score Layers, and My Reflections. |
| `src/components/admin/AdminPanel.tsx` | Admin dashboard: Overview, `AdminWorldStageTab`, `AdminReflectionsPanel`, Orchestras/Soloists/Venues directories, Composers/Works CRUD, `AdminDedupTab`, Connections, Settings. |

---

## 3. API Surface Overview

### Public & Authenticated (`/api/v1/*`)
- **Catalog & Search:** `/api/v1/search`, `/api/v1/composers`, `/api/v1/composers/[slug]`, `/api/v1/works`, `/api/v1/works/[slug]`, `/api/v1/works/arrangements`, `/api/v1/repertoire/search`, `/api/v1/movements`, `/api/v1/graph`, `/api/v1/stage`
- **Living Concert Hall:** `/api/v1/works/[slug]/landmarks`, `/api/v1/recordings/chapters`, `/api/v1/recordings/inspect-youtube`, `/api/v1/reflections`, `/api/v1/reflections/[id]/like`
- **Score Overlay Backbone:** `/api/v1/imslp/editions`, `/api/v1/scores/files`, `/api/v1/scores/match`, `/api/v1/scores/layers`, `/api/v1/scores/layers/[id]`, `/api/v1/scores/layers/[id]/pages`, `/api/v1/scores/editions`, `/api/v1/scores/ensembles`, `/api/v1/scores/share/[code]`, `/api/v1/scores/read-passage`
- **Musician Personal API (Bearer JWT):** `/api/v1/me/profile`, `/api/v1/me/repertoire`, `/api/v1/me/programs`, `/api/v1/programs/suggest`, `/api/v1/suggest/lookup`, `/api/v1/suggest/submit`

### Admin (`/api/admin/*`)
- `/api/admin/enrich-work`, `/api/admin/enrich-movement`, `/api/admin/enrich-composer`, `/api/admin/import-composer-works`, `/api/admin/dedup-works`, `/api/admin/audit-notes`, `/api/admin/create-performer-from-recording`, `/api/admin/import-season`, `/api/admin/stage-approve`

---

## 4. Supabase Schema Map (`iyfzoobqtegrrvexcqkk`)

- **Core Catalog:** `composers`, `works`, `work_movements`, `composer_relations`, `opera_details`, `opera_roles`, `opera_numbers`, `music_terms`, `orchestral_excerpts`, `site_settings`
- **Living Concert Hall & Reflections:** `work_recordings`, `work_recording_performers`, `work_landmarks`, `recording_landmark_times`, `score_file_landmarks`, `recording_reflections`, `reflection_likes`, `movement_edit_suggestions`, `work_edition_votes`
- **Score Overlay Backbone:** `score_files`, `score_layers`, `score_layer_pages`, `score_editions`, `score_edition_layers`, `score_ensembles`, `score_ensemble_members`
- **Musician Studio:** `user_profiles`, `user_repertoire`, `practice_sessions`, `recital_programs`, `recital_program_items`
- **World Stage:** `venues`, `performers`, `concert_events`, `concert_event_performers`, `concert_event_works`, `catalog_suggestions`, `stage_entity_proposals`, `concert_event_proposals`
