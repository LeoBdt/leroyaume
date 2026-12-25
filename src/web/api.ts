import type { Activity } from "../core/audit";
import type { Member, MemberChange } from "../core/members";
import type { RefusalCode } from "../core/refusal";

export type { Activity, Member, MemberChange };

/** Ce que l'on voit d'un autre membre quand on ne gère pas les droits. */
export type MemberSummary = Omit<Member, "overrides" | "permissions" | "projectLimit" | "suspendedBy" | "revision"> &
  Partial<Member>;

export interface Me {
  member: Member;
  csrfToken: string;
}

const MESSAGES: Partial<Record<RefusalCode | string, string>> = {
  forbidden: "Tu n'as pas le droit de faire ça.",
  founder_protected: "Les droits d'un fondateur ne se modifient pas.",
  own_rights: "Tu ne peux pas modifier tes propres droits.",
  outranked: "Cette personne a des droits que tu n'as pas : tu ne peux pas agir sur son compte.",
  cannot_grant: "Tu ne peux pas donner un droit que tu n'as pas.",
  conflict: "Cette fiche vient d'être modifiée par quelqu'un d'autre. Recharge la page, puis recommence.",
  too_many: "Trop de modifications d'affilée. Attends une minute.",
  not_found: "Cette personne est introuvable.",
  csrf_refused: "Ta session a changé. Recharge la page.",
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    code: string,
  ) {
    super(MESSAGES[code] ?? "Le site ne répond pas comme prévu. Réessaie dans un instant.");
  }
}

let csrfToken = "";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "network");
  }
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new ApiError(response.status, body.error ?? "");
  return body;
}

const send = <T>(method: string, path: string, body?: unknown) =>
  request<T>(path, {
    method,
    headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

export async function fetchMe(): Promise<Me | null> {
  try {
    const me = await request<Me>("/api/me");
    csrfToken = me.csrfToken;
    return me;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export const fetchMembers = () => request<{ members: MemberSummary[] }>("/api/members").then((body) => body.members);
export function fetchActivity(filter: { outcome?: string; before?: number }) {
  const query = new URLSearchParams();
  if (filter.outcome) query.set("outcome", filter.outcome);
  if (filter.before) query.set("before", String(filter.before));
  return request<{ activity: Activity[] }>(`/api/activity?${query}`).then((body) => body.activity);
}
export const logout = () => send("POST", "/api/auth/logout");
export const updateMember = (id: string, change: MemberChange) =>
  send<{ member: MemberSummary }>("PATCH", `/api/members/${id}`, change).then((body) => body.member);
