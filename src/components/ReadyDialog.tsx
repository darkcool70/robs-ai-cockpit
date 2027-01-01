import { useEffect, useState } from "react";
import { FolderCheck } from "lucide-react";
import { answerReady, asked, useReady } from "../lib/ready";
import { useT } from "../lib/lang";
import { useApp } from "../store";
import { Button } from "./ui";

const last = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

/** Asked once per project folder, before the first agent starts there – instead of by every CLI in its terminal. */
export function ReadyDialog() {
  const { t } = useT();
  const waiting = useReady((s) => s.waiting);
  const sessions = useApp((s) => s.sessions);
  const need = asked(waiting);
  const sig = need.tools.map((x) => `${x.file}|${x.name}`).join("\n");
  const [on, setOn] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn([]), [sig]);
  if (!waiting.length) return null;
  const names = waiting.map((w) => (sessions[w.id]?.name ?? "").split(" · ")[0]).filter(Boolean);
  const who = names.length === 1 ? names[0] : names.length ? t(`${names.length} Agenten`, `${names.length} agents`) : t("Dein Agent", "Your agent");
  const answer = (go: boolean) => {
    setBusy(true);
    void answerReady(go, on).finally(() => setBusy(false));
  };
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/50 pt-[12vh]">
      <div role="alertdialog" aria-modal="true" aria-label={t("Bevor es losgeht", "Before it starts")} data-ready="" className="flex max-h-[76vh] w-[480px] max-w-[92vw] flex-col rounded-lg border border-line-strong bg-panel shadow-2xl">
        <div className="space-y-3 overflow-auto p-4 text-[13px]">
          {need.folders.length > 0 && (
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-semibold"><FolderCheck size={17} className="text-accent" />
                {need.folders.length === 1 ? t(`Dürfen Agenten in „${last(need.folders[0])}“ arbeiten?`, `May agents work in “${last(need.folders[0])}”?`) : t("Dürfen Agenten in diesen Ordnern arbeiten?", "May agents work in these folders?")}
              </h2>
              <p className="mt-2 text-muted">
                {t(`${who} will dort anfangen. Agenten können dort Dateien lesen und ändern und Programme starten, so weit du es ihnen erlaubst. Auch Einstellungen, die im Ordner liegen, gelten dann. Sag Ja, wenn du weißt, woher der Inhalt stammt.`,
                  `${who} is about to start there. Agents can read and change files and run programs there, as far as you let them. Settings that lie in the folder apply as well. Say yes if you know where its contents come from.`)}
              </p>
              <ul className="mt-2 space-y-0.5 text-[12px] text-faint">{need.folders.map((f) => <li key={f} data-ready-folder={f} className="break-all">{f}</li>)}</ul>
            </div>
          )}
          {need.tools.length > 0 && (
            <div>
              <h2 className="text-[13.5px] font-semibold">{t("Das Projekt bringt eigene Werkzeuge mit", "The project brings tools of its own")}</h2>
              <p className="mt-1 text-muted">{t("Jedes startet ein Programm auf deinem Rechner. Hake an, was die Agenten nutzen sollen.", "Each one starts a program on your computer. Tick what the agents should use.")}</p>
              <div className="mt-2 space-y-1.5">
                {need.tools.map((x) => (
                  <label key={`${x.file}|${x.name}`} data-ready-tool={x.name} className="flex cursor-pointer items-start gap-2">
                    <input type="checkbox" className="mt-0.5" checked={on.includes(x.name)} onChange={(e) => setOn(e.target.checked ? [...on, x.name] : on.filter((n) => n !== x.name))} />
                    <span className="min-w-0"><b>{x.name}</b><span className="block break-all text-[11.5px] text-faint">{x.runs}</span></span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <p className="text-[12px] text-faint">{t("Das fragt das Cockpit nur einmal.", "The cockpit asks this only once.")}</p>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-4 py-2.5">
          <Button data-ready-no="" disabled={busy} onClick={() => answer(false)}>{t("Nicht starten", "Do not start")}</Button>
          <Button data-ready-yes="" variant="primary" disabled={busy} onClick={() => answer(true)}>{need.folders.length ? t("Ja, loslegen", "Yes, go") : t("Loslegen", "Go")}</Button>
        </div>
      </div>
    </div>
  );
}
