import type { OverlayMarkType } from "@/lib/score-backbone";

export type PdfGestureProfile = "strings" | "piano";

interface GestureResolution {
  active: boolean;
  direction: "idle" | "down" | "up" | "right" | "left";
  symbol: string;
  label: string;
  markType: OverlayMarkType;
  color: string;
  placement: "above_bow" | "above_finger" | "below_staff";
  fingerIndex?: number;
  maxFingers?: number;
}

/** Screen pixels, shared by the page and the practice staff in Tool settings. */
export function resolvePdfGesture(
  profile: PdfGestureProfile,
  dx: number,
  dy: number
): GestureResolution {
  const dist = Math.hypot(dx, dy);
  if (dist < 14) {
    return {
      active: false,
      direction: "idle",
      symbol: "",
      label:
        profile === "strings"
          ? "Drag ↓ ⊓  ↑ ∨  → 1–4  ← ϙ"
          : "Drag → 1–5 (RH)  ← 1–5 (LH)  ↓ Ped.  ↑ ✳",
      markType: "down_bow",
      color: "#d4af6a",
      placement: "above_bow",
    };
  }

  const horizontal = Math.abs(dx) > Math.abs(dy);

  if (profile === "strings") {
    if (!horizontal && dy > 0) {
      return {
        active: true,
        direction: "down",
        symbol: "⊓",
        label: "Down-bow",
        markType: "down_bow",
        color: "#b91c1c",
        placement: "above_bow",
      };
    }
    if (!horizontal && dy < 0) {
      return {
        active: true,
        direction: "up",
        symbol: "∨",
        label: "Up-bow",
        markType: "up_bow",
        color: "#1d4ed8",
        placement: "above_bow",
      };
    }
    if (horizontal && dx > 0) {
      const finger = Math.min(4, Math.max(1, Math.floor((dx - 14) / 22) + 1));
      return {
        active: true,
        direction: "right",
        symbol: String(finger),
        label: `Finger ${finger}`,
        markType: "fingering",
        color: "#1d4ed8",
        placement: "above_finger",
        fingerIndex: finger,
        maxFingers: 4,
      };
    }
    return {
      active: true,
      direction: "left",
      symbol: "ϙ",
      label: "Thumb Position",
      markType: "thumb",
      color: "#1d4ed8",
      placement: "above_finger",
    };
  }

  // Piano profile
  if (horizontal && dx > 0) {
    const finger = Math.min(5, Math.max(1, Math.floor((dx - 14) / 20) + 1));
    return {
      active: true,
      direction: "right",
      symbol: String(finger),
      label: `R.H. Finger ${finger}`,
      markType: "fingering",
      color: "#1d4ed8",
      placement: "above_finger",
      fingerIndex: finger,
      maxFingers: 5,
    };
  }
  if (horizontal && dx < 0) {
    const finger = Math.min(5, Math.max(1, Math.floor((Math.abs(dx) - 14) / 20) + 1));
    return {
      active: true,
      direction: "left",
      symbol: String(finger),
      label: `L.H. Finger ${finger}`,
      markType: "fingering",
      color: "#7e22ce",
      placement: "below_staff",
      fingerIndex: finger,
      maxFingers: 5,
    };
  }
  if (dy > 0) {
    return {
      active: true,
      direction: "down",
      symbol: "Ped.",
      label: "Sustain Pedal",
      markType: "text",
      color: "#1c1917",
      placement: "below_staff",
    };
  }
  return {
    active: true,
    direction: "up",
    symbol: "✳",
    label: "Pedal Release",
    markType: "text",
    color: "#1c1917",
    placement: "below_staff",
  };
}
