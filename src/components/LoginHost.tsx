import { useCallback } from "react";
import { useApp } from "../store";
import { openLogin, useLoginOpen } from "../lib/loginOpen";
import { LoginDialog } from "./LoginDialog";

/** The login dialog a card asked for (loginOpen.ts), over whatever page is open. */
export function LoginHost() {
  const id = useLoginOpen((s) => s.accountId);
  const account = useApp((s) => s.accounts.find((a) => a.id === id));
  const close = useCallback(() => openLogin(null), []);
  return account ? <LoginDialog key={account.id} account={account} onClose={close} /> : null;
}
