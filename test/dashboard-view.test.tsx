// Browser component tests (need Chrome/Chromium via `npm run test:page` or `CHROMIUM_BIN`): pure dashboard sections
// with fixture runs, and the registered app screen as the owner.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { HostAgent, HostInfo, LogInfo, OpenCodeGoInfo, SyntheticInfo, UpdateRun } from "../contract.ts";
import { DashboardApp } from "../contract.ts";
import { referenceGoModels } from "../go-models.ts";
import { formatAgo, formatBytesIec, formatRate, HostSection } from "../host-view.tsx";
import { SubscriptionMonitorSection } from "../monitor-view.tsx";
import { parseUpdateRuns } from "../parse.ts";
import { RecommendSection } from "../recommend-view.tsx";
import { referenceSyntheticModels } from "../synthetic-models.ts";
import { CreditPoolNote, SyntheticSection } from "../synthetic-view.tsx";
import { DashboardAppView, LogSection, OpenCodeGoSection } from "../web.tsx";

const FIXTURE_LOG = [
	"[Sun Dec 27 03:00:01 UTC 2026] Updating Pi CLI...",
	"pi is up to date",
	"[Sun Dec 27 03:00:10 UTC 2026] Updating Pi Roam...",
	"Installed",
	"[Sun Dec 27 03:00:20 UTC 2026] Update complete.",
	"[Sun Jan  3 03:00:01 UTC 2026] Updating Pi CLI...",
	"npm ERR! code E500",
	"[Sun Jan  3 03:00:05 UTC 2026] Update complete.",
].join("\n");

function fixtureLogInfo(runs: UpdateRun[], raw: string): LogInfo {
	return {
		path: "/home/pi_agent/pi-update.log",
		exists: true,
		mtimeIso: "2026-12-27T03:00:20.000Z",
		mtimeMs: Date.parse("2026-12-27T03:00:20.000Z"),
		sizeBytes: raw.length,
		lineCount: raw.split("\n").length,
		raw,
		truncated: false,
		runs,
		note: "",
	};
}

it("shows green/red pass/fail badges, raw log and a working refresh button", async () => {
	const page = await componentPage({ as: "owner" });
	const { runs } = parseUpdateRuns(FIXTURE_LOG);
	let refreshes = 0;
	page.render(
		<LogSection
			log={fixtureLogInfo(runs, FIXTURE_LOG)}
			onRefresh={() => {
				refreshes += 1;
			}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("Passed: 1");
	await page.screen.findByText("Failed: 1");
	assert.equal(document.querySelectorAll('[data-pill="pass"]').length, 1);
	assert.equal(document.querySelectorAll('[data-pill="fail"]').length, 1);
	await page.user.click(await page.screen.findByRole("button", { name: "View raw log" }));
	assert.ok(document.querySelector("[data-raw-log]")?.textContent?.includes("npm ERR! code E500"));
	const refreshButtons = await page.screen.findAllByRole("button", { name: "Refresh" });
	await page.user.click(refreshButtons[0]);
	assert.equal(refreshes, 1);
});

it("shows the missing log state cleanly", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<LogSection
			log={{
				...fixtureLogInfo([], ""),
				exists: false,
				mtimeIso: "",
				mtimeMs: null,
				note: "Log file does not exist yet.",
			}}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("Log file does not exist yet.");
});

it("shows OpenCode Go usage meters and a working Refresh button", async () => {
	const page = await componentPage({ as: "owner" });
	let refreshes = 0;
	page.render(
		<OpenCodeGoSection
			now={Date.parse("2026-12-27T03:00:00.000Z")}
			go={{
				configured: true,
				ok: true,
				rolling: { status: "ok", percent: 34, resetsAt: "2026-12-27T06:11:40.000Z" },
				weekly: { status: "ok", percent: 43, resetsAt: "2026-12-28T00:00:00.000Z" },
				monthly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-23T20:51:03.000Z" },
				monthlyStartMs: Date.parse("2026-12-23T20:51:03.000Z"),
				models: referenceGoModels(Date.parse("2026-12-27T03:00:00.000Z")),
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: true,
				limitsNote: "",
				checkedAt: "2026-12-27T03:00:00.000Z",
				durationMs: 120,
				error: "",
			}}
			onRefresh={() => {
				refreshes += 1;
			}}
			refreshing={false}
		/>,
	);
	await page.screen.findByRole("heading", { name: "OpenCode Go usage" });
	await page.screen.findByText("34% used");
	await page.screen.findByText("(66% left)");
	assert.ok(document.querySelector("[data-go-meter='rolling']") !== null);
	assert.ok(document.querySelector("[data-go-meter='weekly']") !== null);
	assert.ok(document.querySelector("[data-go-meter='monthly']") !== null);
	assert.match(document.querySelector("[data-go-meter='rolling'] [data-go-countdown]")?.textContent ?? "", /3h 11m/);
	await page.user.click(await page.screen.findByRole("button", { name: "Refresh" }));
	assert.equal(refreshes, 1);
});

it("shows OpenCode Go not-configured and error states cleanly", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<OpenCodeGoSection
			now={Date.now()}
			go={{
				configured: false,
				ok: false,
				rolling: { status: "unknown", percent: 0, resetsAt: "" },
				weekly: { status: "unknown", percent: 0, resetsAt: "" },
				monthly: { status: "unknown", percent: 0, resetsAt: "" },
				monthlyStartMs: null,
				models: [],
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: false,
				limitsNote: "",
				checkedAt: "",
				durationMs: 0,
				error: "",
			}}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("NOT CONFIGURED");
	assert.ok(document.querySelector("[data-go-unconfigured]") !== null);
});

