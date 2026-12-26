// src/lib/cardNav.ts
// Makes a whole job card clickable (→ job page) WITHOUT breaking buttons/links/inputs inside it.
import type { MouseEvent } from "react";

const INTERACTIVE = "a, button, input, select, textarea, label, summary, [role='dialog'], [role='button'], [data-no-card-nav]";

/** Opens the job page in a NEW TAB when the card (outside its buttons/links) is clicked. */
export function cardNavProps(href: string) {
  return {
    onClick: (e: MouseEvent<HTMLElement>) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // Ignore clicks that started on (or inside) any interactive element within the card
      let el = e.target as HTMLElement | null;
      while (el && el !== e.currentTarget) {
        if (el.matches?.(INTERACTIVE)) return;
        el = el.parentElement;
      }
      // Don't navigate if the user is selecting text
      if (typeof window !== "undefined" && window.getSelection()?.toString()) return;
      window.open(href, "_blank", "noopener,noreferrer");
    },
    style: { cursor: "pointer" } as const,
  };
}
