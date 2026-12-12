"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUp } from "lucide-react";

export type WorkSectionLink = {
  id: string;
  label: string;
  count?: number | null;
};

type Props = {
  sections: WorkSectionLink[];
  title: string;
  subtitle?: string | null;
  /** id of the hero element; the bar slides in once it has scrolled away */
  heroId: string;
};

/** Height of the site Navbar (h-16) plus this bar, used for scroll offsets. */
const ACTIVATION_OFFSET = 150;

/**
 * Sticky in-page navigator for the work detail page: slides in under the site
 * navbar once the hero leaves the viewport, highlights the section in view with
 * a sliding pill, and shows reading progress along its bottom edge.
 */
export function WorkSectionNav({ sections, title, subtitle, heroId }: Props) {
  const [visible, setVisible] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef(new Map<string, HTMLButtonElement>());

  // Show the bar once the hero has scrolled under the site navbar.
  useEffect(() => {
    const hero = document.getElementById(heroId);
    if (!hero) return;
    const io = new IntersectionObserver(
      ([entry]) => setVisible(!entry.isIntersecting),
      { rootMargin: "-64px 0px 0px 0px", threshold: 0 }
    );
    io.observe(hero);
    return () => io.disconnect();
  }, [heroId]);

  // Scrollspy + progress, batched to one rAF per scroll burst.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      for (const s of sections) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= ACTIVATION_OFFSET) current = s.id;
      }
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom && sections.length) current = sections[sections.length - 1].id;
      setActiveId(current);

      const max = document.documentElement.scrollHeight - window.innerHeight;
      const ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${ratio})`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sections]);

  // Move the sliding pill under the active tab and keep it in view on mobile.
  useLayoutEffect(() => {
    const btn = activeId ? buttonRefs.current.get(activeId) : null;
    if (!btn) {
      setPill(null);
      return;
    }
    const track = trackRef.current;
    const inner = btn.parentElement;
    if (!track || !inner) return;
    // Measure against the inner row so scrolling/justification can't skew it.
    const innerBox = inner.getBoundingClientRect();
    const box = btn.getBoundingClientRect();
    setPill({ left: box.left - innerBox.left, width: box.width });
    if (track.scrollWidth > track.clientWidth + 1) {
      const target = btn.offsetLeft - track.clientWidth / 2 + btn.offsetWidth / 2;
      track.scrollTo({ left: target, behavior: "smooth" });
    }
  }, [activeId, visible]);

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
    el.classList.remove("opus-section-flash");
    // restart the flash animation
    void el.offsetWidth;
    el.classList.add("opus-section-flash");
    window.setTimeout(() => el.classList.remove("opus-section-flash"), 1500);
  }, []);

  if (sections.length < 2) return null;

  return (
    <div
      aria-hidden={!visible}
      className={`fixed inset-x-0 top-16 z-30 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
        visible ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0 pointer-events-none"
      }`}
    >
      <div className="border-b border-stone-200/80 dark:border-stone-800/80 bg-[#faf8f4]/90 dark:bg-[#11100e]/85 backdrop-blur-md">
        <nav
          aria-label="Sections of this work"
          className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-12 flex items-center gap-4"
        >
          <button
            type="button"
            tabIndex={visible ? 0 : -1}
            onClick={() => window.scrollTo({ top: 0 })}
            className="group hidden md:flex items-center gap-2 min-w-0 max-w-[16rem] shrink-0 text-left cursor-pointer"
            title="Back to top"
          >
            <ArrowUp className="w-3.5 h-3.5 shrink-0 text-stone-400 group-hover:text-[#9a7432] dark:group-hover:text-[#d4af6a] transition-colors" />
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-serif text-sm font-semibold text-stone-900 dark:text-[#f3efe6]">
                {title}
              </span>
              {subtitle && (
                <span className="block truncate text-[11px] text-stone-500 dark:text-stone-400">
                  {subtitle}
                </span>
              )}
            </span>
          </button>

          <div
            ref={trackRef}
            className="flex-1 min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div className="relative flex w-max items-center gap-0.5 px-1 py-1 md:ml-auto">
            {pill && (
              <span
                aria-hidden
                className="absolute top-1/2 -translate-y-1/2 h-8 rounded-full bg-stone-900/[0.06] dark:bg-[#d4af6a]/[0.12] ring-1 ring-stone-900/10 dark:ring-[#d4af6a]/30 transition-[left,width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ left: pill.left, width: pill.width }}
              />
            )}
            {sections.map((s) => {
              const active = s.id === activeId;
              return (
                <button
                  key={s.id}
                  type="button"
                  tabIndex={visible ? 0 : -1}
                  ref={(el) => {
                    if (el) buttonRefs.current.set(s.id, el);
                    else buttonRefs.current.delete(s.id);
                  }}
                  onClick={() => jumpTo(s.id)}
                  aria-current={active ? "location" : undefined}
                  className={`relative z-10 shrink-0 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "text-stone-900 dark:text-[#f3efe6]"
                      : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
                  }`}
                >
                  {s.label}
                  {s.count ? (
                    <span
                      className={`font-mono text-[10px] transition-colors ${
                        active ? "text-[#9a7432] dark:text-[#d4af6a]" : "text-stone-400 dark:text-stone-500"
                      }`}
                    >
                      {s.count}
                    </span>
                  ) : null}
                </button>
              );
            })}
            </div>
          </div>
        </nav>
        {/* reading progress */}
        <div className="h-px bg-transparent">
          <div
            ref={progressRef}
            className="h-px origin-left bg-gradient-to-r from-[#9a7432] to-[#d4af6a] dark:from-[#d4af6a]/60 dark:to-[#d4af6a]"
            style={{ transform: "scaleX(0)" }}
          />
        </div>
      </div>
    </div>
  );
}