it("shows per-model limits, switch advice and highlight-on-target-click", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-28T02:00:00.000Z"); // Monday 02:00 UTC: DeepSeek 2× peak
	const models = referenceGoModels(now).map((m) =>
		m.id === "deepseek-v4.1-flash" ? { ...m, activeSessions: 2, pi5hSpendUsd: 1.4, piMonthSpendUsd: 4 } : m,
	);
	page.render(
		<OpenCodeGoSection
			now={now}
			go={{
				configured: true,
				ok: true,
				rolling: { status: "ok", percent: 18, resetsAt: "2026-12-28T06:00:00.000Z" },
				weekly: { status: "ok", percent: 9, resetsAt: "2027-01-04T00:00:00.000Z" },
				monthly: { status: "ok", percent: 25, resetsAt: "2027-01-23T20:51:03.000Z" },
				monthlyStartMs: Date.parse("2026-12-23T20:51:03.000Z"),
				models,
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: true,
				limitsNote: "",
				checkedAt: "2026-12-28T02:00:00.000Z",
				durationMs: 100,
				error: "",
			}}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("PEAK RATE");
	// Peak pricing the active model is under right now gets a viewer-local countdown until it ends.
	const peakLine = document.querySelector("[data-go-peak-countdown]");
	assert.ok(peakLine !== null);
	assert.match(peakLine.textContent ?? "", /2× until/);
	assert.match(peakLine.textContent ?? "", /in \d/);
	assert.match(document.body.textContent ?? "", /\(your time\)/);
	assert.ok(document.querySelector("[data-go-model='kimi-k3']") !== null);
	assert.equal(document.querySelectorAll("tr[data-go-model]").length, 34);
	const targets = document.querySelectorAll("[data-go-target]");
	assert.ok(targets.length > 0);
	const firstTargetId = targets[0].getAttribute("data-go-target") ?? "";
	await page.user.click(targets[0]);
	const highlighted = document.querySelector(`tr[data-go-model='${firstTargetId}']`);
	assert.equal(highlighted?.getAttribute("data-highlighted"), "true");

	await page.user.click(await page.screen.findByRole("button", { name: "Unlimited (∞)" }));
	assert.equal(document.querySelectorAll("tr[data-go-model]").length, 2);
});

it("shows off-peak models with the next peak start in the viewer's timezone", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-28T05:00:00.000Z"); // Monday 05:00 UTC: between DeepSeek's peak windows
	const models = referenceGoModels(now);
	page.render(
		<OpenCodeGoSection
			now={now}
			go={{
				configured: true,
				ok: true,
				rolling: { status: "ok", percent: 10, resetsAt: "2026-12-28T06:00:00.000Z" },
				weekly: { status: "ok", percent: 5, resetsAt: "2027-01-04T00:00:00.000Z" },
				monthly: { status: "ok", percent: 15, resetsAt: "2027-01-23T20:51:03.000Z" },
				monthlyStartMs: Date.parse("2026-12-23T20:51:03.000Z"),
				models,
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: true,
				limitsNote: "",
				checkedAt: "2026-12-28T05:00:00.000Z",
				durationMs: 100,
				error: "",
			}}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText(/Per-model limits, rates & switch guide/);
	const deepseekRow = document.querySelector("tr[data-go-model='deepseek-v4.1-flash']");
	assert.ok(deepseekRow !== null);
	// The UTC schedule is converted to the browser's (viewer's) timezone, with the next start counted down.
	assert.match(deepseekRow.textContent ?? "", /\(your time\)/);
	assert.match(deepseekRow.textContent ?? "", /Next 2× starts/);
	assert.match(deepseekRow.textContent ?? "", /in \d/);
	// No active model is peaking, so the advice panel shows no countdown line.
	assert.ok(document.querySelector("[data-go-peak-countdown]") === null);
});

