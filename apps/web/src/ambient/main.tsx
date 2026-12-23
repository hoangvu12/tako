// The page of the notch island and the bot dock (apps/desktop/ambient-main.mjs) and of the bar for pointing
// (apps/desktop/point/main.mjs): its own small entry, never the app. Anywhere but those windows this address is the app.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { Dock } from "./Dock";
import { Island } from "./Island";
import { Point } from "./point/Point";
import { watchStaleChunks } from "../lib/stale-chunks";
import "@fontsource-variable/geist";
import "./ambient-page.css";
import "./ambient.css";
import "./point/point.css";

const bridge = window.ambient, point = window.point;
const surface = point ? <Point bridge={point} /> : bridge?.surface === "island" ? <Island bridge={bridge} /> : bridge?.surface ? <Dock bridge={bridge} /> : null;
if (surface) {
  watchStaleChunks();
  document.documentElement.dataset.surface = point ? "point" : bridge?.surface;
  document.documentElement.classList.add("amb-root");
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <MotionConfig reducedMotion="user">{surface}</MotionConfig>
    </StrictMode>,
  );
} else {
  location.replace("/");
}
