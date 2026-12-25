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
  return (
    <main className="login">
      <div className="login-art">
        <Logo bare />
      </div>
      <div className="login-form">
        <div>
          <h1>Le Royaume</h1>
          <p className="lead">Les projets du serveur, leurs déploiements et leurs adresses, au même endroit.</p>
          {error && (
            <p className="banner bad" role="alert">
              {error}
            </p>
          )}
          <a className="btn discord lg block" href="/api/auth/login">
            Continuer avec Discord
          </a>
          <p className="hint">
            Réservé aux membres du serveur. Nous lisons ton pseudo et ta présence sur le serveur, rien d'autre.
          </p>
        </div>
      </div>
    </main>
  );
}
