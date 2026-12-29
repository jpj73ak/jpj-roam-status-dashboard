// Server facet of `ops.update-dashboard`: serves the live dashboard snapshot to allowed people (the owner and
// people on the owner's allowlist), and owner-only allowlist tools. Read-only on the machine.

import { allow, constant, defineFacet, deny, type PersonId, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	callerKey,
	OwnerAccess,
	People,
	RolePersons,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { collectSnapshot, emptySnapshot } from "./collect.ts";
import { DashboardItemKind, type DashboardSnapshot, OwnerTools, UpdateDashboard } from "./contract.ts";
import { AllowlistStore, KnownPeopleStore, serveAllowlistStore } from "./store.ts";

const DENIED = deny("dashboard: you do not have access to view this dashboard");

export default defineFacet((host) => {
	serveAllowlistStore(host);
	thingServer(host, DashboardItemKind, {
		implement: () => ({}),
	});

	host.serve(
		UpdateDashboard,
		(_params, _principal, _admitted, self) => {
			const state = self.writable<DashboardSnapshot>(emptySnapshot());
			let inflight: Promise<DashboardSnapshot> | null = null;
			const refreshNow = (): Promise<DashboardSnapshot> => {
				if (inflight === null) {
					inflight = collectSnapshot()
						.then((next) => {
							try {
								state.set(next);
							} catch {
								// The holder left while commands were running; drop the result.
							}
							return next;
						})
						.finally(() => {
							inflight = null;
						});
				}
				return inflight;
			};
			self.onLive(() => {
				void refreshNow().catch(() => {});
			});
			return {
				snapshot: self.derive([state], ([snapshot]) => snapshot),
				refresh: () => refreshNow(),
			};
		},
		{
			admit: (_params, principal, self) => {
				if (principal.kind !== "person") return constant(DENIED);
				const who = principal.person;
				const ownerAccess = self.get(OwnerAccess, { callerKey: callerKey(principal) });
				const store = self.get(AllowlistStore, {});
				const allowedRows = self.liveQuery(store.values.all, {}, { first: 1000 });
				return self.derive([ownerAccess.owner, allowedRows], ([isOwner, { rows }]) =>
					isOwner || rows.some((row) => row.person === who) ? allow({}) : DENIED,
				);
			},
		},
	);

	host.serve(
		OwnerTools,
		(_params, _principal, _admitted, self) => {
			const store = self.get(AllowlistStore, {});
			const knownStore = self.get(KnownPeopleStore, {});
			const allowedRows = self.liveQuery(store.values.all, {}, { first: 1000 });
			const knownRows = self.liveQuery(knownStore.values.all, {}, { first: 1000 });
			const viewers = self.derive([allowedRows], ([{ rows }]) => rows.map((row) => row.person));
			return {
				viewers,
				setViewer: async ({ person, allowed }, ctx) => {
					await store.set({ person, allowed }, ctx);
					await knownStore.remember({ persons: [person] }, ctx);
					return {};
				},
				listPeople: async (_args, ctx) => {
					const people = await ctx.get(People, {});
					const rolePeople = await ctx.get(RolePersons, { workspace: PI_WORKSPACE });
					// RolePersons fills asynchronously and omits people with no role row: union in the owner
					// and everyone ever toggled on the allowlist (remembered even after revocation).
					const ownerEntry = await people.owner({}, ctx);
					const viewerIds = viewers.value as readonly PersonId[];
					const ids = new Set<PersonId>([
						ownerEntry.person,
						...(rolePeople.persons.value as readonly PersonId[]),
						...viewerIds,
						...(knownRows.value as { rows: { person: PersonId }[] }).rows.map((row) => row.person),
					]);
					const allowedIds = new Set<string>(viewerIds.map(String));
					const out: { person: PersonId; name: string; allowed: boolean }[] = [];
					for (const id of ids) {
						const known = await people.named({ person: id }, ctx);
						if (known !== null) out.push({ person: id, name: known.name, allowed: allowedIds.has(String(id)) });
					}
					return out.sort((a, b) => a.name.localeCompare(b.name));
				},
			};
		},
		{ admit: admitOwner },
	);
});
