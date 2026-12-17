// Drop files or screenshots from Explorer onto a pane: their paths are typed into that
// session (Claude Code and Codex pick up images and files from pasted paths).
import { api, errMsg } from "./api";
import { useApp } from "../store";
import { voiceHooks } from "./hooks";

/** Paths as the CLIs expect them: quoted when they contain spaces. */
export function pathsForTerminal(paths: string[]): string {
  return paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(" ");
}

function paneAt(x: number, y: number): number | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const t = (el as HTMLElement).closest?.("[data-drop]") as HTMLElement | null;
    const n = t ? Number(t.dataset.drop) : NaN;
    if (Number.isInteger(n)) return n;
  }
  return null;
}

/** A view that takes dropped files itself (the chat): `el` is its area, `onHover` tells whether files are over it. */
export interface DropTarget {
  el: () => HTMLElement | null;
  onDrop: (paths: string[]) => void;
  onHover?: (over: boolean) => void;
}
const targets = new Set<DropTarget>();

/** True when (x, y) lies inside the element's box. */
export function insideRect(r: { left: number; top: number; right: number; bottom: number }, x: number, y: number): boolean {
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

function targetAt(x: number, y: number): DropTarget | null {
  for (const t of targets) {
    const el = t.el();
    if (el && insideRect(el.getBoundingClientRect(), x, y)) return t;
  }
  return null;
}

/** Register a drop target; returns the function that removes it. Only mounted (= visible) views register. */
export function addDropTarget(t: DropTarget): () => void {
  targets.add(t);
  void initFileDrop().catch(() => {});
  return () => {
    targets.delete(t);
    t.onHover?.(false);
  };
}

let started = false;
export async function initFileDrop() {
  if (started) return;
  started = true;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().onDragDropEvent((ev) => {
    const st = useApp.getState();
    const p = ev.payload;
    if (p.type === "leave") {
      st.setDrag(null);
      for (const t of targets) t.onHover?.(false);
      return;
    }
    const pos = "position" in p ? p.position : null;
    if (!pos) return;
    const x = pos.x / window.devicePixelRatio;
    const y = pos.y / window.devicePixelRatio;
    if (targets.size) {
      const hit = targetAt(x, y);
      for (const t of targets) t.onHover?.(t === hit && p.type !== "drop");
      if (hit) {
        st.setDrag(null);
        if (p.type === "drop") hit.onDrop(p.paths);
        return;
      }
    }
    const pane = st.view === "workspace" ? paneAt(x, y) : null;
    if (p.type === "over" || p.type === "enter") {
      // Reuse the pane highlight of session drags.
      st.setDrag(pane != null ? { id: "__files__", x, y, over: pane } : null);
      return;
    }
    if (p.type !== "drop") return;
    st.setDrag(null);
    // something else wants them (files dropped on the board become cards)
    if (voiceHooks.fileDrop?.(p.paths, x, y)) return;
    const id = pane != null ? st.panes[pane] : st.panes[st.focused];
    const s = id ? st.sessions[id] : undefined;
    if (!s?.runtime?.running) {
      st.toast("Drop files onto a pane with a running session", "warn");
      return;
    }
    const text = pathsForTerminal(p.paths);
    api
      .ptyWrite(s.id, `${text} `)
      .then(() => {
        st.toast(`${p.paths.length} file${p.paths.length === 1 ? "" : "s"} → ${s.name} (typed, not sent)`, "ok");
        st.focusPane(pane ?? st.focused);
      })
      .catch((e) => st.toast(errMsg(e), "error"));
  });
}
