import React from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Hud } from "./components/Hud";
import { ChatBar } from "./components/ChatBar";
import { PresenterWindow } from "@pro/PresenterWindow";
import { LensWindow } from "@pro/LensWindow";
import { LookWindow } from "@pro/LookWindow";
import "./index.css";
import { setSystemLanguage } from "./lib/uiLang";

// The same bundle serves the main window, the heads-up notification window (#hud), the quick-chat
// bar (#bar) and the presenter view (#presenter, Pro), and a lens on the second screen (#lens, Pro).
const hud = window.location.hash === "#hud";
const presenter = window.location.hash === "#presenter";
const lens = window.location.hash === "#lens";
// the frame over the screen: „schau mal“ (Pro)
const look = window.location.hash === "#look";
// the quick-chat bar over every program (#bar, chatbar.rs)
const bar = window.location.hash === "#bar";
if (hud || bar) document.documentElement.classList.add("hud");
// the interface speaks Windows' language unless set otherwise (AL.9)
setSystemLanguage(navigator.language);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{hud ? <Hud /> : bar ? <ChatBar /> : presenter ? <PresenterWindow /> : lens ? <LensWindow /> : look ? <LookWindow /> : <ErrorBoundary where="app"><App /></ErrorBoundary>}</React.StrictMode>,
);