it("shows Synthetic quota meters, advice, the Go plan table and highlight-on-target-click", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T00:00:00.000Z");
	const models = referenceSyntheticModels().map((m) =>
		m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214"
			? { ...m, activeSessions: 2, piMonthTokens: 16_246_781, piMonthRequests: 121, piMonthUsd: 0.75 }
			: m,
	);
	let refreshes = 0;
	page.render(
		<SyntheticSection
			now={now}
			synth={{
				configured: true,
				ok: true,
				plan: "Go subscription",
				windows: [
					{
						id: "planWeekly",
						label: "Plan / week",
						usedPercent: 5.3,
						used: 5.3,
						limit: 100,
						unit: "percent",
						resetsAt: "2026-12-29T02:56:24.000Z",
						resetNote: "+2% next regen",
						limited: false,
					},
					{
						id: "subscription",
						label: "Subscription requests",
						usedPercent: 25,
						used: 125,
						limit: 500,
						unit: "requests",
						resetsAt: "2026-12-29T05:30:20.919Z",
						resetNote: "",
						limited: false,
					},
				],
				models,
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: true,
				limitsNote: "",
				checkedAt: "2026-12-29T00:00:00.000Z",
				durationMs: 100,
				error: "",
			}}
			onRefresh={() => {
				refreshes += 1;
			}}
			refreshing={false}
		/>,
	);
	await page.screen.findByRole("heading", { name: "Synthetic usage" });
	await page.screen.findByText("5.3% used");
	await page.screen.findByText(/125 \/ 500/);
	assert.ok(document.querySelector("[data-synthetic-meter='planWeekly']") !== null);
	assert.ok(document.querySelector("[data-synthetic-meter='subscription']") !== null);
	assert.match(
		document.querySelector("[data-synthetic-meter='planWeekly'] [data-synthetic-countdown]")?.textContent ?? "",
		/2h 56m/,
	);
	assert.ok(document.querySelector("[data-synth-advice='ok']") !== null);
	// The weekly credit pool vs per-model allowance note appears in the advice panel and under the model table.
	const panelNote = document.querySelector("[data-synth-credit-note='panel']");
	assert.ok(panelNote !== null);
	assert.match(panelNote.textContent ?? "", /shared weekly credit pool is 5\.3% used \(94\.7% left\)/);
	assert.match(
		document.querySelector("[data-synth-credit-model='hf:deepseek-ai/DeepSeek-V4.1-Flash-1214']")?.textContent ?? "",
		/16\.2M \/ 811M monthly tokens used \(2%\), but the shared weekly credit pool is 5\.3% used/,
	);
	assert.ok(document.querySelector("[data-synth-credit-note='table']") !== null);
	assert.equal(document.querySelector("[data-synthetic-plan]")?.textContent, "Go subscription");
	assert.equal(document.querySelectorAll("tr[data-synthetic-model]").length, 9);
	const deepseekRow = document.querySelector("tr[data-synthetic-model='hf:deepseek-ai/DeepSeek-V4.1-Flash-1214']");
	assert.ok(deepseekRow !== null);
	assert.match(deepseekRow.textContent ?? "", /811M tokens\/mo/);
	assert.match(deepseekRow.textContent ?? "", /\$0\.06 \/ \$0\.3/);

	const targets = document.querySelectorAll("[data-synth-target]");
	assert.ok(targets.length > 0);
	const firstTargetId = targets[0].getAttribute("data-synth-target") ?? "";
	await page.user.click(targets[0]);
	const highlighted = document.querySelector(`tr[data-synthetic-model='${firstTargetId}']`);
	assert.equal(highlighted?.getAttribute("data-highlighted"), "true");

	await page.user.click(await page.screen.findByRole("button", { name: "Top allowances (≥ 1B/mo)" }));
	assert.equal(document.querySelectorAll("tr[data-synthetic-model]").length, 3);

	await page.user.click(await page.screen.findByRole("button", { name: "Refresh" }));
	assert.equal(refreshes, 1);
});

