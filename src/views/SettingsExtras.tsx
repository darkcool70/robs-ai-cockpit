import { useEffect, useMemo, useState } from "react";
import { confirmDialog } from "../lib/confirm";
import { listen } from "@tauri-apps/api/event";
import { Copy, Download, Eye, FlaskConical, KeyRound, Play, QrCode, RefreshCw, Smartphone } from "lucide-react";
import { qrEncode, qrPath } from "../lib/qr";
import { expiryClock, freshKey, KEY_TTL_HOURS, savedKeys, ttlHours, ttlLabel, untilLabel, type RemoteKeys } from "../lib/remoteKeys";
import { useApp } from "../store";
import { api, errMsg, type RemoteInfo, type UpdateInfo } from "../lib/api";
import { budgets, type Budgets } from "../lib/workflow";
import { Badge, Button, Card, Field, Input, SectionTitle, Select, cx } from "../components/ui";
import { useT } from "../lib/lang";
import { systemLanguage } from "../lib/uiLang";
import { getVersion } from "@tauri-apps/api/app";
import { checkRelease, installRelease, useRelease } from "../lib/releaseUpdate";

type Put = (k: string, v: unknown) => Promise<void>;

/** Tests after each turn: one command per project folder. */
export function TestsSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const projects = useApp((s) => s.projects);
  const toast = useApp((s) => s.toast);
  const { t } = useT();
  const cmds = (settings.testCommands as Record<string, string> | undefined) ?? {};
  const [busy, setBusy] = useState<string | null>(null);
  const setCmd = (path: string, v: string) => void put("testCommands", { ...cmds, [path]: v.trim() });
  const runNow = async (path: string) => {
    if (!cmds[path]) return;
    setBusy(path);
    try {
      const r = await api.testsRun(path, cmds[path]);
      toast(`${r.ok ? t("✓ Tests grün", "✓ Tests green") : t("✗ Tests rot", "✗ Tests red")} (${Math.round(r.durationMs / 1000)} s)${r.ok ? "" : `: ${r.tail.split("\n").slice(-2).join(" ")}`}`, r.ok ? "ok" : "error");
    } catch (e) {
      toast(errMsg(e), "error");
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card className="space-y-3 p-3 text-[12.5px]">
      <SectionTitle>{t("Tests nach jedem Durchgang", "Tests after each turn")}</SectionTitle>
      <label className="flex items-start gap-2">
        <input type="checkbox" checked={settings.autoTests === true} onChange={(e) => void put("autoTests", e.target.checked)} className="mt-0.5" />
        <span>
          {t("Die Tests des Projekts laufen lassen, sobald ein Agent einen Durchgang beendet", "Run the project's tests whenever an agent finishes a turn")}
          <span className="block text-[11.5px] text-faint">{t("Ergebnis als grünes/rotes Zeichen auf der Agentenkarte und ihrer Aufgabe; bei Rot schickt ein Knopf die Fehler an den Agenten. Läuft im Ordner des Agenten (auch in Worktrees).", "Result as a green/red badge on the agent card and its task; on red a button sends the failures to the agent. Runs in the agent's own folder (also worktrees).")}</span>
        </span>
      </label>
      <div className="space-y-1.5">
        {projects.map((p) => (
          <div key={p.id} className="grid grid-cols-[160px_1fr_auto] items-center gap-2">
            <span className="truncate" title={p.path}>{p.name}</span>
            <Input className="font-mono" defaultValue={cmds[p.path] ?? ""} placeholder={t("z. B. pnpm test  ·  cargo test  ·  pytest -q", "e.g. pnpm test  ·  cargo test  ·  pytest -q")} onBlur={(e) => setCmd(p.path, e.target.value)} />
            <Button size="sm" disabled={!cmds[p.path] || busy === p.path} onClick={() => void runNow(p.path)}>
              {busy === p.path ? <RefreshCw size={11} className="animate-spin" /> : <FlaskConical size={11} />} {t("Jetzt starten", "Run now")}
            </Button>
          </div>
        ))}
        {!projects.length && <p className="text-[11.5px] text-faint">{t("Lege zuerst ein Projekt an.", "Add a project first.")}</p>}
      </div>
    </Card>
  );
}

