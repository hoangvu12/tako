import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ChromeRail } from "./components/organisms/app-frame/ChromeRail";
import { PageBoundary } from "./components/organisms/app-frame/PageBoundary";
import { applyFont, readFont } from "./lib/fonts";
import { watchFocusNav } from "./lib/focus-nav";
import { loadPageLanguage } from "./lib/language-preference";
import { applySkinChoice, readSkinChoice } from "./lib/skins";
import { watchStaleChunks } from "./lib/stale-chunks";
import "./font-faces.css";
import "./styles.css";

watchFocusNav();
watchStaleChunks();

if (window.takoDesktop?.rail?.expand) {
  applySkinChoice(readSkinChoice());
  applyFont(readFont());
  document.documentElement.style.background = document.body.style.background = "transparent";
  void loadPageLanguage().then(() => {
    createRoot(document.getElementById("root")!).render(<StrictMode><PageBoundary><ChromeRail /></PageBoundary></StrictMode>);
  });
} else {
  location.replace(`/${location.search}${location.hash}`);
}
