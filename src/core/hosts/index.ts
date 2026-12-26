import type { HostModule } from "./contract";
import { railway } from "./railway";

/** Ajouter un hébergeur, c'est ajouter son module ici. */
export const HOST_MODULES = { railway } satisfies Record<string, HostModule>;

export type HostId = keyof typeof HOST_MODULES;
export const HOST_IDS = Object.keys(HOST_MODULES) as HostId[];

export const isHostId = (value: unknown): value is HostId => HOST_IDS.includes(value as HostId);