/** Daily token budget per project. */
export function BudgetSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const projects = useApp((s) => s.projects);
  const b = budgets(settings);
  const { t } = useT();
  const save = (next: Budgets) => void put("budgets", next);
  return (
    <Card className="space-y-3 p-3 text-[12.5px]">
      <SectionTitle>{t("Token-Budget pro Projekt und Tag", "Token budget per project and day")}</SectionTitle>
      <p className="text-[11.5px] text-faint">{t("Warnung bei 80 % und 100 % (auch als Push aufs Handy). Gemessen aus den Protokollen der CLIs, mit Cache-Tokens. Leer = kein Budget.", "Warning at 80 % and 100 % (also as phone push). Measured from the CLIs' logs, including cache tokens. Empty = no budget.")}</p>
      <div className="grid grid-cols-[1fr_140px] gap-x-3 gap-y-1.5">
        {projects.map((p) => (
          <FragmentRow key={p.id} label={p.name} title={p.path}>
            <Input
              type="number"
              min={0}
              step={1}
              defaultValue={b.limits[p.path] ?? ""}
              placeholder={t("Mio. Tokens", "M tokens")}
              onBlur={(e) => {
                const v = Number(e.target.value);
                const limits = { ...b.limits };
                if (v > 0) limits[p.path] = v;
                else delete limits[p.path];
                save({ ...b, limits });
              }}
            />
          </FragmentRow>
        ))}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={!!b.block} onChange={(e) => save({ ...b, block: e.target.checked })} />
        {t("Über dem Budget: heute keine automatischen Aufgaben für dieses Projekt (Selbstverteilung / Nachtschicht)", "Over budget: no automatic tasks for that project today (auto-dispatch / night shift)")}
      </label>
    </Card>
  );
}

function FragmentRow({ label, title, children }: { label: string; title?: string; children: React.ReactNode }) {
  return (
    <>
      <span className="self-center truncate" title={title}>{label}</span>
      {children}
    </>
  );
}

