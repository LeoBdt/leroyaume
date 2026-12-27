export type RefusalCode =
  | "invalid"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "founder_protected"
  | "own_rights"
  | "outranked"
  | "cannot_grant"
  | "owner_protected"
  | "limit_reached"
  | "subdomain_taken"
  | "subdomain_reserved"
  | "service_name_taken"
  | "service_limit"
  | "last_service"
  | "repository_unavailable"
  | "github_unavailable"
  | "github_reconnect"
  | "host_unavailable"
  | "host_missing"
  | "host_relink"
  | "host_down"
  | "host_busy"
  | "host_refused"
  | "host_gone"
  | "host_repository"
  | "host_running"
  | "not_running"
  | "no_host"
  | "no_repository"
  | "deploying"
  | "conflict"
  | "too_many";

/** Demande refusée par une règle du site. Chaque façade traduit le code dans son propre langage. */
export class Refusal extends Error {
  constructor(readonly code: RefusalCode) {
    super(code);
    this.name = "Refusal";
  }
}