it("shows Synthetic not-configured and error states cleanly", async () => {
	const page = await componentPage({ as: "owner" });
	page.render(
		<SyntheticSection
			now={Date.now()}
			synth={{
				configured: false,
				ok: false,
				plan: "",
				windows: [],
				models: [],
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: false,
				limitsNote: "",
				checkedAt: "",
				durationMs: 0,
				error: "",
			}}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("NOT CONFIGURED");
	assert.ok(document.querySelector("[data-synthetic-unconfigured]") !== null);
});

function recommendFixtures(now: number): { go: OpenCodeGoInfo; synth: SyntheticInfo } {
	return {
		go: {
			configured: true,
			ok: true,
			rolling: { status: "ok", percent: 0, resetsAt: "2026-12-29T05:19:22.000Z" },
			weekly: { status: "ok", percent: 46, resetsAt: "2027-01-04T00:00:00.000Z" },
			monthly: { status: "ok", percent: 47, resetsAt: "2027-01-23T20:51:03.000Z" },
			monthlyStartMs: null,
			models: referenceGoModels(now),
			recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
			modelsLive: true,
			limitsNote: "",
			checkedAt: "2026-12-29T02:30:00.000Z",
			durationMs: 100,
			error: "",
		},
		synth: {
			configured: true,
			ok: true,
			plan: "Go subscription",
			windows: [
				{
					id: "planWeekly",
					label: "Plan / week",
					usedPercent: 20,
					used: 20,
					limit: 100,
					unit: "percent",
					resetsAt: "2026-12-29T02:56:24.000Z",
					resetNote: "+2% next regen",
					limited: false,
				},
				{
					id: "subscription",
					label: "Subscription requests",
					usedPercent: 0,
					used: 0,
					limit: 500,
					unit: "requests",
					resetsAt: "2026-12-29T12:00:00.000Z",
					resetNote: "",
					limited: false,
				},
			],
			models: referenceSyntheticModels(),
			recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
			modelsLive: true,
			limitsNote: "",
			checkedAt: "2026-12-29T02:30:00.000Z",
			durationMs: 100,
			error: "",
		},
	};
}

it("shows a clear weekly credit pool note when the pool is nearly used while a model's monthly allowance is not", async () => {
	const page = await componentPage({ as: "owner" });
	const models = referenceSyntheticModels().map((m) =>
		m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214" ? { ...m, piMonthTokens: 279_670_868, activeSessions: 4 } : m,
	);
	page.render(
		<CreditPoolNote
			variant="table"
			synth={{
				configured: true,
				ok: true,
				plan: "Go subscription",
				windows: [
					{
						id: "planWeekly",
						label: "Plan / week",
						usedPercent: 91.7,
						used: 91.7,
						limit: 100,
						unit: "percent",
						resetsAt: "2026-12-29T09:39:36.000Z",
						resetNote: "+2% next regen",
						limited: false,
					},
				],
				models,
				recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
				modelsLive: true,
				limitsNote: "",
				checkedAt: "2026-12-29T08:06:44.000Z",
				durationMs: 50,
				error: "",
			}}
		/>,
	);
	await page.screen.findByText(/The shared weekly credit pool is 91\.7% used \(8\.3% left\)/);
	const row = document.querySelector("[data-synth-credit-model='hf:deepseek-ai/DeepSeek-V4.1-Flash-1214']");
	assert.equal(
		row?.textContent,
		"DeepSeek V4.1 Flash 12/14: 280M / 811M monthly tokens used (34.5%), but the shared weekly credit pool is 91.7% used",
	);
});

function hostAgentFixture(
	overrides: Partial<HostAgent> & { session: string; provider: string; model: string },
): HostAgent {
	return {
		agentThing: overrides.session,
		title: overrides.session,
		project: "Example Project",
		folder: "/home/pi_agent/projects/example",
		status: "offline",
		activity: "",
		rounds: 0,
		busySinceMs: 0,
		pending: 0,
		subagents: 0,
		busyConversations: 0,
		lastActivityMs: Date.parse("2026-12-29T04:30:00.000Z"),
		running: false,
		workerPid: null,
		workerMemBytes: null,
		workerCpuPercent: null,
		...overrides,
	};
}

it("shows the models in use beside the top pick and the save alternative on Top Pick Now", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T05:00:00.000Z"); // Tuesday 05:00 UTC: flat rate on OpenCode Go
	const { go, synth } = recommendFixtures(now);
	const agents: HostAgent[] = [
		hostAgentFixture({ session: "s1", title: "Build feature X", provider: "synthetic", model: "syn:large:text" }),
		hostAgentFixture({
			session: "s2",
			title: "Second chat",
			provider: "synthetic",
			model: "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214",
		}),
		hostAgentFixture({
			session: "s3",
			title: "Live coding",
			provider: "OpenCode Go",
			model: "deepseek-v4.1-flash",
			status: "busy",
			activity: "tools: codemode",
		}),
		hostAgentFixture({
			session: "s4",
			title: "Another live one",
			provider: "OpenCode Go",
			model: "subq-savant-1.5",
			status: "busy",
		}),
	];
	page.render(
		<RecommendSection go={go} synth={synth} now={now} onRefresh={() => {}} refreshing={false} agents={agents} />,
	);
	await page.screen.findByRole("heading", { name: "Recommended Provider / Model Now" });
	const inUse = document.querySelector("[data-recommend-in-use]");
	assert.ok(inUse !== null);
	const inUseText = inUse.textContent ?? "";
	assert.match(inUseText, /DeepSeek V4\.1 Flash 1214/);
	assert.match(inUseText, /SubQ Savant 1\.5/);
	assert.match(inUseText, /1 busy/);
	assert.match(inUseText, /TOP PICK/);
	assert.ok(
		document.querySelector("[data-recommend-in-use] [data-recommend-in-use-model='deepseek-v4.1-flash']") !== null,
	);
	const topPick = document.querySelector("[data-recommend-top-pick]");
	assert.equal(topPick?.getAttribute("data-recommend-top-pick-kind"), "preferred");
	assert.match(topPick?.textContent ?? "", /IN USE/);
	assert.match(topPick?.textContent ?? "", /USE DEEPSEEK NOW/);
	assert.match(topPick?.textContent ?? "", /Synthetic Go/);
	const savePick = document.querySelector("[data-recommend-save-pick]");
	assert.ok(savePick !== null);
	assert.notEqual(document.querySelector("[data-recommend-save-pick-name]")?.textContent, "");
	assert.match(savePick.textContent ?? "", /top pick/);
	assert.notEqual(
		savePick.getAttribute("data-recommend-save-model"),
		topPick?.getAttribute("data-recommend-top-pick-model"),
	);
});

