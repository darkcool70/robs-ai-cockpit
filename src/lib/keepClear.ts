import { useEffect, useState } from "react";

/** How far up something in the bottom right corner has to sit so that it covers no input field and no question
 *  above one (`data-keep-clear`). `boxes`: where these are; `left`: where the thing in the corner begins. */
export function clearBottom(boxes: { top: number; right: number; width: number; height: number }[], left: number, height: number, rest: number): number {
  const tops = boxes.filter((b) => b.width > 0 && b.height > 0 && b.right > left && b.top > height * 0.35 && b.top < height).map((b) => b.top);
  return tops.length ? Math.max(rest, height - Math.min(...tops) + 8) : rest;
}

/** The same, kept up to date while `on`. */
export function useClearBottom(on: boolean, width: number, rest: number): number {
  const [bottom, setBottom] = useState(rest);
  useEffect(() => {
    if (!on) return;
    const look = () => setBottom(clearBottom([...document.querySelectorAll("[data-keep-clear]")].map((e) => e.getBoundingClientRect()), window.innerWidth - width, window.innerHeight, rest));
    look();
    const i = window.setInterval(look, 300);
    return () => window.clearInterval(i);
  }, [on, width, rest]);
  return bottom;
}
