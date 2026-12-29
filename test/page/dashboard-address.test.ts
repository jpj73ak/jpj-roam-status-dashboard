// The dashboard app drawn from its real address (`/?app=ops.update-dashboard.dashboard`) in a real browser page on
// a real test server, signed in as the owner: the registered app view, its page tabs (Top Pick Now, OpenCode Go,
// Synthetic Go Usage, Host Stats and the update log, each with live data) and the tab in the address. A full-page test
// (`openPage`), not
// a component one: the address is the point. Needs Chrome/Chromium (`CHROMIUM_BIN`; on this VPS also
// `source ~/.local/chromium/env.sh` first).

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/**
 * The machine's installed Pi Roam's built-in plugins. Naming it moves the page's plugin builds off this plugin's own
 * `node_modules` dev copy: a facet's `/v1/web/<built-in>` contract imports must resolve to a pi-roam OUTSIDE the
 * plugin under test (inside it they cross the build boundary: "outside the plugin's root"). On this VPS the
 * `current` symlink always names the running install.
 */
const BUILT_INS = "/home/pi_agent/.local/share/pi/install/current/node_modules/@earendil-works/pi-roam/plugins";

it("draws the dashboard app at its address for the owner with live data", async () => {
	const page = await openPage(
		{
			plugins: [ROOT],
			...(existsSync(BUILT_INS) ? { builtIn: BUILT_INS } : {}),
			as: async (server, context) => await owner(server, context),
			viewport: DESKTOP,
		},
		BACKGROUND_CONTEXT,
	);
	try {
		await page.open("/?app=ops.update-dashboard.dashboard");
		await page.browser.wait('document.body.innerText.includes("Status Dashboard")');
		// The snapshot arrives live: the header's last-checked timestamp leaves its "…" placeholder.
		await page.browser.wait(
			'(() => { const el = document.querySelector("[data-last-checked]"); return el !== null && el.textContent !== null && el.textContent.trim() !== "" && el.textContent.trim() !== "…"; })()',
		);
		assert.match(await page.browser.text("h1"), /Status Dashboard/);
		assert.notEqual((await page.browser.text("[data-last-checked]")).trim(), "");

		// Top Pick Now is the start tab: a live DeepSeek verdict, both provider routes and ranked fallback picks.
		await page.browser.wait("document.querySelectorAll('[data-dashboard-tab]').length === 7");
		assert.equal(
			await page.browser.evaluate<string>(
				"JSON.stringify(Array.from(document.querySelectorAll('[data-dashboard-tab]')).map((el) => el.textContent.trim()))",
			),
			JSON.stringify([
				"Top Pick Now",
				"OpenCode Go Usage",
				"Synthetic Go Usage",
				"AI Subscription Monitor",
				"Host Stats",
				"Update log",
				"Access",
			]),
		);
		await page.browser.wait("document.querySelector(\"[data-card='recommend']\") !== null");
		await page.browser.wait("document.querySelector('[data-recommend-verdict]') !== null");
		await page.browser.wait("document.querySelector('[data-recommend-route=\"synthetic\"]') !== null");
		assert.ok(
			["use", "use-peak", "wait"].includes(
				(
					await page.browser.evaluate<string>(
						"document.querySelector('[data-recommend-verdict]').getAttribute('data-recommend-verdict')",
					)
				).trim(),
			),
		);
		assert.notEqual((await page.browser.text("[data-recommend-headline]")).trim(), "");
		assert.ok((await page.browser.text("[data-card='recommend']")).includes("DeepSeek V4.1 Flash 1214"));
		// The at-a-glance strip at the top: models in use, top pick now and best alternative to save.
		await page.browser.wait("document.querySelector('[data-recommend-glance]') !== null");
		assert.ok(await page.browser.evaluate("document.querySelector('[data-recommend-in-use]') !== null"));
		assert.ok(await page.browser.evaluate("document.querySelector('[data-recommend-top-pick]') !== null"));
		assert.ok(await page.browser.evaluate("document.querySelector('[data-recommend-save-pick]') !== null"));
		assert.notEqual((await page.browser.text("[data-recommend-top-pick-name]")).trim(), "");
		assert.ok((await page.browser.text("[data-recommend-routes]")).includes("Synthetic Go"));
		assert.ok((await page.browser.text("[data-recommend-routes]")).includes("OpenCode Go"));
		await page.browser.wait("document.querySelectorAll('[data-recommend-pick]').length >= 2");
		const firstPick = (await page.browser.text("[data-recommend-pick='1']")).trim();
		assert.match(firstPick, /In Pi pick /);
		// A live language summary card exists for each of the six languages.
		assert.equal(
			await page.browser.evaluate<number>("document.querySelectorAll('[data-recommend-language-best]').length"),
			6,
		);
		// Choosing a language profile re-ranks the picks in the page.
		await page.browser.click("[data-recommend-profile='rust']");
		await page.browser.wait(
			"document.querySelector(\"[data-recommend-profile='rust']\").getAttribute('data-recommend-profile-active') === 'true'",
		);
		// Blood is one of the language profiles, and each route shows its forecast data.
		assert.ok(
			await page.browser.evaluate("document.querySelector(\"[data-recommend-language-best='blood']\") !== null"),
		);
		assert.ok((await page.browser.text("[data-recommend-route='synthetic']")).includes("Safety"));
		assert.ok(
			(await page.browser.text("[data-recommend-route='synthetic']")).includes("Recent use") ||
				(await page.browser.evaluate('document.querySelector("[data-recommend-route-recent]") !== null')),
		);
		// Workload categories can be picked together and re-rank the picks.
		await page.browser.click("[data-recommend-work-category='music']");
		await page.browser.wait(
			"document.querySelector(\"[data-recommend-work-category='music']\").getAttribute('data-recommend-work-active') === 'true'",
		);
		assert.ok((await page.browser.text("[data-recommend-pick='1']")).includes("Fit for Music"));

		// The OpenCode Go tab draws the live meters and lives in the address (`/-/go`).
		await page.browser.click("[data-dashboard-tab='go']");
		await page.browser.wait("document.querySelector(\"[data-card='opencode-go']\") !== null");
		assert.ok(await page.browser.evaluate("location.pathname.endsWith('/-/go')"));
		assert.ok((await page.browser.text("[data-card='opencode-go']")).includes("OpenCode Go usage"));

		// The Synthetic tab carries live quota meters from api.synthetic.new.
		await page.browser.click("[data-dashboard-tab='synthetic']");
		await page.browser.wait("document.querySelector(\"[data-card='synthetic']\") !== null");
		await page.browser.wait("document.querySelector('[data-synthetic-meter=\"planWeekly\"]') !== null");
		assert.equal(await page.browser.text("[data-synthetic-plan]"), "Go subscription");
		assert.ok((await page.browser.text("[data-synthetic-table]")).includes("GPT-OSS-120B"));
		assert.ok(await page.browser.evaluate("location.pathname.endsWith('/-/synthetic')"));
		// The weekly credit pool vs per-model allowance note is shown in the advice panel and under the table.
		assert.ok(await page.browser.evaluate("document.querySelector(\"[data-synth-credit-note='panel']\") !== null"));
		assert.ok((await page.browser.text("[data-synth-credit-note='table']")).includes("shared weekly credit pool"));

		// The AI Subscription Monitor tab puts both plans side by side at `/-/monitor`.
		await page.browser.click("[data-dashboard-tab='monitor']");
		await page.browser.wait("document.querySelector(\"[data-card='subscription-monitor']\") !== null");
		assert.ok(await page.browser.evaluate("location.pathname.endsWith('/-/monitor')"));
		assert.ok((await page.browser.text("[data-card='subscription-monitor']")).includes("AI Subscription Monitor"));
		assert.ok(await page.browser.evaluate("document.querySelector('[data-monitor-tile=\"plans\"]') !== null"));
		assert.ok(await page.browser.evaluate("document.querySelector('[data-monitor-ladder]') !== null"));
		assert.ok(
			await page.browser.evaluate("document.querySelector('[data-monitor-provider=\"opencode-go\"]') !== null"),
		);
		assert.ok(
			await page.browser.evaluate("document.querySelector('[data-monitor-provider=\"synthetic\"]') !== null"),
		);

		// The Host Stats tab draws live CPU/memory/disk/network tiles, agents and top apps, at `/-/host`.
		await page.browser.click("[data-dashboard-tab='host']");
		await page.browser.wait("document.querySelector(\"[data-card='host']\") !== null");
		await page.browser.wait("document.querySelector('[data-host-cpu]') !== null");
		assert.ok(await page.browser.evaluate("location.pathname.endsWith('/-/host')"));
		assert.ok((await page.browser.text("[data-card='host']")).includes("Host health"));
		assert.match(await page.browser.text("[data-host-cpu]"), /%\s*busy/);
		assert.match(await page.browser.text("[data-host-mem]"), /Memory/);
		assert.ok(await page.browser.evaluate("document.querySelector('[data-host-agents]') !== null"));
		assert.ok(await page.browser.evaluate("document.querySelector('[data-host-top-cpu]') !== null"));

		// The update log has its own tab, and the tab lives in the address so a reload lands on it.
		await page.browser.click("[data-dashboard-tab='log']");
		await page.browser.wait("document.querySelector(\"[data-card='update-log']\") !== null");
		assert.ok(await page.browser.evaluate("location.pathname.endsWith('/-/log')"));
		assert.equal(page.browser.errors.length, 0, page.browser.errors.join("\n"));
	} finally {
		await page.close(BACKGROUND_CONTEXT);
	}
});
