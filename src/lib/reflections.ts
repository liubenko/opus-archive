import type { ReflectionCategory } from "@/types/database";

export const REFLECTION_CATEGORIES: Array<{
  id: ReflectionCategory;
  label: string;
  shortLabel: string;
  dotColor: string;
  badgeClass: string;
}> = [
  {
    id: "listening",
    label: "Listening Note",
    shortLabel: "Listening",
    dotColor: "#d4af6a",
    badgeClass:
      "bg-amber-500/15 text-amber-300 border-amber-500/35",
  },
  {
    id: "performance",
    label: "Performance Tip",
    shortLabel: "Performance",
    dotColor: "#34d399",
    badgeClass:
      "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  },
  {
    id: "musicology",
    label: "Musicology",
    shortLabel: "Musicology",
    dotColor: "#a78bfa",
    badgeClass:
      "bg-violet-500/15 text-violet-300 border-violet-500/35",
  },
  {
    id: "question",
    label: "Question",
    shortLabel: "Question",
    dotColor: "#38bdf8",
    badgeClass:
      "bg-sky-500/15 text-sky-300 border-sky-500/35",
  },
];

export function getReflectionCategoryMeta(cat: string) {
  return (
    REFLECTION_CATEGORIES.find((c) => c.id === cat) ?? REFLECTION_CATEGORIES[0]
  );
}

export function formatReflectionTimestamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function dispatchReflectionsChanged(workId: number) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("opus:reflections-changed", { detail: { workId } })
    );
  }
}
