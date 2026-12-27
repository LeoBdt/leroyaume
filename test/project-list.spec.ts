import { describe, expect, it } from "vitest";
import type { accessOf, Kind } from "../src/core/project-rules";
import type { Project } from "../src/web/api";
import { type Filters, NO_FILTER, type Sort, selectProjects } from "../src/web/project-list";

const service = (kind: Kind = "site", subdomain: string | null = null) => ({
  id: kind,
  name: kind,
  kind,
  subdomain,
  status: null,
  url: null,
});
const project = (change: Partial<Project>): Project => ({
  id: "0000000000000001",
  name: "Projet",
  description: "",
  icon: null,
  services: [service()],
  private: false,
  ownerId: "1",
  ownerName: "Tom",
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  role: null,
  access: {} as ReturnType<typeof accessOf>,
  host: null,
  ...change,
});

const PROJECTS = [
  project({ name: "Gazette", services: [service("site", "journal")], updatedAt: 1, role: "gerant" }),
  project({ name: "Héraut", services: [service("bot"), service("api", "cor")], ownerName: "Maëlle", updatedAt: 3 }),
  project({ name: "Écho", services: [service("api")], repository: "royaume/voix", updatedAt: 2 }),
  project({ name: "Ancien", updatedAt: 9, deletedAt: 5, role: "proprietaire" }),
];
const names = (change: Partial<Filters> = {}, sort: Sort = "recent") =>
  selectProjects(PROJECTS, { ...NO_FILTER, ...change }, sort).map(({ name }) => name);

describe("liste des projets", () => {
  it("montre les plus récents d'abord, sans la corbeille", () => {
    expect(names()).toEqual(["Héraut", "Écho", "Gazette"]);
  });

  it("trie par nom sans se tromper sur les accents", () => {
    expect(names({}, "name")).toEqual(["Écho", "Gazette", "Héraut"]);
  });

  it("cherche dans le nom, l'adresse, le dépôt et le membre, sans accents ni majuscules", () => {
    expect(names({ query: " HERAUT " })).toEqual(["Héraut"]);
    expect(names({ query: "journal.leroyaume" })).toEqual(["Gazette"]);
    expect(names({ query: "cor.leroyaume" })).toEqual(["Héraut"]);
    expect(names({ query: "voix" })).toEqual(["Écho"]);
    expect(names({ query: "maelle" })).toEqual(["Héraut"]);
    expect(names({ query: "undefined" })).toEqual([]);
  });

  it("filtre par type, équipe, état, hébergeur et corbeille", () => {
    expect(names({ kind: "bot" })).toEqual(["Héraut"]);
    expect(names({ kind: "api" })).toEqual(["Héraut", "Écho"]);
    expect(names({ state: "mine" })).toEqual(["Gazette"]);
    expect(names({ state: "never" })).toHaveLength(3);
    expect(names({ state: "ok" })).toEqual([]);
    expect(names({ provider: "railway" })).toEqual([]);
    expect(names({ state: "trash" })).toEqual(["Ancien"]);
  });
});
