// Tests for the AI Subscription Monitor logic: the plan tiers, the combined plan cost and 7-day value, the level
// advice across both subscriptions, the next-tier lines, the plan ladder and the per-model allowance scaling.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { OpenCodeGoInfo, RecentUsage, SyntheticInfo } from "../contract.ts";
import { referenceGoModels } from "../go-models.ts";
import {
	CURRENT_PLANS,
	computeSubscriptionMonitor,
	findPlan,
	nextPlan,
	OPENCODE_GO_PLANS,
	planLadder,
	SYNTHETIC_PLANS,
	syntheticModelValues,
	upgradeLines,
} from "../subscriptions.ts";
import { referenceSyntheticModels } from "../synthetic-models.ts";

const NOW = Date.parse("2026-12-29T03:00:00.000Z");

function recent(usd: number, requests: number, tokens: number): RecentUsage {
	return {
		days: [],
		usd7d: usd,
		requests7d: requests,
		tokens7d: tokens,
		usd24h: usd,
		requests24h: requests,
		tokens24h: tokens,
	};
}

function goFixture(overrides: Partial<OpenCodeGoInfo> = {}): OpenCodeGoInfo {
	return {
		configured: true,
		ok: true,
		rolling: { status: "ok", percent: 34, resetsAt: "2026-12-29T06:11:40.000Z" },
		weekly: { status: "ok", percent: 43, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 30, resetsAt: "2027-01-23T20:51:03.000Z" },
		monthlyStartMs: null,
		models: referenceGoModels(NOW),
		recent: recent(13.53, 678, 100_069_503),
		modelsLive: true,
		limitsNote: "",
		checkedAt: "2026-12-29T03:00:00.000Z",
		durationMs: 100,
		error: "",
		...overrides,
	};
}

function synthFixture(overrides: Partial<SyntheticInfo> = {}): SyntheticInfo {
	return {
		configured: true,
		ok: true,
		plan: "Go subscription",
		windows: [
			{
				id: "planWeekly",
				label: "Plan / week",
				usedPercent: 30.2,
				used: 30.2,
				limit: 100,
				unit: "percent",
				resetsAt: "2026-12-30T02:27:36.000Z",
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
				resetsAt: "2026-12-30T04:26:08.096Z",
				resetNote: "",
				limited: false,
			},
		],
		models: referenceSyntheticModels(),
		recent: recent(1.73, 136, 24_417_431),
		modelsLive: true,
		limitsNote: "",
		checkedAt: "2026-12-29T03:00:00.000Z",
		durationMs: 100,
		error: "",
		...overrides,
	};
}

it("looks up plan tiers and the tier above them", () => {
	assert.equal(CURRENT_PLANS.opencodeGo, "go");
	assert.equal(CURRENT_PLANS.synthetic, "standard");
	assert.equal(findPlan(SYNTHETIC_PLANS, "standard").usdPerMonth, 30);
	assert.equal(findPlan(SYNTHETIC_PLANS, "nope").id, "go");
	assert.equal(nextPlan(SYNTHETIC_PLANS, "go")?.id, "standard");
	assert.equal(nextPlan(SYNTHETIC_PLANS, "standard")?.id, "big");
	assert.equal(nextPlan(SYNTHETIC_PLANS, "big"), null);
	assert.equal(nextPlan(OPENCODE_GO_PLANS, "go")?.usdPerMonth, 40);
});

it("adds both plans' cost and 7-day usage value into one monitor verdict", () => {
	const monitor = computeSubscriptionMonitor(goFixture(), synthFixture(), NOW);
	assert.equal(monitor.monthlyPlanUsd, 40);
	assert.equal(monitor.usd7d, 13.53 + 1.73);
	assert.equal(monitor.tokens7d, 100_069_503 + 24_417_431);
	assert.equal(monitor.requests7d, 678 + 136);
	assert.equal(Math.round(monitor.projectedMonthlyUsd * 100) / 100, 65.4);
	assert.equal(Math.round(monitor.valueMultiple * 10) / 10, 1.6);
	assert.equal(monitor.providers[0]?.name, "OpenCode Go");
	assert.equal(monitor.providers[0]?.plan.usdPerMonth, 10);
	assert.equal(monitor.providers[1]?.plan.label, "Standard");
	assert.equal(monitor.providers[1]?.plan.usdPerMonth, 30);
	// Both have room: the verdict is the ok level, not a switch or upgrade.
	assert.equal(monitor.level, "ok");
	assert.match(monitor.headline, /\$40\/mo/);
	assert.match(monitor.headline, /1\.6×/);
});

