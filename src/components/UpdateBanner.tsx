import { Download, X } from "lucide-react";
import { installRelease, offered, putOff, useRelease } from "../lib/releaseUpdate";
import { useT } from "../lib/lang";
import { Button, IconButton } from "./ui";

/** "Neue Version da – Jetzt neu starten?" (AL.12): one calm line above the app. */
export function UpdateBanner() {
  const { t } = useT();
  const s = useRelease();
  if (!offered(s.update, s.later) && s.phase !== "fetching") return null;
  const v = s.update?.version ?? "";
  return (
    <div role="status" className="flex items-center gap-3 border-b border-line bg-raised px-3 py-1.5 text-[12px] text-fg">
      <Download size={13} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1 truncate" title={s.update?.notes ?? undefined}>
        {s.phase === "fetching"
          ? t(`Version ${v} wird geladen …${s.progress != null ? ` ${Math.round(s.progress * 100)} %` : ""} Danach startet das Cockpit neu.`, `Fetching version ${v}…${s.progress != null ? ` ${Math.round(s.progress * 100)} %` : ""} The cockpit restarts afterwards.`)
          : t(`Neue Version ${v} ist da.`, `New version ${v} is here.`)}
        {s.phase !== "fetching" && s.update?.notes && <span className="ml-2 text-muted">{s.update.notes.split("\n")[0].slice(0, 120)}</span>}
      </span>
      {s.phase !== "fetching" && (
        <>
          <Button size="sm" variant="primary" onClick={() => void installRelease()}>{t("Jetzt neu starten", "Restart now")}</Button>
          <IconButton title={t("Später (bis eine neuere kommt)", "Later (until a newer one comes)")} onClick={putOff}><X size={13} /></IconButton>
        </>
      )}
    </div>
  );
}
