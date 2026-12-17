import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { SLOTS, maxPanes, useApp } from "../store";
import { api } from "../lib/api";
import { paneCapacity, resumable, resumeTexts, splitForResume } from "../lib/resume";
import { Button, IconButton } from "./ui";
import { uiEn } from "../lib/uiLang";

/**
 * After a start: agents that were running when the cockpit ended can be brought back with one
 * click. Never resumes by itself — every agent costs money.
 */
export function ResumeBanner() {
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(0);
  const sessions = useApp((s) => s.sessions);
  const en = useApp((s) => uiEn(s.settings));

  useEffect(() => {
    api.sessionsInterrupted().then(setIds).catch(() => {});
  }, []);

  const list = resumable(ids, sessions);
  if (list.length === 0 || (ids.length === 0)) return null;
  const t = resumeTexts(list.map((s) => s.name), en);

  // How many fit without making the user choose which pane to give up.
  const room = () => {
    const st = useApp.getState();
    return paneCapacity(st.mode === "tabs", st.panes.filter((p) => p == null).length, SLOTS[st.mode], maxPanes(st.settings));
  };

  const resumeAll = async () => {
    setBusy(true);
    try {
      const { now, later } = splitForResume(list, room());
      // One after another: each start needs its terminal mounted first and starting all at once
      // would spike CPU and the account's rate limits.
      for (const s of now) {
        useApp.getState().showSession(s.id);
        await new Promise((r) => window.setTimeout(r, 150));
        await useApp.getState().restartSession(s.id);
      }
      setLeft(later.length);
      if (later.length === 0) setIds([]);
      else setIds(later.map((s) => s.id));
    } finally {
      setBusy(false);
    }
  };

  const look = () => {
    const { now } = splitForResume(list, room());
    for (const s of now) useApp.getState().showSession(s.id);
    setIds([]);
  };

  return (
    <div role="status" className="flex items-center gap-3 border-b border-line bg-raised px-3 py-1.5 text-[12px] text-fg">
      <span className="min-w-0 flex-1 truncate" title={t.text}>
        {t.text}
        {left > 0 && <span className="ml-2 text-muted">{t.left(left)}</span>}
      </span>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => void resumeAll()}>{t.all}</Button>
      <Button size="sm" disabled={busy} onClick={look}>{t.single}</Button>
      <IconButton title={t.dismiss} onClick={() => setIds([])}><X size={13} /></IconButton>
    </div>
  );
}
