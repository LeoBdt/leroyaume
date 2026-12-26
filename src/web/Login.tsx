import { useEffect } from "react";
import { Link } from "./router";
import { Logo } from "./ui";

const ERRORS: Record<string, string> = {
  "hors-serveur": "Ton compte Discord n'est pas sur le serveur du Royaume. Rejoins-le, puis réessaie.",
  suspendu: "Ton accès au site est suspendu. Vois ça avec un admin du serveur.",
  annulee: "Tu as annulé la connexion.",
  expiree: "La demande de connexion a expiré. Réessaie.",
  trop: "Trop de tentatives de connexion. Attends une minute, puis réessaie.",
  discord: "Discord n'a pas répondu comme prévu. Réessaie dans un instant.",
};

export function Login() {
  const error = ERRORS[new URLSearchParams(location.search).get("erreur") ?? ""];
  useEffect(() => {
    document.title = "Le Royaume";
  }, []);
  return (
    <main className="login">
      <div className="login-art">
        <Logo bare />
      </div>
      <div className="login-form">
        <div>
          <h1>Le Royaume</h1>
          <p className="lead">
            Le site du serveur Discord Le Royaume : les projets des membres, leurs déploiements et leurs adresses.
          </p>
          {error && (
            <p className="banner bad" role="alert">
              {error}
            </p>
          )}
          <a className="btn gold lg block" href="/api/auth/login">
            Se connecter avec Discord
          </a>
          <p className="hint">
            Réservé aux membres du serveur. <Link href="/confidentialite">Confidentialité</Link>
          </p>
          <p className="hint">Site indépendant, non affilié à Discord.</p>
        </div>
      </div>
    </main>
  );
}
