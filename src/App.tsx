import { useEffect } from "react";
import { confirmDialog } from "./lib/confirm";
import { Group, Panel, Separator } from "react-resizable-panels";
import { X } from "lucide-react";
import { MAX_PANES, modeFor, SLOTS, useApp } from "./store";
import { Sidebar } from "./components/Sidebar";
import { StatusBar } from "./components/StatusBar";
import { DragGhost, Workspace } from "./components/Workspace";
import { PlaceDialog } from "./components/PlaceDialog";
import { NewSessionDialog } from "./components/NewSessionDialog";
import { CommandPalette } from "./components/CommandPalette";
import { TeamDialog } from "./components/TeamDialog";
import { BroadcastDialog } from "./components/BroadcastDialog";
import { HotkeyDialog } from "./components/HotkeyDialog";
import { VoiceIndicator } from "./components/VoiceIndicator";
import { initVoice } from "./lib/voice";
import { initNotify } from "./lib/notify";
import { initWorkflow } from "./lib/workflow";
import { initTts } from "./lib/tts";
import { toggleMute } from "./lib/mute";
import { initBriefing } from "./lib/briefing";
import { initWake } from "./lib/wake";
import { initFileDrop } from "./lib/filedrop";
import { AccountsView } from "./views/AccountsView";
import { HistoryView } from "./views/HistoryView";
import { UsageView } from "./views/UsageView";
import { SecurityView } from "./views/SecurityView";
import { SettingsView } from "./views/SettingsView";
import { OverviewView } from "./views/OverviewView";
import { LoopsView } from "./views/LoopsView";
import { AssistantsView } from "@pro/AssistantsView";
import { TasksView } from "./views/TasksView";
import { VoiceView } from "./views/VoiceView";
import { initPro } from "@pro/boot";
import { FocusHost } from "@pro/FocusParts";
import { ReviewView } from "./views/ReviewView";
import { PinsView } from "./views/PinsView";
import { ChatView } from "./views/ChatView";
import { Onboarding } from "./components/Onboarding";
import { initChat } from "./lib/chat";
import { Cheatsheet } from "./components/Cheatsheet";
import { Tour, TOUR_VERSION } from "./components/Tour";
import { CloseGuard } from "./components/CloseGuard";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { ResumeBanner } from "./components/ResumeBanner";
import { UpdateBanner } from "./components/UpdateBanner";
import { ApprovalCards } from "./components/ApprovalCards";
import { ReadyDialog } from "./components/ReadyDialog";
import { LoginHost } from "./components/LoginHost";
import { askable, startApprovals, useApprovals } from "./lib/approvals";
import { startReleaseChecks } from "./lib/releaseUpdate";
import { cx } from "./components/ui";
import { api, errMsg } from "./lib/api";
import { savedKeys } from "./lib/remoteKeys";
import { setTerminalLight } from "./lib/terminals";
import { appAction, inTerminalTarget } from "./lib/shortcuts";
import { ViewTabs } from "./components/ViewTabs";
import { useClearBottom } from "./lib/keepClear";

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // In a terminal the shell keeps Ctrl+N / P / W …; the cockpit's own keys are Ctrl+Shift there.
      const act = appAction(e, inTerminalTarget(e.target));
      if (!act) return;
      const st = useApp.getState();
      if (act === "help") {
        e.preventDefault();
        st.setCheatsheet(!st.cheatsheetOpen);
      } else if (act === "new-pane") {
        e.preventDefault();
        // New agent pane: grow the layout and open the dialog targeting the new slot.
        if (st.mode !== "tabs" && SLOTS[st.mode] < MAX_PANES) st.setMode(modeFor(SLOTS[st.mode] + 1));
        const panes = useApp.getState().panes;
        const free = panes.indexOf(null);
        st.openNewSession(free >= 0 ? free : null);
      } else if (act === "zoom") {
        e.preventDefault();
        if (st.mode !== "1" && st.mode !== "tabs") st.setZoom(st.zoomed == null ? st.focused : null);
      } else if (act === "mute") {
        // mute / unmute every spoken output (the microphone keeps working)
        e.preventDefault();
        void toggleMute();
      } else if (act === "new-session") {
        e.preventDefault();
        st.openNewSession(null);
      } else if (act === "palette") {
        e.preventDefault();
        st.setPalette(!st.paletteOpen);
      } else if (act === "close") {
        e.preventDefault();
        const id = st.panes[st.focused];
        if (!id) return;
        const s = st.sessions[id];
        if (s?.runtime?.running) {
          void confirmDialog({ title: `Stop and close "${s.name}"?`, ok: "Stop", danger: true }).then((ok) => { if (ok) void st.closeSession(id); });
          return;
        }
        void st.closeSession(id);
      } else if (act === "overview") {
        e.preventDefault();
        st.setView(st.view === "overview" ? "workspace" : "overview");
      } else if (act.startsWith("pane-")) {
        e.preventDefault();
        st.focusPane(Number(act.slice(5)));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const initError = useApp((s) => s.initError);
  const view = useApp((s) => s.view);
  const init = useApp((s) => s.init);
  const toasts = useApp((s) => s.toasts);
  const toastBottom = useClearBottom(toasts.length > 0, 400, 32);
  const focusJob = useApp((s) => s.focusJob);
  const asking = useApprovals((s) => askable(s.asks, focusJob).length > 0);
  const dismiss = useApp((s) => s.dismissToast);
  const waiting = useApp((s) => Object.values(s.sessions).filter((x) => x.kind === "agent" && x.runtime?.running && x.runtime.status === "waiting-for-input").length);
  useShortcuts();

  // Window title shows how many agents wait for you (visible in the taskbar).
  useEffect(() => {
    document.title = waiting ? `(${waiting}) Robs AI Cockpit` : "Robs AI Cockpit";
  }, [waiting]);

  useEffect(() => {
    init().catch((e) => useApp.getState().toast(`Startup failed: ${errMsg(e)}`, "error"));
    // a newer version on GitHub? (AL.12; never in debug builds on its own)
    startReleaseChecks();
    startApprovals();
  }, [init]);

  // WebView2's zoom is on (tauri.conf.json), because only then does a touchpad pinch reach the page
  // at all (as Ctrl+wheel) — the board zooms with it. The app itself never zooms: every Ctrl+wheel
  // and Ctrl + / − / 0 is cancelled here (handlers still get them; nobody checks defaultPrevented).
  useEffect(() => {
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (["+", "=", "-", "0"].includes(e.key) || ["NumpadAdd", "NumpadSubtract", "Numpad0"].includes(e.code))) e.preventDefault();
    };
    window.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("wheel", wheel); window.removeEventListener("keydown", key); };
  }, []);

  // Theme: dark / light / like Windows.
  const theme = useApp((s) => (typeof s.settings.theme === "string" ? s.settings.theme : "dark"));
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: light)");
    const apply = () => {
      const light = theme === "light" || (theme === "system" && !!mq?.matches);
      document.documentElement.dataset.theme = light ? "light" : "dark";
      setTerminalLight(light);
    };
    apply();
    mq?.addEventListener?.("change", apply);
    return () => mq?.removeEventListener?.("change", apply);
  }, [theme]);
  useEffect(() => {
    if (!ready) return;
    initVoice().catch((e) => useApp.getState().toast(`Voice shortcuts unavailable: ${errMsg(e)}`, "warn"));
    initNotify().catch(() => {});
    initWorkflow();
    initTts();
    initBriefing();
    initWake().catch(() => {});
    initPro();
    initFileDrop().catch(() => {});
    initChat().catch(() => {});
    // First start (or an update with new tour steps): show the tour once.
    if (Number(useApp.getState().settings.tourSeen ?? 0) < TOUR_VERSION) window.setTimeout(() => useApp.getState().setTourOpen(true), 800);
    // Phone remote: back on after a restart if it was on — with the keys' expiry (an expired key
    // keeps answering "Link abgelaufen" until a new one is made in Settings).
    const st = useApp.getState().settings;
    const saved = st.remoteEnabled === true ? savedKeys(st) : null;
    if (saved?.keys) {
      const { key, expires, viewKey, viewExpires } = saved.keys;
      for (const [k, v] of Object.entries(saved.fix)) void useApp.getState().setSetting(k, v);
      api.remoteStart(Number(st.remotePort ?? 8765) || 8765, key, expires, viewKey, viewExpires).catch((e) => useApp.getState().toast(`Phone remote: ${errMsg(e)}`, "warn"));
    }
  }, [ready]);

  if (!ready) {
    return <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-[12px] text-muted">
      {initError ? <><p role="alert">Startup failed: {initError}</p><button className="rounded border border-accent px-3 py-1 text-accent" onClick={() => void init()}>Retry</button></> : "Loading…"}
    </div>;
  }

  return (
    <div className="flex h-full flex-col">
      <ResumeBanner />
      <UpdateBanner />
      <ApprovalCards />
      <div className="min-h-0 flex-1">
        <Group orientation="horizontal">
          <Panel defaultSize={220} minSize={170} maxSize={380}>
            <Sidebar />
          </Panel>
          <Separator className="w-px" />
          <Panel minSize="40">
            {/* Workspace stays mounted so terminals keep their DOM while other views are shown. */}
            <div className={cx("h-full", view !== "workspace" && "hidden")}>
              <Workspace />
            </div>
            <ViewTabs view={view}>
            {view === "chat" && <ChatView />}
            {view === "overview" && <OverviewView />}
            {view === "assistants" && <AssistantsView />}
            {view === "voice" && <VoiceView />}
            {view === "tasks" && <TasksView />}
            {view === "review" && <ReviewView />}
            {view === "pins" && <PinsView />}
            {view === "loops" && <LoopsView />}
            {view === "accounts" && <AccountsView />}
            {view === "history" && <HistoryView />}
            {view === "usage" && <UsageView />}
            {view === "security" && <SecurityView />}
            {view === "settings" && <SettingsView />}
            </ViewTabs>
          </Panel>
        </Group>
      </div>
      <StatusBar />
      <NewSessionDialog />
      <TeamDialog />
      <BroadcastDialog />
      <HotkeyDialog />
      <PlaceDialog />
      <DragGhost />
      <VoiceIndicator />
      <FocusHost />
      <CommandPalette />
      <Cheatsheet />
      <Tour />
      <Onboarding />
      <CloseGuard />
      <LoginHost />
      <ReadyDialog />
      <ConfirmDialog />
      {/* beside a waiting approval, never over its buttons */}
      <div style={{ bottom: toastBottom }} className={cx("pointer-events-none fixed z-[60] flex w-[380px] flex-col gap-2", asking ? "right-[450px]" : "right-3")}>
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pointer-events-auto flex items-start gap-2 rounded-md border bg-panel px-3 py-2 text-[12.5px] shadow-xl",
              t.kind === "error" && "border-err/50",
              t.kind === "warn" && "border-warn/50",
              t.kind === "ok" && "border-ok/40",
              t.kind === "info" && "border-line-strong",
            )}
          >
            <span className="flex-1">
              {t.text}
              {t.action && (
                <button
                  className="mt-1.5 block rounded border border-accent/50 px-2 py-0.5 text-[12px] text-accent hover:bg-accent/10"
                  onClick={() => {
                    t.action!.run();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </span>
            <button onClick={() => dismiss(t.id)} className="text-faint hover:text-fg">
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
