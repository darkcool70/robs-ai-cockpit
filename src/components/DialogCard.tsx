import { useState } from "react";
import { MessageCircleQuestion } from "lucide-react";
import { api, errMsg, type Session } from "../lib/api";
import { askOf, stuckOf } from "../lib/cliDialog";
import { openLogin } from "../lib/loginOpen";
import { useT } from "../lib/lang";
import { useApp } from "../store";
import { Button, cx } from "./ui";

/** Whatever else a CLI wants to know, answered here: its own choices as buttons. Nobody needs its terminal for it. */
export function DialogCard({ s, className }: { s: Session; className?: string }) {
  const { t, en } = useT();
  const [busy, setBusy] = useState(false);
  const stuck = stuckOf(s), d = s.runtime?.dialog;
  if (!stuck) return null;
  const name = s.name.split(" · ")[0];
  const run = (f: Promise<unknown>) => {
    setBusy(true);
    f.catch((e) => useApp.getState().toast(errMsg(e), "error")).finally(() => setBusy(false));
  };
  const ask = d ? askOf(d, name, !en) : null;
  const title = ask?.title ?? (stuck === "login" ? t(`Das Konto von ${name} ist abgemeldet`, `${name}'s account is signed out`) : stuck === "unsent" ? t(`Deine Nachricht an ${name} steht noch in der Eingabe`, `Your message to ${name} is still in the input box`) : t(`${name} braucht länger als sonst zum Starten`, `${name} takes longer than usual to start`));
  return (
    <div role="alertdialog" aria-label={title} data-cli-ask={s.id} data-cli-kind={d?.kind ?? stuck} className={cx("rounded-lg border border-accent/60 bg-raised p-3 text-[12.5px]", className)}>
      <div className="flex items-start gap-2"><MessageCircleQuestion size={15} className="mt-0.5 shrink-0 text-accent" /><b className="min-w-0 flex-1">{title}</b></div>
      {ask && d?.kind !== "login" && ask.detail && <div className="mt-1 max-h-32 overflow-auto break-words text-muted">{ask.detail}</div>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {(stuck === "login" || d?.kind === "login") && s.accountId ? (
          <Button size="sm" variant="primary" onClick={() => openLogin(s.accountId)}>{t("Konto anmelden", "Sign in")}</Button>
        ) : ask ? (
          ask.options.map((o) => (
            <Button key={o.n} size="sm" title={o.full} data-cli-option={o.n} variant={o.tone === "yes" ? "primary" : o.tone === "no" ? "danger" : "default"} disabled={busy} onClick={() => run(api.sessionPick(s.id, o.n, d!.options))}>{o.label}</Button>
          ))
        ) : stuck === "unsent" ? (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => run(api.ptyWrite(s.id, "\r"))}>{t("Jetzt senden", "Send now")}</Button>
        ) : (
          <Button size="sm" variant="primary" disabled={busy} onClick={() => run(useApp.getState().restartSession(s.id))}>{t("Neu starten", "Restart")}</Button>
        )}
      </div>
    </div>
  );
}