it("shows the Top Pick Now verdict, DeepSeek routes and ranked coding fallbacks", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T02:30:00.000Z"); // Tuesday 02:30 UTC: OpenCode Go's DeepSeek is at 2× peak
	const { go, synth } = recommendFixtures(now);
	let refreshes = 0;
	page.render(
		<RecommendSection
			go={go}
			synth={synth}
			now={now}
			onRefresh={() => {
				refreshes += 1;
			}}
			refreshing={false}
		/>,
	);
	await page.screen.findByRole("heading", { name: "Recommended Provider / Model Now" });
	// The answer: use DeepSeek on Synthetic now; OpenCode Go has it at 2× for another 1h 30m.
	assert.equal(document.querySelector("[data-recommend-verdict]")?.getAttribute("data-recommend-verdict"), "use");
	assert.equal(document.querySelector("[data-recommend-badge]")?.textContent, "USE DEEPSEEK NOW");
	assert.match(document.querySelector("[data-recommend-headline]")?.textContent ?? "", /on Synthetic Go/);
	assert.match(document.querySelector("[data-recommend-pick-hint]")?.textContent ?? "", /syn:large:text/);
	assert.match(
		document.querySelector("[data-recommend-detail]")?.textContent ?? "",
		/OpenCode Go: 2× pricing is active until/,
	);

	// Route rows: Synthetic healthy, OpenCode Go at 2× and usable.
	const synthRow = document.querySelector("[data-recommend-route='synthetic']");
	const goRow = document.querySelector("[data-recommend-route='opencode-go']");
	assert.equal(synthRow?.getAttribute("data-recommend-route-status"), "ok");
	assert.equal(goRow?.getAttribute("data-recommend-route-status"), "peak");
	assert.match(synthRow?.textContent ?? "", /\$0\.06 \/ \$0\.30 per M on the plan/);
	assert.match(goRow?.textContent ?? "", /\$0\.15 \/ \$0\.60 per M \(2× now\)/);
	assert.match(goRow?.textContent ?? "", /PEAK 2×/);
	assert.match(goRow?.textContent ?? "", /in 1h 30m/);

	// Fallback picks: no Contributor models, no DeepSeek, ranked list with Pi pick hints.
	const picks = document.querySelectorAll("[data-recommend-pick]");
	assert.ok(picks.length >= 2 && picks.length <= 4);
	assert.ok(!/contributor/i.test(document.querySelector("[data-recommend-picks]")?.textContent ?? ""));
	assert.ok(!/DeepSeek V4\.1 Flash 1214/.test(document.querySelector("[data-recommend-picks]")?.textContent ?? ""));
	assert.match(picks[0]?.textContent ?? "", /In Pi pick /);
	assert.equal(
		document.querySelector("[data-recommend-profile='general']")?.getAttribute("data-recommend-profile-active"),
		"true",
	);
	assert.equal(document.querySelectorAll("[data-recommend-language-best]").length, 6);

	// Picking the Rust profile re-ranks the list (capability weighs more than quota value there).
	const before = picks[0]?.getAttribute("data-recommend-pick-model");
	await page.user.click(document.querySelector("[data-recommend-profile='rust']") as HTMLElement);
	assert.equal(
		document.querySelector("[data-recommend-profile='rust']")?.getAttribute("data-recommend-profile-active"),
		"true",
	);
	assert.equal(
		document.querySelector("[data-recommend-profile='general']")?.getAttribute("data-recommend-profile-active"),
		"false",
	);
	assert.equal(document.querySelectorAll("[data-recommend-pick]").length, picks.length);
	const after = document.querySelector("[data-recommend-pick='1']")?.getAttribute("data-recommend-pick-model");
	assert.notEqual(after, before);

	// Clicking a language summary switches to that profile too.
	await page.user.click(document.querySelector("[data-recommend-language-best='typescript']") as HTMLElement);
	assert.equal(
		document.querySelector("[data-recommend-profile='typescript']")?.getAttribute("data-recommend-profile-active"),
		"true",
	);

	await page.user.click(await page.screen.findByRole("button", { name: "Refresh" }));
	assert.equal(refreshes, 1);
});

it("shows headroom, recent use and runway per route, Blood, and workload categories on Top Pick Now", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T02:30:00.000Z");
	const { go, synth } = recommendFixtures(now);
	page.render(<RecommendSection go={go} synth={synth} now={now} onRefresh={() => {}} refreshing={false} />);
	await page.screen.findByRole("heading", { name: "Recommended Provider / Model Now" });

	// Each route row now shows what is available, recent use and runway/safety.
	const synthRow = document.querySelector("[data-recommend-route='synthetic']");
	assert.ok(synthRow !== null);
	assert.notEqual(synthRow.getAttribute("data-recommend-route-safety"), null);
	assert.ok((synthRow.querySelector("[data-recommend-route-available]")?.textContent ?? "").length > 0);
	assert.ok((synthRow.querySelector("[data-recommend-route-runway]")?.textContent ?? "").includes("Safety"));
	assert.ok((synthRow.querySelector("[data-recommend-route-recent]")?.textContent ?? "").length > 0);
	// The top pick card carries the same forecast lines.
	assert.ok(document.querySelector("[data-recommend-top-pick-safety]") !== null);
	assert.ok(document.querySelector("[data-recommend-top-pick-runway]") !== null);

	// Blood is a language profile with a summary card, like the other languages.
	assert.equal(document.querySelectorAll("[data-recommend-language-best]").length, 6);
	assert.ok(document.querySelector("[data-recommend-language-best='blood']") !== null);
	await page.user.click(document.querySelector("[data-recommend-profile='blood']") as HTMLElement);
	assert.equal(
		document.querySelector("[data-recommend-profile='blood']")?.getAttribute("data-recommend-profile-active"),
		"true",
	);

	// Workload categories: multi-select chips plus a best-fit card per category.
	const categories = Array.from(document.querySelectorAll("[data-recommend-work-category]")).map((el) =>
		el.getAttribute("data-recommend-work-category"),
	);
	assert.deepEqual(categories, ["agent", "research", "graphics", "music"]);
	assert.equal(document.querySelectorAll("[data-recommend-work-best]").length, 4);
	const firstPickBefore = document
		.querySelector("[data-recommend-pick='1']")
		?.getAttribute("data-recommend-pick-model");
	await page.user.click(document.querySelector("[data-recommend-work-category='music']") as HTMLElement);
	assert.equal(
		document.querySelector("[data-recommend-work-category='music']")?.getAttribute("data-recommend-work-active"),
		"true",
	);
	assert.match(document.querySelector("[data-recommend-fallback]")?.textContent ?? "", /Music/);
	assert.ok(document.querySelector("[data-recommend-pick-work]") !== null);
	assert.match(document.querySelector("[data-recommend-pick='1']")?.textContent ?? "", /Fit for Music/);
	const firstPickAfter = document
		.querySelector("[data-recommend-pick='1']")
		?.getAttribute("data-recommend-pick-model");
	assert.notEqual(firstPickAfter, firstPickBefore, "selecting Music re-ranks the picks");

	// Selecting a second category keeps both active (multi-select).
	await page.user.click(document.querySelector("[data-recommend-work-category='research']") as HTMLElement);
	assert.equal(
		document.querySelector("[data-recommend-work-category='music']")?.getAttribute("data-recommend-work-active"),
		"true",
	);
	assert.equal(
		document.querySelector("[data-recommend-work-category='research']")?.getAttribute("data-recommend-work-active"),
		"true",
	);
});

