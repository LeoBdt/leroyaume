import { useEffect } from "react";
import { Link } from "./router";
import { Logo } from "./ui";

/** Page publique. Elle décrit ce que fait le code : toute nouvelle donnée gardée s'y ajoute. */
const FACTS: [string, string][] = [
  ["Mot de passe", "Jamais demandé. La connexion se fait sur discord.com."],
  ["Reçu de Discord", "Ton identifiant, ton pseudo, ton nom affiché, ta photo et ta présence sur le serveur."],
  [
    "Reçu de GitHub, si tu le relies",
    "Ton identifiant, ton pseudo et la liste des dépôts choisis. L'accès est rendu aussitôt la liste lue. À chaque push sur un projet, GitHub prévient le site, qui garde l'identifiant et le titre du commit déployé.",
  ],
  [
    "Reçu de ton hébergeur, si tu le relies",
    "Ton identifiant, ton nom, ton adresse e-mail et un accès aux espaces que tu choisis. L'adresse e-mail n'est pas gardée : elle est relue chez lui quand tu lui ouvres un dépôt, et ne va qu'à lui. L'accès est gardé chiffré, jusqu'à ce que tu le délies.",
  ],
  [
    "Gardé par le site",
    "Ton identifiant, tes noms, l'adresse de ta photo Discord, tes droits, tes dates de connexion, ta liste de dépôts GitHub, tes comptes d'hébergeur, tes projets, leurs déploiements et le journal de tes actions. Les lignes écrites par tes programmes sont lues chez l'hébergeur, jamais gardées. La valeur d'une variable lui est remise aussitôt : seul son nom reste, dans le journal.",
  ],
  [
    "Visible par",
    "Les membres pour tes noms, ta photo, ton rôle et tes dates de connexion. Les responsables du site pour le reste.",
  ],
  ["Cookies", "Un pour la connexion, un pour ta session de 24 heures. Ni publicité, ni mesure d'audience."],
  ["Hébergement", "Cloudflare, qui traite ton adresse IP pour servir et protéger le site."],
  ["Accès et suppression", "Demande à un fondateur, sur le serveur Discord."],
];

export function Privacy() {
  useEffect(() => {
    document.title = "Confidentialité · Le Royaume";
  }, []);
  return (
    <main className="public">
      <Link className="brand" href="/">
        <Logo />
        Le Royaume
      </Link>
      <h1>Confidentialité</h1>
      <dl className="card facts">
        {FACTS.map(([term, detail]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      <Link className="btn" href="/">
        Retour
      </Link>
    </main>
  );
}
