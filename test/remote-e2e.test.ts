// End-to-end test on a real test server (`testServer`) with the plugin built as production builds it.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type DashboardSnapshot, OwnerTools, UpdateDashboard } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("allowlists viewers and lists people for the owner-only allowlist panel", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const ownerPrincipal = await owner(server, context);
		const ownerClient = await server.client(ownerPrincipal, context);
		const ownerTools = await ownerClient.get(OwnerTools, {}, context);

		const guestPerson = await person(server, { name: "Guest" }, context);
		const guestClient = await server.client(guestPerson, context);

		// 1. Before owner grants access, a non-owner person cannot read or refresh the dashboard, nor hold OwnerTools.
		const deniedRef = guestClient.hold(UpdateDashboard, {}, context);
		await assert.rejects(deniedRef.refresh({}, context));
		deniedRef.release();
		const deniedTools = guestClient.hold(OwnerTools, {}, context);
		await assert.rejects(deniedTools.setViewer({ person: guestPerson.person, allowed: true }, context));
		deniedTools.release();

		// 1b. listPeople includes the owner (People.named returns { person, name }, not a string).
		const peopleBefore = await ownerTools.listPeople({}, context);
		const ownerRowBefore = peopleBefore.find((row) => row.person === ownerPrincipal.person);
		assert.ok(ownerRowBefore, "owner is listed by listPeople");
		assert.equal(typeof ownerRowBefore.name, "string");
		assert.ok(ownerRowBefore.name.length > 0);

		// 2. Owner grants this existing person access; they can now hold and refresh.
		await ownerTools.setViewer({ person: guestPerson.person, allowed: true }, context);
		const peopleAllowed = await ownerTools.listPeople({}, context);
		assert.deepEqual(
			peopleAllowed.find((row) => row.person === guestPerson.person),
			{ person: guestPerson.person, name: "Guest", allowed: true },
		);
		const guestRef = await guestClient.get(UpdateDashboard, {}, context);
		const snap = await guestRef.refresh({}, context);
		assert.equal(snap.loaded, true);
		assert.equal(snap.log.path, "/home/pi_agent/pi-update.log");
		guestRef.release();

		// 3. Owner revokes allowlist access: subsequent fresh holds are denied again, and the person stays listed.
		await ownerTools.setViewer({ person: guestPerson.person, allowed: false }, context);
		const peopleRevoked = await ownerTools.listPeople({}, context);
		assert.equal(peopleRevoked.find((row) => row.person === guestPerson.person)?.allowed, false);
		const afterDeny = guestClient.hold(UpdateDashboard, {}, context);
		await until(afterDeny.state, (s) => s.kind === "loading" || s.kind === "failed", within("denied hold", context));
		await assert.rejects(afterDeny.refresh({}, context));
		afterDeny.release();

		ownerTools.release();
	} finally {
		await server.close(context);
	}
});

it("owner dashboard snapshot still refreshes live for the owner", async () => {
	const server = await testServer({ plugins: [ROOT] }, context);
	try {
		const ownerPrincipal = await owner(server, context);
		const ownerClient = await server.client(ownerPrincipal, context);
		const ref = await ownerClient.get(UpdateDashboard, {}, context);
		const refreshed = await ref.refresh({}, context);
		assert.equal(refreshed.loaded, true);
		assert.equal(refreshed.log.path, "/home/pi_agent/pi-update.log");
		await until(ref.snapshot, (s: DashboardSnapshot) => s.loaded, within("snapshot live", context));
		ref.release();
	} finally {
		await server.close(context);
	}
});
