import { toBase64Url } from "./sessions";

/**
 * Chiffre ce que le site doit pouvoir relire, comme l'accès à un compte d'hébergeur. La clé reste dans le coffre.
 * `place` dit où la valeur est rangée : copiée sur une autre ligne de la base, elle ne s'ouvre plus.
 */

const VERSION = "v1";

const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));

async function importKey(secret: string): Promise<CryptoKey> {
  const bytes = fromBase64(secret);
  if (bytes.length !== 32) throw new Error("seal_key_size");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const options = (iv: Uint8Array<ArrayBuffer>, place: string) => ({
  name: "AES-GCM",
  iv,
  additionalData: new TextEncoder().encode(place),
});

export async function seal(secret: string, place: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    options(iv, place),
    await importKey(secret),
    new TextEncoder().encode(value),
  );
  return [VERSION, toBase64Url(iv), toBase64Url(new Uint8Array(sealed))].join(".");
}

export async function unseal(secret: string, place: string, stored: string): Promise<string> {
  const [version, iv, sealed] = stored.split(".");
  if (version !== VERSION || !iv || !sealed) throw new Error("seal_shape");
  const opened = await crypto.subtle.decrypt(
    options(fromBase64(iv), place),
    await importKey(secret),
    fromBase64(sealed),
  );
  return new TextDecoder().decode(opened);
}