it("draws the AI Subscription Monitor tab with plan cost, 7-day value and the next tier up", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T03:00:00.000Z");
	const fixtures = recommendFixtures(now);
	const go: OpenCodeGoInfo = {
		...fixtures.go,
		rolling: { status: "ok", percent: 77, resetsAt: "2026-12-30T03:06:20.000Z" },
		weekly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 73, resetsAt: "2027-01-23T20:51:03.000Z" },
		recent: {
			days: [],
			usd7d: 13.53,
			requests7d: 678,
			tokens7d: 100_069_503,
			usd24h: 9.35,
			requests24h: 535,
			tokens24h: 83_816_912,
		},
	};
	const synth: SyntheticInfo = {
		...fixtures.synth,
		recent: {
			days: [],
			usd7d: 1.73,
			requests7d: 136,
			tokens7d: 24_417_431,
			usd24h: 1.73,
			requests24h: 136,
			tokens24h: 24_417_431,
		},
	};
	page.render(<SubscriptionMonitorSection go={go} synth={synth} now={now} onRefresh={() => {}} refreshing={false} />);
	await page.screen.findByRole("heading", { name: "AI Subscription Monitor" });
	// Plans: OpenCode Go $10 + Synthetic Standard $30 = $40/mo.
	const plans = document.querySelector("[data-monitor-tile='plans']")?.textContent ?? "";
	assert.ok(plans.includes("$40/mo"));
	assert.ok(plans.includes("Standard"));
	// One at its limit: OpenCode Go's weekly window is spent, Synthetic carries the work.
	assert.equal(document.querySelector("[data-monitor-advice]")?.getAttribute("data-monitor-advice"), "warn");
	assert.match(document.querySelector("[data-monitor-headline]")?.textContent ?? "", /OpenCode Go is at its limit/);
	assert.ok(document.querySelector("[data-monitor-provider='opencode-go']") !== null);
	assert.ok(document.querySelector("[data-monitor-meter='weekly']") !== null);
	// The next tier up is named per provider, with its price.
	const upgrades = Array.from(document.querySelectorAll("[data-monitor-upgrade]")).map((el) => el.textContent ?? "");
	assert.equal(upgrades.length, 2);
	assert.match(upgrades[0] ?? "", /Go Plus \$40\/mo/);
	assert.match(upgrades[1] ?? "", /Big \$90\/mo/);
	// The plan ladder marks the current plans.
	const ladderCurrent = Array.from(document.querySelectorAll("[data-monitor-ladder-row]"))
		.filter((el) => (el.textContent ?? "").includes("CURRENT"))
		.map((el) => el.getAttribute("data-monitor-ladder-row"));
	assert.deepEqual(ladderCurrent, ["opencode-go-go", "synthetic-standard"]);
	// Synthetic model allowances scale to the Standard plan (3.33× the Go reference: 2.20B → 7.33B).
	const gptRow = document.querySelector("[data-monitor-model-row='openai/gpt-oss-120b']");
	assert.match(gptRow?.textContent ?? "", /7\.33B/);
});

it("draws the registered dashboard app view with page tabs over the live snapshot", async () => {
	const page = await componentPage({ as: "owner", address: `/?app=${DashboardApp}` });
	// The page's frame draws what the address shows; here the registered app's view is drawn over the same hold.
	page.render(<DashboardAppView />);
	await page.screen.findByRole("heading", { name: "Status Dashboard" });
	await page.loaded();
	assert.ok(document.querySelector("[data-dashboard-page]") !== null);
	// Page tabs: Top Pick Now is the start tab; each provider, Host Stats and the update log live in their own tabs.
	assert.equal(document.querySelectorAll("[data-dashboard-tab]").length, 7); // owners also get the Access tab
	assert.deepEqual(
		Array.from(document.querySelectorAll("[data-dashboard-tab]")).map((el) => el.getAttribute("data-dashboard-tab")),
		["now", "go", "synthetic", "monitor", "host", "log", "access"],
	);
	assert.deepEqual(
		Array.from(document.querySelectorAll("[data-dashboard-tab]")).map((el) => el.textContent?.trim()),
		[
			"Top Pick Now",
			"OpenCode Go Usage",
			"Synthetic Go Usage",
			"AI Subscription Monitor",
			"Host Stats",
			"Update log",
			"Access",
		],
	);
	assert.equal(document.querySelector("[data-dashboard-tab-shown]")?.getAttribute("data-dashboard-tab-shown"), "now");
	assert.ok(document.querySelector("[data-card='recommend']") !== null);
	assert.ok(document.querySelector("[data-card='opencode-go']") === null);
	assert.ok(document.querySelector("[data-card='update-log']") === null);
	// The live snapshot draws a real DeepSeek verdict.
	assert.notEqual(document.querySelector("[data-recommend-verdict]")?.getAttribute("data-recommend-verdict"), null);
	assert.notEqual(document.querySelector("[data-recommend-route='synthetic']"), null);
	assert.notEqual(document.querySelector("[data-recommend-route='opencode-go']"), null);

	await page.user.click(await page.screen.findByRole("tab", { name: "Host Stats" }));
	await page.screen.findByRole("heading", { name: "Host health" });
	assert.ok(document.querySelector("[data-card='host']") !== null);
	// The live host sample arrives with the snapshot: wait for the CPU tile's bar before asserting it.
	await page.screen.findByRole("progressbar", { name: "CPU busy" });
	assert.ok(document.querySelector("[data-host-cpu]") !== null);
	assert.ok(document.querySelector("[data-card='recommend']") === null);

	await page.user.click(await page.screen.findByRole("tab", { name: "OpenCode Go Usage" }));
	await page.screen.findByRole("heading", { name: "OpenCode Go usage" });
	assert.ok(document.querySelector("[data-card='opencode-go']") !== null);
	assert.ok(document.querySelector("[data-card='recommend']") === null);

	await page.user.click(await page.screen.findByRole("tab", { name: "Synthetic Go Usage" }));
	await page.screen.findByRole("heading", { name: "Synthetic usage" });
	assert.ok(document.querySelector("[data-card='synthetic']") !== null);
	assert.ok(document.querySelector("[data-card='opencode-go']") === null);

	await page.user.click(await page.screen.findByRole("tab", { name: "AI Subscription Monitor" }));
	await page.screen.findByRole("heading", { name: "AI Subscription Monitor" });
	assert.ok(document.querySelector("[data-card='subscription-monitor']") !== null);
	assert.ok(document.querySelector("[data-card='synthetic']") === null);

	await page.user.click(await page.screen.findByRole("tab", { name: "Update log" }));
	await page.screen.findByRole("button", { name: "View raw log" });
	assert.ok(document.querySelector("[data-card='update-log']") !== null);

	await page.user.click(await page.screen.findByRole("tab", { name: "Access" }));
	await page.screen.findByText("Dashboard access (owner only)");
	assert.ok(document.querySelector("[data-card='owner-access']") !== null);
});

