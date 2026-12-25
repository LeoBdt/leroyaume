/** Protections communes à toutes les réponses et à toutes les requêtes. Voir AGENTS.md, section Sécurité. */

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const CSP_BASE = ["base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'"];

// Rien d'extérieur n'est chargé : scripts, styles, polices et images viennent du site lui-même.
const CSP = ["default-src 'self'", ...CSP_BASE].join("; ");

// Une image SVG peut contenir du code. Ouverte seule, elle n'a droit à rien d'autre que son dessin.
const CSP_IMAGE = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

// Sur ta machine seulement : le serveur de développement injecte des scripts et des styles dans la
// page pour le rechargement à chaud. Cette politique n'est jamais servie en préproduction ni en production.
const CSP_DEVELOPMENT = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' ws:",
  ...CSP_BASE,
].join("; ");

const SECURITY_HEADERS: Record<string, string> = {
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  // Le site reste hors des moteurs de recherche. Un robots.txt qui interdit tout empêcherait de lire cette consigne.
  "X-Robots-Tag": "noindex",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

export const isSafeMethod = (method: string): boolean => SAFE_METHODS.has(method);

/**
 * Une requête qui modifie quelque chose doit venir de notre propre origine. Les projets des membres
 * sont sur des sous-domaines du même domaine : sans ce contrôle, l'un d'eux pourrait agir au nom d'un
 * membre connecté.
 */
export function isAllowedOrigin(request: Request): boolean {
  if (isSafeMethod(request.method)) return true;
  const origin = request.headers.get("Origin");
  return origin !== null && origin === new URL(request.url).origin;
}

export function withSecurityHeaders(response: Response, environment: string): Response {
  const secured = new Response(response.body, response);
  const image = secured.headers.get("Content-Type")?.startsWith("image/");
  const page = environment === "development" ? CSP_DEVELOPMENT : CSP;
  secured.headers.set("Content-Security-Policy", image ? CSP_IMAGE : page);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) secured.headers.set(name, value);
  return secured;
}

/**
 * Renvoie vers la même adresse en HTTPS si la requête est arrivée en clair, sinon `null`.
 * Sur ta machine, le site reste accessible en HTTP.
 */
export function redirectToHttps(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.protocol !== "http:" || url.hostname === "localhost" || url.hostname === "127.0.0.1") return null;
  url.protocol = "https:";
  return new Response(null, { status: 308, headers: { Location: url.toString() } });
}
