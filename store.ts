// Allowlist store for dashboard viewers (which non-owner people may read the dashboard's live data). Owners are
// always allowed separately; stored rows are non-owner people the owner explicitly granted. All API is Pi Roam v1.

import {
	arr,
	bool,
	type Ctx,
	type FacetHost,
	type Implementation,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
} from "@earendil-works/pi-roam/v1";
import { updateDashboardPlugin } from "./plugin.ts";

export const Viewers = updateDashboardPlugin.table("viewers", {
	version: 1,
	columns: { person: PersonId },
	key: ["person"],
});

/** People the owner has ever toggled on the allowlist (kept after revoke so the panel can still re-add them). */
export const KnownPeople = updateDashboardPlugin.table("known-people", {
	version: 1,
	columns: { person: PersonId },
	key: ["person"],
});

type EmptyArgs = Record<string, never>;

export const AllowlistStore = updateDashboardPlugin.local("allowlist-store", {
	version: 1,
	params: {},
	members: {
		values: queries(obj({ person: PersonId }), { all: obj({}) }),
		set: method(obj({ person: PersonId, allowed: bool() })),
	},
});

export const KnownPeopleStore = updateDashboardPlugin.local("known-people-store", {
	version: 1,
	params: {},
	members: {
		values: queries(obj({ person: PersonId }), { all: obj({}) }),
		remember: method(obj({ persons: arr(PersonId) })),
	},
});

export function serveAllowlistStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(KnownPeopleStore, (_params, self) => {
		const known = self.table(KnownPeople);
		return {
			values: self.queries(
				known,
				{ reads: ["person"], map: ({ person }) => ({ person }) },
				{ all: (_args: EmptyArgs) => query(KnownPeople) },
			),
			remember: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					for (const person of persons) tx.put(known, { person });
					return null;
				}, ctx),
		};
	});
	host.serve(AllowlistStore, (_params, self) => {
		const rows = self.table(Viewers);
		const impl: Implementation<typeof AllowlistStore, Ctx<PiRoamPrincipal>> = {
			values: self.queries(
				rows,
				{ reads: ["person"], map: ({ person }) => ({ person }) },
				{ all: (_args: EmptyArgs) => query(Viewers) },
			),
			set: ({ person, allowed }, ctx) =>
				self.tx(async (tx) => {
					if (allowed) tx.put(rows, { person });
					else tx.delete(rows, { person });
					return null;
				}, ctx),
		};
		return impl;
	});
}
