import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, type LayoutMode, type View } from "../store";
import { cx, Kbd } from "./ui";
import { viewLabel } from "../lib/viewLabels";
import { api, type Pin, type SearchHit, type Template } from "../lib/api";
import { openHistorySearch } from "../views/HistoryView";
import { useT } from "../lib/lang";

interface Item {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen);
  const setOpen = useApp((s) => s.setPalette);
  const projects = useApp((s) => s.projects);
  const sessions = useApp((s) => s.sessions);
  const order = useApp((s) => s.order);
  const accounts = useApp((s) => s.accounts);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [pins, setPins] = useState<Pin[]>([]);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const tasks = useApp((s) => s.tasks);
  const input = useRef<HTMLInputElement>(null);
  const { en, t: L } = useT();

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
      api.templatesList().then(setTemplates).catch(() => {});
      api.pinsList().then(setPins).catch(() => {});
      setHits([]);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  // AL.10: past conversations too – searched as you type (from 3 letters, a moment after the last key)
  useEffect(() => {
    const t = q.trim();
    if (!open || t.length < 3) { setHits([]); return; }
    let live = true;
    const timer = window.setTimeout(() => void api.transcriptSearch(t, 8).then((h) => live && setHits(h)).catch(() => {}), 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [q, open]);

  const items = useMemo<Item[]>(() => {
    const st = useApp.getState();
    const list: Item[] = [];
    for (const id of order) {
      const s = sessions[id];
      if (!s) continue;
      const acc = accounts.find((a) => a.id === s.accountId);
      list.push({ id: `s-${id}`, group: L("Sitzungen", "Sessions"), label: s.name, hint: `${acc?.name ?? s.kind} · ${s.runtime?.status ?? s.status}`, run: () => st.showSession(id) });
    }
    for (const p of projects) {
      list.push({ id: `p-${p.id}`, group: L("Projekte", "Projects"), label: p.name, hint: p.path, run: () => { st.selectProject(p.id); st.setView("workspace"); } });
    }
    for (const a of accounts) {
      list.push({
        id: `n-${a.id}`,
        group: L("Neue Sitzung", "New session"),
        label: `${L("Neue Sitzung", "New session")} · ${a.name}`,
        hint: st.activeProjectId ? projects.find((p) => p.id === st.activeProjectId)?.name : L("Benutzerordner", "home directory"),
        run: () => void st.createSession({ accountId: a.id, projectId: st.activeProjectId }),
      });
    }
    list.push({ id: "a-team", group: L("Aktionen", "Actions"), label: L("Agenten-Team starten …", "Start agent team…"), hint: L("mehrere Konten parallel", "several accounts in parallel"), run: () => st.setTeamOpen(true) });
    list.push({ id: "a-broadcast", group: L("Aktionen", "Actions"), label: L("An mehrere Agenten senden …", "Send to several agents…"), run: () => st.setBroadcastOpen(true) });
    list.push({ id: "a-new", group: L("Aktionen", "Actions"), label: L("Neue Sitzung …", "New session…"), hint: "Ctrl N", run: () => st.openNewSession(null) });
    list.push({ id: "a-keys", group: L("Aktionen", "Actions"), label: L("Tasten- & Sprachkürzel", "Keyboard & voice shortcuts"), hint: "F1", run: () => st.setCheatsheet(true) });
    list.push({ id: "a-tour", group: L("Aktionen", "Actions"), label: L("Tour: was ist wo", "Tour: what is where"), run: () => st.setTourOpen(true) });
    list.push({ id: "a-zoom", group: L("Aktionen", "Actions"), label: st.zoomed == null ? L("Fokus: nur das aktive Fenster", "Focus mode: only the focused pane") : L("Alle Fenster zeigen", "Show all panes"), hint: "Ctrl Shift F", run: () => st.setZoom(st.zoomed == null ? st.focused : null) });
    list.push({ id: "a-task", group: L("Aktionen", "Actions"), label: L("Neue Aufgabe …", "New task…"), run: () => st.setView("tasks") });
    const focusedId = st.panes[st.focused];
    for (const t of templates) {
      list.push({
        id: `t-${t.id}`,
        group: L("Vorlage", "Template"),
        label: t.name,
        hint: focusedId ? `→ ${sessions[focusedId]?.name ?? L("aktives Fenster", "focused pane")}` : L("erst ein Fenster wählen", "focus a pane first"),
        run: () => {
          const id = useApp.getState().panes[useApp.getState().focused];
          if (!id) return useApp.getState().toast(L("Wähl zuerst ein Fenster mit einer laufenden Sitzung", "Focus a pane with a running session first"), "warn");
          void useApp.getState().queueInput(id, t.text).then((ok) => ok && useApp.getState().toast(L(`„${t.name}“ eingereiht`, `"${t.name}" queued`), "ok"));
        },
      });
    }
    const statusName: Record<string, [string, string]> = { open: ["offen", "to do"], running: ["läuft", "running"], review: ["zum Prüfen", "to review"], done: ["erledigt", "done"] };
    for (const k of tasks) {
      const s = statusName[k.status];
      list.push({ id: `k-${k.id}`, group: L("Aufgaben", "Tasks"), label: k.title, hint: s ? L(s[0], s[1]) : k.status, run: () => st.setView("tasks") });
    }
    for (const p of pins) {
      list.push({ id: `pin-${p.id}`, group: L("Angeheftet", "Pins"), label: (p.note || p.text).replace(/\s+/g, " ").slice(0, 90), hint: p.sessionName ?? undefined, run: () => st.setView("pins") });
    }
    const views: View[] = ["chat", "overview", "workspace", "assistants", "tasks", "loops", "review", "history", "pins", "voice", "accounts", "usage", "settings", "security"];
    for (const v of views) list.push({ id: `v-${v}`, group: en ? "Go to" : "Gehe zu", label: viewLabel(v, en), run: () => st.setView(v) });
    const layouts: [LayoutMode, string][] = [["1", L("Ein Fenster", "Single pane")], ...(["2", "3", "4", "5", "6", "7", "8"] as const).map((n): [LayoutMode, string] => [n, L(`${n} Fenster`, `${n} panes`)]), ["tabs", L("Reiter", "Tabs")]];
    for (const [m, label] of layouts) list.push({ id: `l-${m}`, group: L("Anordnung", "Layout"), label: `${L("Anordnung", "Layout")}: ${label}`, run: () => st.setMode(m) });
    return list;
  }, [order, sessions, projects, accounts, templates, en, tasks, pins]);

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    // without a search: no tasks, pins (they would bury the actions)
    if (!t) return items.filter((i) => !i.id.startsWith("k-") && !i.id.startsWith("pin-"));
    const found = items
      .map((i) => ({ i, score: score(`${i.label} ${i.hint ?? ""} ${i.group}`.toLowerCase(), t) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.i);
    // the conversations the search found, after what matched by name
    const past: Item[] = hits.map((h, n) => ({ id: `h-${h.sessionId}-${n}`, group: L("Verlauf", "History"), label: h.sessionName, hint: h.snippet.replace(/\s+/g, " ").slice(0, 80), run: () => openHistorySearch(q.trim()) }));
    return [...found, ...past];
  }, [items, q, hits]);

  if (!open) return null;
  const run = (i: Item | undefined) => {
    if (!i) return;
    setOpen(false);
    i.run();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[14vh]" onMouseDown={() => setOpen(false)}>
      <div className="w-[560px] overflow-hidden rounded-md border border-line-strong bg-panel shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, filtered.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            else if (e.key === "Enter") run(filtered[sel]);
          }}
          placeholder={L("Zu Sitzung, Projekt, Aktion springen …", "Jump to session, project, action…")}
          className="h-10 w-full border-b border-line bg-transparent px-3 text-[13.5px] outline-none placeholder:text-faint"
        />
        <div className="max-h-[52vh] overflow-auto py-1">
          {filtered.length === 0 && <div className="px-3 py-3 text-[12px] text-faint">{L("Keine Treffer", "No matches")}</div>}
          {filtered.slice(0, 60).map((i, idx) => (
            <div
              key={i.id}
              onMouseEnter={() => setSel(idx)}
              onClick={() => run(i)}
              className={cx("flex h-8 items-center gap-2 px-3 text-[12.5px]", idx === sel ? "bg-accent/12 text-fg" : "text-muted")}
            >
              <span className="w-24 shrink-0 text-[10.5px] tracking-wide text-faint uppercase">{i.group}</span>
              <span className="truncate text-fg">{i.label}</span>
              {i.hint && <span className="ml-auto truncate pl-3 text-[11px] text-faint">{i.hint}</span>}
            </div>
          ))}
        </div>
        <div className="flex gap-3 border-t border-line px-3 py-1.5 text-[11px] text-faint">
          <span><Kbd>↑↓</Kbd> {L("wählen", "navigate")}</span><span><Kbd>Enter</Kbd> {L("öffnen", "open")}</span><span><Kbd>Esc</Kbd> {L("schließen", "close")}</span>
        </div>
      </div>
    </div>
  );
}

/** Subsequence match; contiguous and early matches score higher. */
export function score(text: string, q: string): number {
  let ti = 0;
  let s = 0;
  let streak = 0;
  for (const ch of q) {
    const found = text.indexOf(ch, ti);
    if (found < 0) return 0;
    streak = found === ti ? streak + 1 : 0;
    s += 1 + streak * 2 + (found < 10 ? 1 : 0);
    ti = found + 1;
  }
  return s;
}