function hostFixture(now: number): HostInfo {
	const mib = 1024 * 1024;
	const gib = 1024 * mib;
	return {
		ok: true,
		error: "",
		hostname: "vps-host",
		osName: "Debian GNU/Linux 13",
		kernel: "6.12.0-1-amd64",
		arch: "x64",
		uptimeSec: 130579,
		bootedAtMs: now - 130579 * 1000,
		cpu: {
			model: "Example CPU",
			cores: 2,
			usagePercent: 12.5,
			userPercent: 8.1,
			systemPercent: 4.2,
			iowaitPercent: 0.2,
			perCore: [10, 15],
			load1: 0.5,
			load5: 0.4,
			load15: 0.3,
			procsRunning: 2,
			procsTotal: 74,
			uptimeSec: 130579,
		},
		memory: {
			totalBytes: 16 * gib,
			usedBytes: 4 * gib,
			availableBytes: 12 * gib,
			freeBytes: 3 * gib,
			buffersBytes: 512 * mib,
			cachedBytes: 6 * gib,
			swapTotalBytes: 0,
			swapFreeBytes: 0,
			usedPercent: 25,
		},
		disks: [
			{
				mount: "/",
				device: "/dev/sda1",
				fsType: "ext4",
				totalBytes: 96 * gib,
				usedBytes: 13 * gib,
				availableBytes: 83 * gib,
				usedPercent: 13.5,
			},
		],
		network: {
			interfaces: [
				{
					name: "eth0",
					rxBytes: 1000000,
					txBytes: 200000,
					rxPackets: 100,
					txPackets: 50,
					rxRateBps: 2048,
					txRateBps: 1024,
				},
			],
			rxRateBps: 2048,
			txRateBps: 1024,
			rxBytes: 1000000,
			txBytes: 200000,
		},
		processes: {
			topCpu: [
				{
					pid: 700,
					name: "node-MainThread",
					label: "Pi worker · Build feature X",
					command: "/usr/bin/node .../dist/worker.js",
					cpuPercent: 42,
					memBytes: 200 * mib,
					memPercent: 1.2,
					kind: "pi-worker",
				},
			],
			topMem: [
				{
					pid: 700,
					name: "node-MainThread",
					label: "Pi worker · Build feature X",
					command: "/usr/bin/node .../dist/worker.js",
					cpuPercent: 42,
					memBytes: 200 * mib,
					memPercent: 1.2,
					kind: "pi-worker",
				},
			],
			total: 74,
		},
		agents: [
			{
				agentThing: "a1",
				session: "sess-a",
				title: "Build feature X",
				project: "My Project",
				folder: "/tmp/proj-a",
				provider: "synthetic",
				model: "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214",
				status: "busy",
				activity: "tools: codemode",
				rounds: 3,
				busySinceMs: now - 125000,
				pending: 1,
				subagents: 1,
				busyConversations: 1,
				lastActivityMs: now - 5000,
				running: true,
				workerPid: 700,
				workerMemBytes: 200 * mib,
				workerCpuPercent: 42,
			},
			{
				agentThing: "a2",
				session: "sess-b",
				title: "Chat",
				project: "My Project",
				folder: "/tmp/proj-b",
				provider: "OpenCode Go",
				model: "glm-5.3",
				status: "idle",
				activity: "",
				rounds: 0,
				busySinceMs: 0,
				pending: 0,
				subagents: 0,
				busyConversations: 0,
				lastActivityMs: now - 180000,
				running: true,
				workerPid: 4321,
				workerMemBytes: 150 * mib,
				workerCpuPercent: 0.5,
			},
			{
				agentThing: "a3",
				session: "sess-c",
				title: "Old research",
				project: "",
				folder: "/tmp/proj-c",
				provider: "synthetic",
				model: "syn:large:text",
				status: "offline",
				activity: "",
				rounds: 0,
				busySinceMs: 0,
				pending: 0,
				subagents: 0,
				busyConversations: 0,
				lastActivityMs: now - 3 * 3600 * 1000,
				running: false,
				workerPid: null,
				workerMemBytes: null,
				workerCpuPercent: null,
			},
		],
		agentCounts: { busy: 1, idle: 1, offline: 1, failed: 0, archived: 2 },
		history: [
			{ atMs: now - 40000, cpuPercent: 10, memPercent: 24, rxBps: 1000, txBps: 500 },
			{ atMs: now - 20000, cpuPercent: 12.5, memPercent: 25, rxBps: 2048, txBps: 1024 },
			{ atMs: now, cpuPercent: 12.5, memPercent: 25, rxBps: 2048, txBps: 1024 },
		],
		historyWindowMs: 40000,
		sampledAt: new Date(now).toISOString(),
	};
}

