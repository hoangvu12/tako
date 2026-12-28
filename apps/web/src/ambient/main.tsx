import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "motion/react";
import { Dock } from "./dock/Dock";
import { Island } from "./island/Island";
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
