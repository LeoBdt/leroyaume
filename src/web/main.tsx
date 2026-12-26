import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { watchVersion } from "./freshness";
import { applyTheme } from "./theme";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/pixelify-sans";
import "./styles.css";

applyTheme();
watchVersion();
const root = document.getElementById("app");
if (!root) throw new Error("Élément #app introuvable");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