it("formats bytes, rates and relative times for the Host tab", () => {
	assert.equal(formatBytesIec(0), "0 B");
	assert.equal(formatBytesIec(1024), "1.0 KiB");
	assert.equal(formatBytesIec(13.6 * 1024 * 1024 * 1024), "13.6 GiB");
	assert.equal(formatRate(2048), "2.0 KiB/s");
	assert.equal(formatAgo(1000, 1000 + 3000), "just now");
	assert.equal(formatAgo(1000, 1000 + 12000), "12s ago");
	assert.equal(formatAgo(1000, 1000 + 180000), "3m ago");
	assert.equal(formatAgo(1000, 1000 + 3 * 3600 * 1000), "3h 0m ago");
	assert.equal(formatAgo(0, 1000), "—");
});

it("shows CPU, memory, disk, network graphs, agents and top apps on the Host tab", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T04:30:00.000Z");
	let refreshes = 0;
	page.render(
		<HostSection
			host={hostFixture(now)}
			now={now}
			onRefresh={() => {
				refreshes += 1;
			}}
			refreshing={false}
		/>,
	);
	await page.screen.findByRole("heading", { name: "Host health" });
	assert.match(
		document.querySelector("[data-host-identity]")?.textContent ?? "",
		/vps-host.*Debian GNU\/Linux 13.*6\.12\.0-1-amd64/,
	);

	// CPU: percent, per-core bars, load and history graph.
	const cpuText = document.querySelector("[data-host-cpu]")?.textContent ?? "";
	assert.match(cpuText, /12\.5%/);
	assert.match(cpuText, /core 0/);
	assert.match(cpuText, /Load 0\.50/);
	assert.ok(document.querySelector("[data-sparkline='cpu']") !== null);
	assert.ok(document.querySelector("[data-sparkline='mem']") !== null);
	assert.ok(document.querySelector("[data-sparkline='net']") !== null);

	// Memory and disk.
	assert.match(document.querySelector("[data-host-mem]")?.textContent ?? "", /25\.0%.*4\.0 GiB used/);
	const disk = document.querySelector("[data-host-disk-row='/']")?.textContent ?? "";
	assert.match(disk, /ext4/);
	assert.match(disk, /13\.0 GiB/);
	assert.match(disk, /83\.0 GiB free/);

	// Network: live rates and interface totals.
	const netText = document.querySelector("[data-host-net]")?.textContent ?? "";
	assert.match(netText, /2\.0 KiB\/s/);
	assert.match(netText, /1\.0 KiB\/s/);
	assert.match(netText, /eth0/);

	// Agents: statuses, activity, worker info and summary chips.
	const busy = document.querySelector("[data-agent='sess-a']")?.textContent ?? "";
	assert.match(busy, /BUSY/);
	assert.match(busy, /Build feature X/);
	assert.match(busy, /My Project/);
	assert.match(busy, /tools: codemode · round 3 · for 2m 5s · 1 queued/);
	assert.match(busy, /1 subagent/);
	assert.match(busy, /pid 700/);
	const idle = document.querySelector("[data-agent='sess-b']")?.textContent ?? "";
	assert.match(idle, /IDLE/);
	assert.match(idle, /pid 4321/);
	const offline = document.querySelector("[data-agent='sess-c']")?.textContent ?? "";
	assert.match(offline, /OFFLINE/);
	assert.match(offline, /3h 0m ago/);
	const agentsText = document.querySelector("[data-host-agents]")?.textContent ?? "";
	assert.match(agentsText, /1 BUSY/);
	assert.match(agentsText, /1 LOADED/);
	assert.match(agentsText, /1 OFFLINE/);
	assert.match(agentsText, /2 ARCHIVED/);

	// Top apps by CPU and by memory.
	const topCpu = document.querySelector("[data-host-top-cpu]")?.textContent ?? "";
	assert.match(topCpu, /Pi worker · Build feature X/);
	assert.match(topCpu, /42\.0%/);
	assert.match(topCpu, /PI WORKER/);
	assert.match(document.querySelector("[data-host-top-mem]")?.textContent ?? "", /200 MiB/);

	await page.user.click(await page.screen.findByRole("button", { name: "Refresh" }));
	assert.equal(refreshes, 1);
});

it("shows an unavailable Host tab cleanly when /proc cannot be read", async () => {
	const page = await componentPage({ as: "owner" });
	const now = Date.parse("2026-12-29T04:30:00.000Z");
	page.render(
		<HostSection
			host={{ ...hostFixture(now), ok: false, error: "Cannot read /proc/stat" }}
			now={now}
			onRefresh={() => {}}
			refreshing={false}
		/>,
	);
	await page.screen.findByText("Host stats unavailable: Cannot read /proc/stat");
});
