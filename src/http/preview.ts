/**
 * Aperçu affiché quand on colle un lien du site dans Discord ou ailleurs. Les balises sont dans `index.html`,
 * écrites pour la production. Seules les pages publiques listées ici ont leur propre texte : toute autre adresse
 * garde l'aperçu général, sans chercher si elle existe, pour ne rien révéler d'un projet.
 */

const PRODUCTION = "leroyaume.fun";
const PREPROD = "preprod.leroyaume.fun";

const PUBLIC_PAGES = new Map([
  [
    "/confidentialite",
    {
      title: "Confidentialité · Le Royaume",
      description: "Ce que le site garde sur toi, qui peut le voir et comment le faire supprimer.",
    },
  ],
]);

/** Certains navigateurs demandent cette adresse sans lire la page. Sans image, ils retiennent que le site n'a pas d'icône. */
export function iconRequest(request: Request, environment: string): Request {
  const url = new URL(request.url);
  if (url.pathname !== "/favicon.ico") return request;
  url.pathname = environment === "production" ? "/icon.png" : "/icon-preprod.png";
  return new Request(url, request);
}

export function withPreview(response: Response, pathname: string, environment: string): Response {
  if (!response.headers.get("Content-Type")?.startsWith("text/html")) return response;
  const page = PUBLIC_PAGES.get(pathname);
  const production = environment === "production";
  if (production && !page) return response;

  const host = production ? PRODUCTION : PREPROD;
  const rewriter = new HTMLRewriter();
  const content = (selector: string, value: string): void => {
    rewriter.on(selector, { element: (meta) => void meta.setAttribute("content", value) });
  };
  if (page) {
    rewriter.on("title", { element: (title) => void title.setInnerContent(page.title) });
    content('meta[property="og:title"]', page.title);
    content('meta[name="description"], meta[property="og:description"]', page.description);
    content('meta[property="og:url"]', `https://${host}${pathname}`);
  } else {
    content('meta[property="og:url"]', `https://${host}/`);
  }
  // Rouge partout ailleurs que sur le vrai site, comme le logo et l'icône de l'onglet.
  if (!production) {
    rewriter.on("link[href^='/icon.'], link[href^='/manifest.']", {
      element: (link) =>
        void link.setAttribute(
          "href",
          (link.getAttribute("href") ?? "").replace(/^\/(icon|manifest)\./, "/$1-preprod."),
        ),
    });
    content('meta[name="theme-color"]', "#bf3529");
    content('meta[property="og:site_name"]', host);
    content('meta[property="og:image"]', `https://${host}/card-preprod.png`);
  }
  return rewriter.transform(response);
}
