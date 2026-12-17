import type { ReactNode } from "react";
import { useApp, type View } from "../store";
import { tabsOf, viewLabel } from "../lib/viewLabels";
import { useT } from "../lib/lang";
import { cx } from "./ui";

/** A page of the sidebar that holds more than one view (AL.6): its tabs above, the view below.
 *  Without tabs the view is shown as it is. */
export function ViewTabs({ view, children }: { view: View; children: ReactNode }) {
  const setView = useApp((s) => s.setView);
  const { en } = useT();
  const tabs = tabsOf(view);
  if (!tabs) return <>{children}</>;
  return (
    <div className="flex h-full flex-col">
      <div role="tablist" className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-3">
        {tabs.map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={v === view}
            onClick={() => setView(v)}
            className={cx("rounded px-2.5 py-1 text-[12.5px]", v === view ? "bg-hover text-fg" : "text-muted hover:bg-hover/60 hover:text-fg")}
          >
            {viewLabel(v, en)}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}