/** Phone remote in the home network: keys that expire, a view-only link for colleagues (Pro). */
export function RemoteSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const toast = useApp((s) => s.toast);
  const { en, t } = useT();
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [qr, setQr] = useState<"own" | "view" | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const port = Number(settings.remotePort ?? 8765) || 8765;
  useEffect(() => { api.remoteStatus().then(setInfo).catch(() => {}); }, []);
  // the expiry line stays true while Settings is open
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 30_000); return () => window.clearInterval(t); }, []);
  const saved = savedKeys(settings, now).keys;
  const expires = info?.expires ?? saved?.expires ?? 0;
  const expired = (!!info || !!saved) && expires <= now;
  const viewExpired = !!info?.viewUrl && (info.viewExpires ?? 0) <= now;

  /** Save the keys; while on, the running remote takes them at once (the old links stop). */
  const saveKeys = async (k: RemoteKeys) => {
    await put("remoteKey", k.key);
    await put("remoteKeyExpires", k.expires);
    await put("remoteViewKey", k.viewKey ?? "");
    await put("remoteViewExpires", k.viewKey ? k.viewExpires : 0);
    if (info) setInfo(await api.remoteSetKeys(k.key, k.expires, k.viewKey, k.viewKey ? k.viewExpires : undefined));
  };
  const start = async () => {
    // a saved key that still works is kept (the phone's link keeps working); else a fresh one
    const k: RemoteKeys = saved && saved.expires > Date.now() ? saved : { ...freshKey(settings), viewKey: saved?.viewKey ?? null, viewExpires: saved?.viewExpires ?? 0 };
    try {
      await put("remoteKey", k.key);
      await put("remoteKeyExpires", k.expires);
      setInfo(await api.remoteStart(port, k.key, k.expires, k.viewKey, k.viewKey ? k.viewExpires : undefined));
      await put("remoteEnabled", true);
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const stop = async () => {
    await api.remoteStop().catch(() => {});
    setInfo(null);
    setQr(null);
    await put("remoteEnabled", false);
  };
  const newKey = async () => {
    if (info && !expired && !(await confirmDialog({ title: t("Neuen Schlüssel anlegen?", "Create a new key?"), text: t("Der jetzige Link auf dem Handy hört auf zu gehen.", "The phone's current link stops working."), danger: true }))) return;
    try {
      await saveKeys({ ...freshKey(settings), viewKey: saved?.viewKey ?? null, viewExpires: saved?.viewExpires ?? 0 });
      if (info) setQr("own");
      toast(info ? t("Neuer Schlüssel – scanne den QR-Code noch einmal mit dem Handy", "New key — scan the QR code again on your phone") : t("Neuer Schlüssel gespeichert – er gilt, sobald du die Fernbedienung einschaltest", "New key saved — it is used when you turn the remote on"), "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const makeView = async () => {
    if (!saved) return;
    const v = freshKey(settings);
    try {
      await saveKeys({ ...saved, viewKey: v.key, viewExpires: v.expires });
      setQr("view");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const revokeView = async () => {
    if (!saved) return;
    try {
      await saveKeys({ ...saved, viewKey: null, viewExpires: 0 });
      if (qr === "view") setQr(null);
      toast(t("Ansichts-Link widerrufen – er geht nicht mehr", "View-only link revoked — it stopped working"), "ok");
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const copy = (url: string, hint: string) => void navigator.clipboard.writeText(url).then(() => toast(hint, "ok"));
  return (
    <Card className="space-y-3 p-3 text-[12.5px]">
      <SectionTitle right={<Badge tone={info ? "ok" : "neutral"}>{info ? t("an", "on") : t("aus", "off")}</Badge>}>{t("Handy-Fernbedienung (Heimnetz)", "Phone remote (home network)")}</SectionTitle>
      <p className="text-[11.5px] text-faint">
        {en ? (
          <>
            A small page for your phone: see every agent, read its last answer, reply or send “weiter”{__PRO__ ? " — and the open board, live and read-only, with a line to the operator. Allow and answer with one tap, write or speak to a department, send a photo to the board" : ""}. Only
            answers devices in your own network and only with the secret key in the link. Plain HTTP — use it at home, not in public Wi-Fi. On the road it works through a VPN into your home network (many routers have one). Windows may ask once whether to allow the connection.
            Keys expire: after the chosen lifetime the phone shows “Link abgelaufen” and you scan a new QR code.
          </>
        ) : (
          <>
            Eine kleine Seite fürs Handy: jeden Agenten sehen, seine letzte Antwort lesen, antworten oder „weiter“ schicken{__PRO__ ? " – und das offene Board, live und nur lesend, mit einer Zeile an die Leitstelle. Freigeben und antworten mit einem Tipp, einer Abteilung schreiben oder sprechen, ein Foto aufs Board schicken" : ""}. Antwortet
            nur Geräten im eigenen Netz und nur mit dem geheimen Schlüssel im Link. Einfaches HTTP – zu Hause nutzen, nicht im öffentlichen WLAN. Unterwegs geht es über ein VPN ins Heimnetz (viele Router können das). Windows fragt vielleicht einmal, ob es die Verbindung erlauben soll.
            Schlüssel laufen ab: Nach der gewählten Zeit zeigt das Handy „Link abgelaufen“, und du scannst einen neuen QR-Code.
          </>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Field label="Port"><Input type="number" min={1024} max={65535} defaultValue={port} className="w-24" onBlur={(e) => void put("remotePort", Math.max(1024, Math.min(65535, Number(e.target.value) || 8765)))} /></Field>
        <Field label={t("Schlüssel gilt", "Key lifetime")}>
          <Select value={String(ttlHours(settings))} onChange={(e) => void put("remoteKeyTtl", Number(e.target.value))} className="w-28">
            {KEY_TTL_HOURS.map((h) => <option key={h} value={h}>{ttlLabel(h, !en)}</option>)}
          </Select>
        </Field>
        <div className="flex items-end gap-2 self-end">
          {info ? <Button onClick={() => void stop()}>{t("Ausschalten", "Turn off")}</Button> : <Button variant="primary" onClick={() => void start()}><Smartphone size={12} /> {t("Einschalten", "Turn on")}</Button>}
          <Button variant="ghost" onClick={() => void newKey()} title={t("Ein frischer geheimer Schlüssel mit der gewählten Dauer; der alte Link hört auf zu gehen", "A fresh secret key with the chosen lifetime; the old link stops working")}><KeyRound size={12} /> {t("Neuer Schlüssel", "New key")}</Button>
        </div>
      </div>
      {(info || saved) && (
        <p className={cx("text-[11.5px]", expired ? "text-warn" : "text-faint")}>
          {expired
            ? t("Der Schlüssel ist abgelaufen – das Handy zeigt „Link abgelaufen“. Leg einen neuen Schlüssel an und scanne den QR-Code noch einmal.", "The key has expired — the phone shows “Link abgelaufen”. Create a new key and scan the QR code again.")
            : t(`Schlüssel gilt bis ${expiryClock(expires, true)} (${untilLabel(expires, now, true)}). Eine geänderte Dauer gilt ab dem nächsten Schlüssel.`, `Key valid until ${expiryClock(expires)} (${untilLabel(expires, now)}). A changed lifetime applies to the next key.`)}
        </p>
      )}
      {info && (
        <div className="flex items-center gap-2 rounded border border-line bg-bg px-2 py-1.5">
          <code className="min-w-0 flex-1 truncate text-[12px]">{info.url}</code>
          <Button size="sm" onClick={() => setQr(qr === "own" ? null : "own")}><QrCode size={11} /> {qr === "own" ? t("QR-Code ausblenden", "Hide QR code") : t("QR-Code", "QR code")}</Button>
          <Button size="sm" onClick={() => copy(info.url, t("Link kopiert – schick ihn an dein Handy (z. B. per Mail an dich selbst)", "Link copied — send it to your phone (e.g. to yourself by mail)"))}><Copy size={11} /> {t("Link kopieren", "Copy link")}</Button>
        </div>
      )}
      {info && qr === "own" && <QrImage text={info.url} />}
      {__PRO__ && info && (
        <div className="space-y-2 border-t border-line pt-2">
          <div className="flex items-start gap-2">
            <span className="flex-1">
              {t("Ansichts-Link für Kollegen", "View-only link for colleagues")}
              <span className="block text-[11.5px] text-faint">{t("Das offene Board mit der Antwort der Leitstelle – keine Nachrichtenzeile, keine Agentenliste. Alles andere verweigert der Server für diesen Schlüssel; er läuft ab wie deiner.", "The open board with the operator's answer — no message line, no agent list. The server refuses everything else for this key; it expires like yours.")}</span>
            </span>
            {info.viewUrl && viewExpired && <Button size="sm" onClick={() => void makeView()}><Eye size={11} /> {t("Neuer Link", "New link")}</Button>}
            {info.viewUrl ? <Button size="sm" variant="ghost" onClick={() => void revokeView()}>{t("Widerrufen", "Revoke")}</Button> : <Button size="sm" onClick={() => void makeView()}><Eye size={11} /> {t("Ansichts-Link anlegen", "Create view-only link")}</Button>}
          </div>
          {info.viewUrl && (
            <div className="flex items-center gap-2 rounded border border-line bg-bg px-2 py-1.5">
              <code className="min-w-0 flex-1 truncate text-[12px]">{info.viewUrl}</code>
              <span className={cx("shrink-0 text-[11px]", viewExpired ? "text-warn" : "text-faint")}>{untilLabel(info.viewExpires ?? 0, now, !en)}</span>
              <Button size="sm" onClick={() => setQr(qr === "view" ? null : "view")}><QrCode size={11} /> {qr === "view" ? t("QR-Code ausblenden", "Hide QR code") : t("QR-Code", "QR code")}</Button>
              <Button size="sm" onClick={() => copy(info.viewUrl!, t("Ansichts-Link kopiert – er zeigt nur das Board", "View-only link copied — it shows only the board"))}><Copy size={11} /> {t("Link kopieren", "Copy link")}</Button>
            </div>
          )}
          {info.viewUrl && qr === "view" && <QrImage text={info.viewUrl} />}
        </div>
      )}
    </Card>
  );
}

/** The link as a QR code: the phone's camera opens it. Shown only on request (it carries the key). */
function QrImage({ text }: { text: string }) {
  const path = useMemo(() => { try { const m = qrEncode(text); return { d: qrPath(m), n: m.length + 8 }; } catch { return null; } }, [text]);
  const { t } = useT();
  if (!path) return <p className="text-[11.5px] text-faint">{t("Der Link ist zu lang für einen QR-Code – kopier ihn stattdessen.", "The link is too long for a QR code — copy it instead.")}</p>;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox={`0 0 ${path.n} ${path.n}`} width={176} height={176} shapeRendering="crispEdges" className="shrink-0 rounded" role="img" aria-label={t("QR-Code des Handy-Links", "QR code of the phone link")}>
        <rect width={path.n} height={path.n} fill="#fff" />
        <path d={path.d} fill="#000" />
      </svg>
      <p className="text-[11.5px] text-faint">{t("Halte die Handykamera darauf (gleiches WLAN). Wer diesen Code sieht, kann die Seite öffnen – blende ihn aus, bevor du deinen Bildschirm teilst, und nimm „Neuer Schlüssel“, falls er bekannt wurde.", "Point your phone's camera at it (same Wi-Fi). Anyone who sees this code can open the page — hide it before sharing your screen, and use “New key” if it leaked.")}</p>
    </div>
  );
}

/** Update from the source folder: pull, build, swap, restart. */
export function UpdateSettings() {
  const toast = useApp((s) => s.toast);
  const { t } = useT();
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [ready, setReady] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const check = async (fetch = false) => {
    setChecking(true);
    try {
      setInfo(await api.updateInfo(fetch));
    } finally {
      setChecking(false);
    }
  };
  useEffect(() => {
    void check(false);
    const offs = [
      listen<string>("update-progress", (e) => setLog((l) => [...l.slice(-200), e.payload])),
      listen<{ ok: boolean; exe?: string; error?: string }>("update-done", (e) => {
        void check(false);
        if (e.payload.ok && e.payload.exe) {
          setReady(e.payload.exe);
          toast(t("Neue Version gebaut – neu starten, um sie zu nutzen", "New version built — restart to use it"), "ok");
        } else {
          toast(`${t("Update gescheitert", "Update failed")}: ${e.payload.error ?? t("unbekannter Fehler", "unknown error")}`, "error");
        }
      }),
    ];
    return () => offs.forEach((p) => void p.then((f) => f()));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setLog([]);
    setReady(null);
    try {
      await api.updateStart(!!info?.remote);
      setInfo((i) => (i ? { ...i, building: true } : i));
    } catch (e) {
      toast(errMsg(e), "error");
    }
  };
  const apply = async () => {
    if (!ready) return;
    const running = Object.values(useApp.getState().sessions).filter((s) => s.runtime?.running).length;
    if (running && !(await confirmDialog({ title: t("Neu starten?", "Restart?"), text: t(`${running} Sitzung(en) laufen. Sie halten jetzt an und lassen sich nach dem Neustart fortsetzen.`, `${running} session(s) are running. They stop now and can be resumed after the restart.`), danger: true }))) return;
    await api.updateApply(ready).catch((e) => toast(errMsg(e), "error"));
  };
  // Without a source folder (any other PC) the card has no use: hide it completely
  if (!info?.repo) return null;
  const behind = (info.behind ?? 0) + (info.proBehind ?? 0);
  return (
    <Card className="space-y-2 p-3 text-[12.5px]">
      <SectionTitle right={<Button size="sm" variant="ghost" disabled={checking} onClick={() => void check(true)}><RefreshCw size={11} className={cx(checking && "animate-spin")} /> {t("Prüfen", "Check")}</Button>}>
        {t("Aus dem Quellordner aktualisieren", "Update from source")}
      </SectionTitle>
      {info.repo && (
        <>
          <dl className="grid grid-cols-[110px_1fr] gap-y-0.5 text-[11.5px]">
            <dt className="text-faint">{t("Quelle", "Source")}</dt><dd className="truncate font-mono" title={info.repo}>{info.repo}</dd>
            <dt className="text-faint">Version</dt><dd className="truncate">{info.branch} · {info.head}</dd>
            <dt className="text-faint">{t("Ausgabe", "Edition")}</dt>
            <dd>{info.edition === "pro" ? t("Pro – baut wieder Pro (mit pro/)", "Pro — builds Pro again (with pro/)") : t("frei", "free")}</dd>
            <dt className="text-faint">{t("Gegenstelle", "Remote")}</dt>
            <dd>{info.remote ? (behind ? <span className="text-accent">{t(`${behind} neue(r) Commit(s) verfügbar`, `${behind} new commit(s) available`)}</span> : t("aktuell", "up to date")) : t("keine (lokales Repository – baut den jetzigen Stand)", "none (local repository — builds the current state)")}</dd>
            {info.dirty && <><dt className="text-faint">{t("Hinweis", "Note")}</dt><dd className="text-warn">{t("nicht committete Änderungen in der Quelle werden mitgebaut", "uncommitted changes in the source are built too")}</dd></>}
            {info.blocked && (
              <>
                <dt className="text-faint">{t("Geht nicht", "Not possible")}</dt>
                <dd className="text-err" data-update-blocked={info.blocked}>
                  {info.blocked === "no-pro-source"
                    ? t("Der Pro-Quellcode (pro/) fehlt im Quellordner – ein Update würde die freie Ausgabe bauen.", "The Pro source (pro/) is missing in the source folder — an update would build the free edition.")
                    : t("Dieser Pro-Build kennt seine Lizenzadresse nicht – einmal mit scripts/install-local.ps1 installieren.", "This Pro build does not know its licence address — install it once with scripts/install-local.ps1.")}
                </dd>
              </>
            )}
          </dl>
          <p className="text-[11.5px] text-faint">{t("Deine Chats und Daten bleiben: Sie liegen getrennt in ~/.ai-cockpit. Vor dem Neustart wird die Datenbank gesichert, die alte Version bleibt als Rückweg daneben.", "Your chats and data stay: they live apart in ~/.ai-cockpit. Before the restart the database is copied, and the old version stays beside the new one as the way back.")}</p>
          <div className="flex gap-2">
            <Button variant="primary" disabled={info.building || !!info.blocked} onClick={() => void start()}>
              <Download size={12} /> {info.building ? t("Baue …", "Building…") : info.remote ? t("Holen, bauen & installieren", "Pull, build & install") : t("Bauen & installieren", "Build & install")}
            </Button>
            {ready && <Button variant="primary" onClick={() => void apply()}><Play size={12} /> {t("Mit der neuen Version neu starten", "Restart with the new version")}</Button>}
          </div>
          {log.length > 0 && <pre className="max-h-40 overflow-auto rounded border border-line bg-term p-2 font-mono text-[11px] text-muted">{log.join("\n")}</pre>}
        </>
      )}
    </Card>
  );
}

/** Updates from GitHub (AL.12): the version, look now, look on its own. */
export function ReleaseSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const { t } = useT();
  const r = useRelease();
  useEffect(() => { if (!r.current) void getVersion().then((v) => useRelease.setState({ current: v })).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Card className="space-y-2 p-3 text-[12.5px]">
      <SectionTitle right={<Button size="sm" variant="ghost" disabled={r.phase === "checking" || r.phase === "fetching"} onClick={() => void checkRelease(false)}><RefreshCw size={11} className={cx(r.phase === "checking" && "animate-spin")} /> {t("Jetzt suchen", "Check now")}</Button>}>
        {t("Updates", "Updates")}
      </SectionTitle>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>{t("Diese Version", "This version")}: <b>{r.current ?? "…"}</b></span>
        {r.update ? (
          <span className="flex items-center gap-2">
            <span className="text-accent">{t(`Neu: ${r.update.version}`, `New: ${r.update.version}`)}</span>
            <Button size="sm" variant="primary" disabled={r.phase === "fetching"} onClick={() => void installRelease()}>{r.phase === "fetching" ? t("Lädt …", "Fetching…") : t("Jetzt neu starten", "Restart now")}</Button>
          </span>
        ) : r.checkedAt && r.phase !== "error" ? (
          <span className="text-faint">{t("aktuell", "up to date")}</span>
        ) : null}
        {r.phase === "error" && <span className="text-warn" title={r.error ?? undefined}>{t("Keine Verbindung zu GitHub oder noch keine signierte Version", "No connection to GitHub or no signed version yet")}</span>}
      </div>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.autoUpdate !== false} onChange={(e) => void put("autoUpdate", e.target.checked)} />
        {t("Von selbst nach neuen Versionen suchen (nach dem Start und alle 6 Stunden)", "Look for new versions on its own (after the start and every 6 hours)")}
      </label>
    </Card>
  );
}

/** Approvals as cards (plan 1.8): on / off, how long a request waits, the rules kept per room. */
export function ApprovalSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const { t } = useT();
  const [rules, setRules] = useState<Record<string, string[]>>({});
  const load = () => void api.approvalRulesAll().then(setRules).catch(() => {});
  useEffect(load, []);
  const wait = Number(settings.approvalWaitMin ?? 10) || 10;
  const rooms = Object.entries(rules).filter(([, l]) => l.length);
  return (
    <Card className="space-y-2 p-3 text-[12.5px]">
      <SectionTitle>{t("Freigaben", "Approvals")}</SectionTitle>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.approvalCards !== false} onChange={(e) => void put("approvalCards", e.target.checked)} />
        {t("Fragen der Agenten als Karte zeigen (J / N, Stimme, Handy) – gilt ab dem nächsten Start einer Sitzung", "Show the agents' questions as cards (Y / N, voice, phone) – from a session's next start")}
      </label>
      <label className="flex items-center gap-2">
        {t("Ohne Antwort ablehnen nach", "Refuse without an answer after")}
        <Select value={String(wait)} onChange={(e) => void put("approvalWaitMin", Number(e.target.value))}>
          {[2, 5, 10, 20, 30, 60].map((m) => <option key={m} value={m}>{m} min</option>)}
        </Select>
      </label>
      <div>
        <div className="text-muted">{t("Immer erlaubt (je Raum)", "Always allowed (per room)")}</div>
        {rooms.length === 0 && <div className="text-faint">{t("Noch nichts – „Immer in diesem Raum“ auf einer Karte merkt es sich hier.", "Nothing yet – „Always in this room“ on a card keeps it here.")}</div>}
        {rooms.map(([room, list]) => (
          <div key={room} className="mt-1">
            <div className="truncate font-mono text-[11.5px] text-faint" title={room}>{room}</div>
            <div className="flex flex-wrap gap-1">
              {list.map((r) => (
                <button key={r} className="rounded-full border border-line px-2 py-0.5 hover:border-err/60 hover:text-err" title={t("Vergessen", "Forget")} onClick={() => void api.approvalForget(room, r).then(load)}>{r} ×</button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Light / dark theme. */
export function AppearanceSettings({ settings, put }: { settings: Record<string, unknown>; put: Put }) {
  const { t } = useT();
  return (
    <Card className="space-y-2 p-3 text-[12.5px]">
      <SectionTitle>{t("Aussehen", "Appearance")}</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t("Farbschema", "Theme")}>
          <Select value={(settings.theme as string) || "dark"} onChange={(e) => void put("theme", e.target.value)}>
            <option value="dark">{t("Dunkel", "Dark")}</option>
            <option value="light">{t("Hell", "Light")}</option>
            <option value="system">{t("Wie Windows", "Like Windows")}</option>
          </Select>
        </Field>
        <Field label={t("Sprache der Oberfläche", "Interface language")}>
          <Select value={(settings.uiLanguage as string) || "auto"} onChange={(e) => void put("uiLanguage", e.target.value)}>
            <option value="auto">{systemLanguage() === "en" ? "Like Windows (English)" : "Wie Windows (Deutsch)"}</option>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <p className="col-span-2 self-end text-[11.5px] text-faint">{t("Terminal-Schrift pro Fenster: Strg + Mausrad über einem Terminal. Die Größe merkt sich jede Sitzung.", "Terminal font per pane: Ctrl + mouse wheel over a terminal. The size is remembered per session.")}</p>
      </div>
    </Card>
  );
}
