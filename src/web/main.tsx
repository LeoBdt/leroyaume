import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { environmentNotice, markIcons } from "./environment";
import { applyTheme } from "./theme";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource-variable/pixelify-sans";
import "./styles.css";

applyTheme();
const notice = environmentNotice(location.hostname);
if (notice) markIcons();
const root = document.getElementById("app");
if (!root) throw new Error("Élément #app introuvable");
createRoot(root).render(
  <StrictMode>
    {notice && (
      <aside className="environment" aria-label="Environnement">
        <strong>{notice.name}</strong>
        <span>{notice.text}</span>
      </aside>
    )}
    <App />
  </StrictMode>,
);
