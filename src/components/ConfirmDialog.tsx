import { useEffect, useRef } from "react";
import { useConfirm } from "../lib/confirm";
import { tr } from "../lib/lang";
import { Button } from "./ui";

/** Global confirm dialog (replaces window.confirm); shows the first pending request of the queue. */
export function ConfirmDialog() {
  const cur = useConfirm((s) => s.queue[0]);
  const answer = useConfirm((s) => s.answer);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cur) return;
    box.current?.querySelector<HTMLButtonElement>(cur.opts.danger ? "[data-cancel]" : "[data-ok]")?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        answer(false);
      } else if (e.key === "Enter") {
        // Enter on the focused button presses that button; otherwise it means OK.
        if (document.activeElement instanceof HTMLButtonElement && document.activeElement.closest("[data-confirm]")) return;
        e.preventDefault();
        answer(true);
      }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [cur, answer]);

  if (!cur) return null;
  const { title, text, ok, cancel, danger } = cur.opts;
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 pt-[12vh]" onMouseDown={() => answer(false)}>
      <div
        ref={box}
        data-confirm
        role="alertdialog"
        aria-modal="true"
        className="flex max-h-[76vh] w-[440px] max-w-[92vw] flex-col rounded-md border border-line-strong bg-panel shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="overflow-auto p-3">
          <div className="text-[13px] font-semibold">{title}</div>
          {text && <p className="mt-2 whitespace-pre-line text-[12.5px] text-muted">{text}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-3 py-2">
          <Button data-cancel onClick={() => answer(false)}>{cancel ?? tr("Abbrechen", "Cancel")}</Button>
          <Button data-ok variant={danger ? "danger" : "primary"} onClick={() => answer(true)}>{ok ?? tr("OK", "OK")}</Button>
        </div>
      </div>
    </div>
  );
}
