/** Thème clair ou sombre : celui du système, sauf choix explicite gardé dans le navigateur. */

type Theme = "light" | "dark";
const KEY = "theme";

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null; // stockage bloqué par le navigateur
  }
}

export const currentTheme = (): Theme =>
  stored() ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export function applyTheme(theme = currentTheme()): void {
  document.documentElement.dataset.theme = theme;
  // La couleur écrite dans la page est celle de l'aperçu de lien. Ici, la barre du navigateur suit le fond.
  const background = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", background);
}

export function toggleTheme(): Theme {
  const next = currentTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Le choix vaudra pour cette page seulement.
  }
  applyTheme(next);
  return next;
}