it("warns (ONE AT LIMIT) when one subscription is at a limit and the other carries the work", () => {
	const monitor = computeSubscriptionMonitor(
		goFixture({ weekly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-04T00:00:00.000Z" } }),
		synthFixture(),
		NOW,
	);
	assert.equal(monitor.level, "warn");
	assert.equal(monitor.badge, "ONE AT LIMIT");
	assert.match(monitor.headline, /OpenCode Go is at its limit — run on Synthetic/);
	assert.match(monitor.detail, /OpenCode Go weekly window 100% used \(resets in 5d 21h 0m\)/);
	assert.match(monitor.detail, /Synthetic is 30% through its plan \/ week/);
	assert.equal(monitor.providers[0]?.limited, true);
	assert.equal(monitor.providers[0]?.worstPercent, 100);
});

it("escalates to urgent (BOTH AT LIMIT) when both subscriptions are exhausted", () => {
	const monitor = computeSubscriptionMonitor(
		goFixture({ weekly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-04T00:00:00.000Z" } }),
		synthFixture({
			windows: [
				{
					id: "planWeekly",
					label: "Plan / week",
					usedPercent: 100,
					used: 100,
					limit: 100,
					unit: "percent",
					resetsAt: "2026-12-30T02:27:36.000Z",
					resetNote: "",
					limited: true,
				},
			],
		}),
		NOW,
	);
	assert.equal(monitor.level, "urgent");
	assert.equal(monitor.badge, "BOTH AT LIMIT");
	assert.match(monitor.headline, /Both subscriptions are at a limit/);
});

it("warns (WATCH) when neither is limited but a window is at 75% or more", () => {
	const monitor = computeSubscriptionMonitor(
		goFixture({ rolling: { status: "ok", percent: 77, resetsAt: "2026-12-30T03:06:20.000Z" } }),
		synthFixture(),
		NOW,
	);
	assert.equal(monitor.level, "warn");
	assert.equal(monitor.badge, "WATCH");
	assert.match(monitor.headline, /OpenCode Go is 77% through its 5-hour rolling window/);
});

it("tips BELOW PLAN COST when 30-day usage value runs under the plan price", () => {
	const monitor = computeSubscriptionMonitor(
		goFixture({ recent: recent(1, 10, 1_000_000) }),
		synthFixture({ recent: recent(1, 10, 1_000_000) }),
		NOW,
	);
	assert.equal(monitor.level, "tip");
	assert.equal(monitor.badge, "BELOW PLAN COST");
	assert.ok(monitor.valueMultiple < 1);
});

it("handles no provider data cleanly", () => {
	const monitor = computeSubscriptionMonitor(
		goFixture({ ok: false, configured: false }),
		synthFixture({ ok: false, configured: false }),
		NOW,
	);
	assert.equal(monitor.level, "warn");
	assert.equal(monitor.badge, "NO USAGE DATA");
	assert.equal(monitor.providers[0]?.limited, false);
});

it("names the next tier up per provider with its price and what it adds", () => {
	const lines = upgradeLines(goFixture(), synthFixture());
	assert.equal(lines.length, 2);
	// OpenCode Go → Go Plus $40/mo: mostly 4× the per-model monthly cap (e.g. GLM-5.3 $200 → $400).
	assert.match(lines[0] ?? "", /Go Plus \$40\/mo/);
	assert.match(lines[0] ?? "", /mostly 4×/);
	assert.match(lines[0] ?? "", /GLM-5\.3: \$200 → \$400 a month/);
	// Synthetic Standard → Big $90/mo: 3× the Standard allowance (7.33B → 22.00B tokens/mo on the top model).
	assert.match(lines[1] ?? "", /Big \$90\/mo/);
	assert.match(lines[1] ?? "", /allowance 3×/);
	assert.match(lines[1] ?? "", /7\.33B → 22\.00B tokens\/mo/);
});

it("scales Synthetic model allowances to the Standard plan and sorts by $ per 1M tokens", () => {
	const values = syntheticModelValues(synthFixture(), findPlan(SYNTHETIC_PLANS, "standard"));
	assert.equal(values.length, 9);
	// GPT-OSS-120B: Go reference 2.20B tokens / $61 → Standard 3.33× → 7.33B tokens, $203.33 value.
	const gpt = values.find((v) => v.model.slug === "openai/gpt-oss-120b");
	assert.ok(gpt !== undefined);
	assert.equal(Math.round(gpt.allowanceTokens), Math.round(2.2e9 * (10 / 3)));
	assert.equal(Math.round(gpt.apiUsd), Math.round(61 * (10 / 3)));
	assert.equal(Math.round(gpt.usdPer1M * 1000) / 1000, 0.028);
	// Cheapest per 1M tokens first.
	for (let i = 1; i < values.length; i += 1) {
		assert.ok(values[i - 1].usdPer1M <= values[i].usdPer1M);
	}
	assert.equal(values[0]?.model.slug, "openai/gpt-oss-120b");
});

it("builds the plan ladder with the current plans marked", () => {
	const rows = planLadder(goFixture(), synthFixture());
	assert.deepEqual(
		rows.map((row) => `${row.provider}-${row.plan.id}`),
		["opencode-go-go", "opencode-go-go-plus", "synthetic-go", "synthetic-standard", "synthetic-big"],
	);
	assert.deepEqual(
		rows.filter((row) => row.current).map((row) => `${row.provider}-${row.plan.id}`),
		["opencode-go-go", "synthetic-standard"],
	);
	assert.match(rows[0]?.provides ?? "", /34 models/);
	assert.match(rows[0]?.provides ?? "", /GLM-5\.3 \$200\/mo/);
	assert.match(rows[1]?.provides ?? "", /GLM-5\.3 \$400\/mo/);
	assert.match(rows[3]?.provides ?? "", /7\.33B tokens\/mo/);
	assert.match(rows[4]?.provides ?? "", /22\.00B tokens\/mo/);
});
