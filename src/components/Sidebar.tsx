import { FolderPlus, History, LayoutGrid, Settings, Users, FolderOpen, Trash2, Gauge, KanbanSquare, GitPullRequestDraft, Building2, AudioLines, MessageCircle, ChevronDown, ChevronRight } from "lucide-react";
import { useApp, type View } from "../store";
import { api } from "../lib/api";
import { sessionDrag } from "../lib/drag";
import { cx, IconButton, ProviderMark, StatusDot } from "./ui";
import { AssistantAvatar } from "./Avatar";
import { assistantOf, moodOf } from "../lib/assistants";
import { NAV_GROUPS, navOf, viewLabel } from "../lib/viewLabels";
import logo from "../logo.png";
import { uiEn } from "../lib/uiLang";
import { useAddProject } from "../lib/addProject";
import { FirmList } from "@pro/FirmList";
import { useState } from "react";

const ICON: Partial<Record<View, typeof LayoutGrid>> = {
  chat: MessageCircle,
  overview: Gauge,
  workspace: LayoutGrid,
  assistants: Building2,
  voice: AudioLines,
  tasks: KanbanSquare,
  review: GitPullRequestDraft,
  accounts: Users,
  history: History,
  settings: Settings,
};

export function Sidebar() {
  const en = useApp((s) => uiEn(s.settings));
  const t = (de: string, english: string) => (en ? english : de);
  const view = useApp((s) => s.view);
  const lit = navOf(view);
  const setView = useApp((s) => s.setView);
  const order = useApp((s) => s.order);
  // Pro: firms replace the project and session lists (the sessions stay one fold away)
  // a hook is always called (rules of hooks), even where __PRO__ is a constant
  const licenceOk = useApp((s) => s.pro?.state !== "expired");
  const showFirms = __PRO__ && licenceOk;
  const [allOpen, setAllOpen] = useState(() => localStorage.getItem("sidebar.allSessions") === "1");
  const toggleAll = () => {
    localStorage.setItem("sidebar.allSessions", allOpen ? "0" : "1");
    setAllOpen(!allOpen);
  };
  const waiting = useApp((s) => Object.values(s.sessions).filter((x) => x.kind === "agent" && x.runtime?.running && x.runtime.status === "waiting-for-input").length);
  const loopsRunning = useApp((s) => Object.values(s.sessions).filter((x) => x.runtime?.automation?.state === "running").length);
  const toReview = useApp((s) => s.tasks.filter((t) => t.status === "review").length);
  const assistantsBusy = useApp((s) => s.assistants.filter((a) => a.sessionId && s.sessions[a.sessionId]?.runtime?.automation?.state === "running").length);
  const hqBadge = useApp((s) => s.hqBadge);
  const assistantsNeedYou = useApp((s) => s.assistants.filter((a) => a.sessionId && s.sessions[a.sessionId]?.runtime?.automation?.note?.startsWith("Needs you")).length);

  return (
    <aside className="flex h-full w-full flex-col border-r border-line bg-panel">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
        <img src={logo} alt="" className="h-7 w-7" draggable={false} />
        <span className="text-[13px] font-semibold tracking-tight">Robs AI Cockpit</span>
      </div>
      <nav className="flex flex-col gap-px border-b border-line p-1.5">
        {NAV_GROUPS.flatMap((g, gi) => [
          <span key={g.de} className={cx("px-2 pb-0.5 text-[10px] font-semibold tracking-wider text-faint uppercase", gi > 0 ? "pt-2" : "pt-0.5")}>{en ? g.en : g.de}</span>,
          ...g.views.map((v) => { const Icon = ICON[v] ?? LayoutGrid; return (
          <button
            key={v}
            onClick={() => {
              // a second click on the tab you are on leads out of an assistant's room, back to the overview of the tab
              if (v === "assistants" && view === "assistants" && useApp.getState().assistantOpen) useApp.getState().openAssistant(null);
              else setView(v);
            }}
            className={cx(
              "flex h-7 items-center gap-2 rounded px-2 text-[12.5px]",
              lit === v ? "bg-hover text-fg" : "text-muted hover:bg-hover/60 hover:text-fg",
            )}
          >
            <Icon size={14} />
            {viewLabel(v, en)}
            {v === "overview" && waiting > 0 && (
              <span className="ml-auto rounded-full bg-ok/20 px-1.5 text-[10.5px] font-semibold text-ok" title={en ? "Agents waiting for you" : "Agenten warten auf dich"}>{waiting}</span>
            )}
            {v === "assistants" && !__PRO__ && (
              <span className="ml-auto rounded-full bg-accent/15 px-1.5 text-[10px] font-semibold text-accent" title={en ? "Part of Robs AI Cockpit Pro" : "Teil von Robs AI Cockpit Pro"}>PRO</span>
            )}
            {v === "assistants" && (assistantsNeedYou > 0 || assistantsBusy > 0 || hqBadge > 0) && (
              <span
                className={cx("ml-auto rounded-full px-1.5 text-[10.5px] font-semibold", assistantsNeedYou > 0 || hqBadge > 0 ? "bg-warn/20 text-warn" : "bg-accent/20 text-accent")}
                title={hqBadge > 0 ? t("Offene Einträge im Postfach und wartende Assistenten", "Open inbox items and assistants waiting for you") : assistantsNeedYou > 0 ? t("Assistenten warten auf dich", "Assistants waiting for you") : t("Assistenten arbeiten an einem Ziel", "Assistants working on a goal")}
              >
                {hqBadge > 0 ? hqBadge + assistantsNeedYou : assistantsNeedYou || assistantsBusy}
              </span>
            )}
            {v === "tasks" && toReview > 0 && (
              <span className="ml-auto rounded-full bg-ok/20 px-1.5 text-[10.5px] font-semibold text-ok" title={t("Aufgaben bereit zum Prüfen", "Tasks ready for review")}>{toReview}</span>
            )}
            {v === "tasks" && toReview === 0 && loopsRunning > 0 && (
              <span className="ml-auto rounded-full bg-accent/20 px-1.5 text-[10.5px] font-semibold text-accent" title={t("Laufende Schleifen", "Loops running")}>{loopsRunning}</span>
            )}
          </button>
          ); }),
        ])}
      </nav>

      {showFirms ? (
        <>
          <FirmList />
          <div className="flex min-h-0 flex-1 flex-col">
            <button
              data-all-sessions
              data-open={allOpen ? "1" : "0"}
              onClick={toggleAll}
              className="flex items-center gap-1 px-3 pt-3 pb-1 text-left text-[10.5px] font-semibold tracking-wider text-faint uppercase hover:text-muted"
            >
              {allOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              {t("Alle Sitzungen", "All sessions")} ({order.length})
            </button>
            {allOpen && <SessionList showHeader={false} />}
          </div>
        </>
      ) : (
        <>
          <ProjectList />
          <SessionList showHeader />
        </>
      )}
    </aside>
  );
}

function ProjectList() {
  const en = useApp((s) => uiEn(s.settings));
  const t = (de: string, english: string) => (en ? english : de);
  const projects = useApp((s) => s.projects);
  const active = useApp((s) => s.activeProjectId);
  const selectProject = useApp((s) => s.selectProject);
  const refreshProjects = useApp((s) => s.refreshProjects);
  const pick = useAddProject();
  return (
    <>
      <div className="flex items-center justify-between px-3 pt-3 pb-1">
        <span className="text-[10.5px] font-semibold tracking-wider text-faint uppercase">{t("Projekte", "Projects")}</span>
        <IconButton title={t("Projektordner hinzufügen", "Add project directory")} onClick={pick}>
          <FolderPlus size={13} />
        </IconButton>
      </div>
      <div className="max-h-[38%] overflow-auto px-1.5">
        {projects.length === 0 && (
          <button onClick={pick} className="w-full rounded px-2 py-2 text-left text-[12px] text-faint hover:bg-hover hover:text-muted">
            {t("Lokalen Projektordner hinzufügen …", "Add a local project directory…")}
          </button>
        )}
        {projects.map((p) => (
          <div
            key={p.id}
            onClick={() => selectProject(p.id)}
            title={p.path}
            className={cx(
              "group flex h-7 items-center gap-2 rounded px-2 text-[12.5px]",
              active === p.id ? "bg-accent/10 text-fg" : "text-muted hover:bg-hover hover:text-fg",
            )}
          >
            <span className={cx("h-1.5 w-1.5 rounded-full", active === p.id ? "bg-accent" : "bg-line-strong")} />
            <span className="flex-1 truncate">{p.name}</span>
            <span className="hidden gap-0.5 group-hover:flex">
              <IconButton title={t("Ordner öffnen", "Open folder")} onClick={(e) => { e.stopPropagation(); void api.openKnownDir("project", p.id); }}>
                <FolderOpen size={12} />
              </IconButton>
              <IconButton
                title={t("Aus dem Cockpit entfernen (Dateien bleiben unberührt)", "Remove from cockpit (files are not touched)")}
                onClick={async (e) => {
                  e.stopPropagation();
                  await api.projectRemove(p.id);
                  if (active === p.id) selectProject(null);
                  await refreshProjects();
                }}
              >
                <Trash2 size={12} />
              </IconButton>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function SessionList({ showHeader }: { showHeader: boolean }) {
  const en = useApp((s) => uiEn(s.settings));
  const t = (de: string, english: string) => (en ? english : de);
  const order = useApp((s) => s.order);
  const sessions = useApp((s) => s.sessions);
  const accounts = useApp((s) => s.accounts);
  const panes = useApp((s) => s.panes);
  const showSession = useApp((s) => s.showSession);
  const assistants = useApp((s) => s.assistants);
  return (
    <>
      {showHeader && (
        <div className="flex items-center justify-between px-3 pt-3 pb-1">
          <span className="text-[10.5px] font-semibold tracking-wider text-faint uppercase">{t("Sitzungen", "Sessions")}</span>
          <span className="text-[10.5px] text-faint tabular">{order.length}</span>
        </div>
      )}
      <div className="flex-1 overflow-auto px-1.5 pb-2">
        {order.map((id) => {
          const s = sessions[id];
          if (!s) return null;
          const acc = accounts.find((a) => a.id === s.accountId);
          const visible = panes.includes(id);
          return (
            <button
              key={id}
              {...sessionDrag(id)}
              onClick={() => showSession(id)}
              title={visible ? t(`Sichtbar in Fenster ${panes.indexOf(id) + 1}`, `Shown in pane ${panes.indexOf(id) + 1}`) : t("Nicht sichtbar – klicken zum Zeigen oder auf ein Fenster ziehen", "Not on screen — click to show, or drag onto a pane")}
              className={cx(
                "flex min-h-8 w-full items-center gap-2 rounded px-2 py-1 text-left text-[12.5px]",
                visible ? "text-fg" : "text-muted hover:text-fg",
                "hover:bg-hover",
              )}
            >
              <StatusDot status={s.runtime?.status ?? s.status} />
              <span className="min-w-0 flex-1">
                <span className="block truncate leading-tight">{s.name}</span>
                <span className="block truncate text-[10.5px] leading-tight text-faint">
                  {s.runtime?.status === "working" && s.runtime.currentActivity
                    ? s.runtime.currentActivity
                    : <>{s.kind !== "agent" ? s.kind : acc?.name ?? "—"}{s.runtime?.model ? ` · ${s.runtime.model}` : ""}</>}
                </span>
              </span>
              {assistantOf(assistants, s.id) ? (
                <AssistantAvatar avatar={assistantOf(assistants, s.id)!.avatar} color={assistantOf(assistants, s.id)!.color} mood={moodOf(s)} size={20} />
              ) : (
                <ProviderMark provider={s.provider} />
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
