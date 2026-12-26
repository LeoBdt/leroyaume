/** Cookies du site. Le préfixe `__Host-` empêche le sous-domaine d'un projet d'en poser un à notre place. */

export const SESSION_COOKIE = "__Host-session";
export const LOGIN_COOKIE = "__Host-login";
export const GITHUB_COOKIE = "__Host-github";
export const HOST_COOKIE = "__Host-hebergeur";

export function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator > 0 && part.slice(0, separator).trim() === name) return part.slice(separator + 1).trim() || null;
  }
  return null;
}

export const setCookie = (name: string, value: string, seconds: number): string =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;

export const clearCookie = (name: string): string => setCookie(name, "", 0);
