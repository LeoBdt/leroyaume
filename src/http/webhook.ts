import { advance, noteNotice, parseNotice } from "../core/pushes";
import { founders } from "./auth";
import { githubKey } from "./github";
import { hostAccess } from "./hosts";

/**
 * Annonces de GitHub. C'est la seule route qui change quelque chose sans session ni en-tête `Origin` : GitHub n'en a pas.
 * Sa signature en tient lieu. Une annonce ne fait que désigner un dépôt à relire, elle ne décide de rien.
 */

/** Une annonce de push contient jusqu'à 2 048 commits. */
const MAX_NOTICE = 5_000_000;

async function isSigned(secret: string, signature: string, body: ArrayBuffer): Promise<boolean> {
  const hex = signature.match(/^sha256=([0-9a-f]{64})$/)?.[1];
  if (!hex) return false;
  const encoded = new TextEncoder().encode(secret);
  const key = await crypto.subtle.importKey("raw", encoded, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  // La comparaison de `verify` prend toujours le même temps.
  return crypto.subtle.verify(
    "HMAC",
    key,
    Uint8Array.from(hex.match(/../g) ?? [], (byte) => parseInt(byte, 16)),
    body,
  );
}

/** La réponse ne dit jamais si le site connaît ce dépôt. */
export async function receiveNotice(request: Request, env: Env, later: (work: Promise<unknown>) => void) {
  const answer = (status: number) => new Response(null, { status });
  const secret = env.GITHUB_WEBHOOK_SECRET;
  if (!secret) return answer(503);
  const signature = request.headers.get("X-Hub-Signature-256");
  if (!signature) return answer(401);
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_NOTICE) return answer(413);
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX_NOTICE) return answer(413);
  if (!(await isSigned(secret, signature, body))) return answer(401);

  let read: unknown;
  try {
    read = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return answer(400);
  }
  const notice = parseNotice(request.headers.get("X-GitHub-Event"), read);
  if (!notice) return answer(204);
  const projects = await noteNotice(env.DB, notice);
  // GitHub n'attend pas : le travail continue après la réponse, et la tâche de chaque minute rattrape le reste.
  later(
    (async () => {
      for (const id of projects) await advance(env.DB, githubKey(env), hostAccess(env), founders(env), id);
    })().catch((error) => console.error("push_failed", error instanceof Error ? error.name : "unknown")),
  );
  return answer(202);
}
