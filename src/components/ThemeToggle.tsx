"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export function ThemeToggle({ variant = "icon" }: { variant?: "icon" | "segmented" } = {}) {
  const [isDark, setIsDark] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const root = document.documentElement;
    setIsDark(root.classList.contains("dark"));
    // keep every toggle instance (header + mobile menu) in sync
    const mo = new MutationObserver(() => setIsDark(root.classList.contains("dark")));
    mo.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  function setTheme(nextDark: boolean) {
    setIsDark(nextDark);
    document.documentElement.classList.toggle("dark", nextDark);
    try {
      localStorage.setItem("opus-theme", nextDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }
  const toggleTheme = () => setTheme(!isDark);

  if (variant === "segmented") {
    // Labelled Light / Dark switch for the mobile menu
    const opt = (dark: boolean, label: string, Icon: typeof Sun) => {
      const active = mounted && isDark === dark;
      return (
        <button
          type="button"
          onClick={() => setTheme(dark)}
          aria-pressed={active}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-medium transition-colors cursor-pointer ${
            active
              ? "bg-white dark:bg-[#24201a] text-stone-900 dark:text-[#f3efe6] shadow-xs"
              : "text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200"
          }`}
        >
          <Icon className={`w-3.5 h-3.5 ${active ? "text-[#9a7432] dark:text-[#d4af6a]" : ""}`} />
          {label}
        </button>
      );
    };
    return (
      <div className="flex items-center gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
          Appearance
        </span>
        <div
          role="group"
          aria-label="Theme"
          className="flex flex-1 items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-100/70 dark:bg-[#141210] p-1"
        >
          {opt(false, "Light", Sun)}
          {opt(true, "Dark", Moon)}
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#191714] text-stone-700 dark:text-[#d4af6a] hover:bg-stone-100 dark:hover:bg-[#24201b] transition-colors cursor-pointer"
    >
      {mounted ? (
        isDark ? (
          <Sun className="w-4 h-4" />
        ) : (
          <Moon className="w-4 h-4" />
        )
      ) : (
        <Sun className="w-4 h-4 opacity-70" />
      )}
    </button>
  );
}
