import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";

/**
 * Interaction guards for read-only surfaces. While the user is on Preview
 * the sidebar and the question bank are inert: every pointer / keyboard
 * interaction is swallowed before it can reach a control, while scrolling
 * and Tab navigation stay available so the locked panels can still be read.
 */
export function lockGuards() {
  return {
    onClickCapture: (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
    },
    onPointerDownCapture: (e: PointerEvent) => {
      // blocks focus, text selection and drag starts (sliders, selects)
      e.preventDefault();
    },
    onKeyDownCapture: (e: KeyboardEvent) => {
      // keep Tab (a11y) and Escape working; swallow Enter/Space/arrows/typing
      if (e.key !== "Escape" && e.key !== "Tab") e.preventDefault();
    },
  };
}
