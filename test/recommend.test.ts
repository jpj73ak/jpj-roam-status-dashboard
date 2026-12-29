// Tests for the "Top Pick Now" logic: the research capability lookup, per-provider route status (quota, peak,
// rate limit, wait times), the DeepSeek verdict (use / peak / wait / unavailable), fallback ranking and language
// profile weighting, and exclusion of training-data Contributor models.

import assert from "node:assert/strict";
import { it } from "node:test";
import type { GoModelInfo, HostAgent, OpenCodeGoInfo, SyntheticInfo, SyntheticModelInfo } from "../contract.ts";
import { referenceGoModels } from "../go-models.ts";
import {
	capabilityFor,
	collectInUseModels,
	computeRecommendation,
	goRoute,
	MODEL_RESEARCH,
	modelKey,
	PREFERRED_MODEL,
	PROFILE_LABELS,
	pickFallbacks,
	syntheticRoute,
	WORK_LANGUAGES,
} from "../recommend.ts";
import { referenceSyntheticModels } from "../synthetic-models.ts";

/** Tuesday 2026-12-29 02:30 UTC — inside DeepSeek's 01:00–04:00 UTC weekday peak window. */
const PEAK_TIME = Date.parse("2026-12-29T02:30:00.000Z");
/** Tuesday 2026-12-29 05:00 UTC — outside every DeepSeek peak window (flat rate). */
const FLAT_TIME = Date.parse("2026-12-29T05:00:00.000Z");

function baseGo(nowMs: number, overrides: Partial<OpenCodeGoInfo> = {}): OpenCodeGoInfo {
	return {
		configured: true,
		ok: true,
		rolling: { status: "ok", percent: 0, resetsAt: "2026-12-29T05:19:22.000Z" },
		weekly: { status: "ok", percent: 46, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 47, resetsAt: "2027-01-23T20:51:03.000Z" },
		monthlyStartMs: null,
		models: referenceGoModels(nowMs),
		recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
		modelsLive: false,
		limitsNote: "",
		checkedAt: "2026-12-29T02:30:00.000Z",
		durationMs: 5,
		error: "",
		...overrides,
	};
}

function baseSynth(overrides: Partial<SyntheticInfo> = {}): SyntheticInfo {
	return {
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
		modelsLive: false,
		limitsNote: "",
		checkedAt: "2026-12-29T02:30:00.000Z",
		durationMs: 5,
		error: "",
		...overrides,
	};
}

function withWindow(synth: SyntheticInfo, id: string, patch: Record<string, unknown>): SyntheticInfo {
	return {
		...synth,
		windows: synth.windows.map((w) => (w.id === id ? { ...w, ...patch } : w)),
	};
}

function localClock(atMs: number): string {
	const d = new Date(atMs);
	return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

it("researches coding capability of every provider model by id, slug or display name", () => {
	const deepseekId = capabilityFor(["deepseek-v4.1-flash"]);
	const deepseekSlug = capabilityFor(["deepseek-ai/DeepSeek-V4.1-Flash-1214"]);
	const deepseekName = capabilityFor(["DeepSeek V4.1 Flash 1214"]);
	assert.equal(deepseekId.known, true);
	assert.equal(deepseekId.score, deepseekSlug.score);
	assert.equal(deepseekId.score, deepseekName.score);
	assert.ok(deepseekId.score >= 80 && deepseekId.score <= 90, `unexpected DeepSeek score ${deepseekId.score}`);
	assert.match(deepseekId.basis, /AA coding-agent 49/);
	assert.match(deepseekId.basis, /Design Arena code 1382/);
	assert.match(deepseekId.note, /coding agents/);

	const kimi = capabilityFor(["moonshotai/Kimi-K3.1-Pro"]);
	assert.ok(kimi.score > deepseekId.score);
	assert.match(kimi.basis, /Design Arena code 1408/);
	const glm47 = capabilityFor(["zai-org/GLM-4.7-Flash", "GLM 4.7 Flash"]);
	assert.equal(glm47.known, true);
	assert.ok(glm47.score < deepseekId.score);

	// Quantization suffixes and org prefixes don't matter; unknown models default to a mid-range 50.
	assert.equal(capabilityFor(["Qwen/Qwen3.8-27B-FP8"]).score, capabilityFor(["hf:Qwen/Qwen3.8-27B"]).score);
	const unknown = capabilityFor(["brand-new-model-2027"]);
	assert.equal(unknown.known, false);
	assert.equal(unknown.score, 50);

	// Every non-training reference model on both providers has a research entry (live catalog updates aside).
	for (const m of referenceGoModels(PEAK_TIME)) {
		if (m.training) continue;
		assert.equal(capabilityFor([m.id, m.name, m.description]).known, true, `Go model without research: ${m.id}`);
	}
	for (const m of referenceSyntheticModels()) {
		assert.equal(
			capabilityFor([m.slug, m.name, m.id, m.description]).known,
			true,
			`Synthetic model without research: ${m.slug}`,
		);
	}
	for (const row of MODEL_RESEARCH) {
		assert.notEqual(row.note, "");
		assert.ok(row.name !== "");
	}
	assert.equal(modelKey("hf:zai-org/GLM-5.3-Flash"), "glm53flash");
	assert.equal(modelKey("DeepSeek V4.1 Flash 12/14"), "14"); // slash in a name: the full key still matches
	assert.equal(capabilityFor(["DeepSeek V4.1 Flash 12/14"]).name, "DeepSeek V4.1 Flash 1214");
});

it("recommends DeepSeek on Synthetic right now while OpenCode Go is in a peak window", () => {
	const rec = computeRecommendation(baseGo(PEAK_TIME), baseSynth(), PEAK_TIME);
	assert.equal(rec.verdict, "use");
	assert.equal(rec.level, "ok");
	assert.equal(rec.badge, "USE DEEPSEEK NOW");
	assert.equal(rec.preferredName, PREFERRED_MODEL.name);
	assert.match(rec.headline, /DeepSeek V4\.1 Flash 1214/);
	assert.match(rec.headline, /Synthetic Go/);
	assert.match(rec.detail, /no peak multiplier applies on Synthetic/);
	assert.match(rec.detail, /OpenCode Go: 2× pricing is active until/);
	assert.match(rec.pickHint, /Synthetic → syn:large:text/);
	assert.match(rec.pickHint, /hf:deepseek-ai\/DeepSeek-V4\.1-Flash-1214/);
	assert.equal(rec.bestRoute?.provider, "synthetic");
	assert.equal(rec.waitMs, 0);

	// Routes: Synthetic healthy, OpenCode Go at 2× but still usable, with the peak-end countdown.
	assert.equal(rec.routes.length, 2);
	const synthRoute = rec.routes.find((r) => r.provider === "synthetic");
	const goRouteInfo = rec.routes.find((r) => r.provider === "opencode-go");
	assert.ok(synthRoute !== undefined);
	assert.ok(goRouteInfo !== undefined);
	assert.equal(synthRoute.status, "ok");
	assert.equal(synthRoute.statusLabel, "USE NOW");
	assert.equal(synthRoute.usableNow, true);
	assert.equal(synthRoute.peakFactor, 1);
	assert.match(synthRoute.rateText, /\$0\.06 \/ \$0\.30 per M on the plan/);
	assert.match(synthRoute.rateText, /usage-based \$0\.60 \/ \$1\.20/);
	assert.match(synthRoute.usageText, /Plan \/ week 20% used/);
	assert.match(synthRoute.usageText, /811M\/mo Go allowance/);
	assert.deepEqual(synthRoute.pickIds.slice(0, 2), ["syn:large:text", "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214"]);

	assert.equal(goRouteInfo.status, "peak");
	assert.equal(goRouteInfo.statusLabel, "PEAK 2×");
	assert.equal(goRouteInfo.peakFactor, 2);
	assert.equal(goRouteInfo.usableNow, true);
	assert.equal(goRouteInfo.waitReason, "peak pricing ends");
	assert.ok(goRouteInfo.waitMs > 0);
	// 02:30 UTC -> 04:00 UTC = 90 minutes.
	assert.equal(goRouteInfo.waitMs, 90 * 60_000);
	assert.match(goRouteInfo.detail, /2× pricing is active until 04:00 \(in 1h 30m\)/);
	assert.match(goRouteInfo.rateText, /\$0\.15 \/ \$0\.60 per M \(2× now\)/);
	assert.match(goRouteInfo.usageText, /5h 0% · weekly 46% · monthly 47%/);
});

it("picks flat-rate OpenCode Go when Synthetic's plan is nearly used up", () => {
	const synth = withWindow(baseSynth(), "planWeekly", { usedPercent: 95, used: 95 });
	const rec = computeRecommendation(baseGo(FLAT_TIME), synth, FLAT_TIME);
	assert.equal(rec.verdict, "use");
	assert.equal(rec.bestRoute?.provider, "opencode-go");
	assert.match(rec.pickHint, /OpenCode Go → deepseek-v4\.1-flash/);
	assert.match(rec.detail, /Plan \/ week is 95% used/);

	const synthRoute = rec.routes.find((r) => r.provider === "synthetic");
	const goRouteInfo = rec.routes.find((r) => r.provider === "opencode-go");
	assert.equal(synthRoute?.status, "quota");
	assert.equal(synthRoute?.usableNow, false);
	assert.equal(synthRoute?.waitReason, "plan regen");
	assert.equal(synthRoute?.waitMs, 0); // the 02:56:24 regen already passed at 05:00 -> no wait
	assert.equal(synthRoute?.waitUntilMs, 0);
	assert.equal(goRouteInfo?.status, "ok");
	assert.equal(goRouteInfo?.peakFactor, 1);
	assert.match(goRouteInfo?.detail ?? "", /All shared meters are healthy/);
	assert.match(goRouteInfo?.detail ?? "", /\$100\/mo model cap is left/);

	// At 02:30 the same Synthetic window regens at 02:56:24, i.e. in 26m 24s.
	const early = computeRecommendation(baseGo(FLAT_TIME), synth, PEAK_TIME);
	const earlySynth = early.routes.find((r) => r.provider === "synthetic");
	assert.equal(earlySynth?.status, "quota");
	assert.equal(earlySynth?.waitMs, 26 * 60_000 + 24_000);
	assert.equal(localClock(earlySynth?.waitUntilMs ?? 0), localClock(Date.parse("2026-12-29T02:56:24.000Z")));
	assert.equal(earlySynth?.waitUntilMs, Date.parse("2026-12-29T02:56:24.000Z"));
	assert.match(earlySynth?.detail ?? "", /next regen at 02:56 \(in 26m 24s\)/);
});

it("suggests using DeepSeek at peak pricing, or waiting, when the flat-rate routes are not available", () => {
	const fullSynth = withWindow(baseSynth(), "planWeekly", {
		usedPercent: 100,
		used: 100,
		limited: true,
		resetsAt: "2026-12-29T03:10:00.000Z",
	});
	// Synthetic limited, OpenCode Go in peak: usable at 2× with the flat-rate countdown.
	const peak = computeRecommendation(baseGo(PEAK_TIME), fullSynth, PEAK_TIME);
	assert.equal(peak.verdict, "use-peak");
	assert.equal(peak.level, "tip");
	assert.equal(peak.badge, "PEAK 2× FOR 1h 30m");
	assert.match(peak.headline, /available on OpenCode Go, but at 2× pricing for 1h 30m/);
	assert.match(peak.detail, /Flat rate returns at 04:00/);
	assert.equal(peak.bestRoute?.provider, "opencode-go");
	assert.equal(peak.waitMs, 90 * 60_000);
	assert.equal(peak.waitUntilText, localClock(Date.parse("2026-12-29T04:00:00.000Z")));
	assert.match(peak.pickHint, /OpenCode Go → deepseek-v4\.1-flash/);
	const synthRoute = peak.routes.find((r) => r.provider === "synthetic");
	assert.equal(synthRoute?.status, "limited");
	assert.equal(synthRoute?.statusLabel, "PLAN / WEEK LIMITED");
	assert.equal(synthRoute?.waitReason, "plan regen");
	assert.equal(synthRoute?.waitMs, 40 * 60_000); // 02:30 -> 03:10

	// Both providers blocked: Synthetic limited (regen in 40m) and OpenCode Go's 5-hour meter rate-limited
	// (reset in 2h 49m 22s). Wait for the soonest reset; nothing else is usable meanwhile.
	const limitedGo = baseGo(PEAK_TIME, {
		rolling: { status: "rate-limited", percent: 100, resetsAt: "2026-12-29T05:19:22.000Z" },
	});
	const wait = computeRecommendation(limitedGo, fullSynth, PEAK_TIME);
	assert.equal(wait.verdict, "wait");
	assert.equal(wait.level, "warn");
	assert.equal(wait.badge, "WAIT 40m 00s");
	assert.match(wait.headline, /Wait 40m 00s for DeepSeek V4\.1 Flash 1214 — plan regen at 03:10/);
	assert.match(wait.detail, /Synthetic Go: Plan \/ week is 100% used/);
	assert.match(wait.detail, /OpenCode Go: 5-hour meter is rate-limited — resets at 05:19 \(in 2h 49m\)/);
	assert.deepEqual(wait.picks, []);
	assert.equal(wait.bestRoute, null);
	assert.equal(wait.pickHint, "");
	assert.equal(wait.waitMs, 40 * 60_000);
	assert.equal(wait.waitUntilText, localClock(Date.parse("2026-12-29T03:10:00.000Z")));
	const goRow = wait.routes.find((r) => r.provider === "opencode-go");
	assert.equal(goRow?.status, "limited");
	assert.equal(goRow?.statusLabel, "RATE LIMITED (5-hour)");
	assert.equal(goRow?.waitMs, 2 * 3600_000 + 49 * 60_000 + 22_000);

	// Synthetic limited + DeepSeek's own OpenCode Go cap nearly used up: other Go models are still usable,
	// so the wait verdict points at the best fallback meanwhile.
	const cappedGo = baseGo(PEAK_TIME);
	const capModel = cappedGo.models.find((m) => m.id === "deepseek-v4.1-flash") as GoModelInfo;
	const cappedGoSnap: OpenCodeGoInfo = {
		...cappedGo,
		models: cappedGo.models.map((m) => (m.id === "deepseek-v4.1-flash" ? { ...capModel, piMonthSpendUsd: 90 } : m)),
	};
	const waitWithFallback = computeRecommendation(
		cappedGoSnap,
		withWindow(fullSynth, "planWeekly", { usedPercent: 100, limited: false, resetsAt: "2026-12-29T03:10:00.000Z" }),
		PEAK_TIME,
	);
	assert.equal(waitWithFallback.verdict, "wait");
	assert.equal(waitWithFallback.waitMs, 40 * 60_000);
	assert.ok(waitWithFallback.picks.length > 0);
	assert.match(waitWithFallback.detail, /In the meantime, the best next choice is .+ on OpenCode Go below\./);
	assert.equal(waitWithFallback.routes.find((r) => r.provider === "opencode-go")?.status, "quota");
});

it("reports DeepSeek as unavailable when neither provider is configured", () => {
	const off = computeRecommendation(
		baseGo(PEAK_TIME, { configured: false, ok: false, error: "" }),
		baseSynth({ configured: false, ok: false, error: "" }),
		PEAK_TIME,
	);
	assert.equal(off.verdict, "unavailable");
	assert.equal(off.level, "urgent");
	assert.equal(off.badge, "DEEPSEEK NOT AVAILABLE");
	assert.equal(off.bestRoute, null);
	assert.deepEqual(off.picks, []);
	assert.deepEqual(
		off.routes.map((r) => r.status),
		["unconfigured", "unconfigured"],
	);
	assert.equal(off.routes[0]?.statusLabel, "NOT CONFIGURED");
	assert.match(off.detail, /Configure Synthetic or OpenCode Go/);

	// A failed fetch (not unconfigured) is an error status, not "not offered".
	const errors = computeRecommendation(
		baseGo(PEAK_TIME, { ok: false, error: "HTTP 500" }),
		baseSynth({ ok: true, error: "" }),
		PEAK_TIME,
	);
	assert.equal(errors.verdict, "use");
	assert.equal(errors.bestRoute?.provider, "synthetic");
	assert.equal(errors.routes.find((r) => r.provider === "opencode-go")?.status, "error");
	assert.match(errors.detail, /OpenCode Go request failed: HTTP 500/);

	// A provider that doesn't list the model at all says so.
	const missingGo = baseGo(PEAK_TIME, {
		models: referenceGoModels(PEAK_TIME).filter((m) => !m.id.startsWith("deepseek-v4.1-flash")),
	});
	const missing = computeRecommendation(missingGo, baseSynth(), PEAK_TIME);
	assert.equal(missing.routes.find((r) => r.provider === "opencode-go")?.status, "missing");
	assert.equal(missing.routes.find((r) => r.provider === "opencode-go")?.statusLabel, "NOT OFFERED");
	assert.equal(missing.verdict, "use");
});

it("flags a model's own cap or allowance when it is nearly used up", () => {
	const go = baseGo(FLAT_TIME);
	const capModel = go.models.find((m) => m.id === "deepseek-v4.1-flash");
	assert.ok(capModel !== undefined);
	const nearlyCapped = goRoute(
		{ ...go, models: [{ ...capModel, piMonthSpendUsd: 90 }] },
		{ ...capModel, piMonthSpendUsd: 90 },
		FLAT_TIME,
	);
	assert.equal(nearlyCapped.status, "quota");
	assert.equal(nearlyCapped.statusLabel, "MODEL CAP HIGH");
	assert.equal(nearlyCapped.usableNow, false);
	assert.match(nearlyCapped.detail, /~90% of its \$100\/mo model cap/);
	assert.equal(nearlyCapped.waitReason, "monthly billing reset");
	assert.equal(nearlyCapped.waitUntilMs, Date.parse("2027-01-23T20:51:03.000Z"));

	const synth = baseSynth();
	const synthModel = synth.models.find((m) => m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.ok(synthModel !== undefined);
	const nearlyBlocked = syntheticRoute(synth, { ...synthModel, piMonthTokens: 0.9 * 811e6 }, PEAK_TIME);
	assert.equal(nearlyBlocked.status, "quota");
	assert.equal(nearlyBlocked.statusLabel, "ALLOWANCE HIGH");
	assert.equal(nearlyBlocked.usableNow, false);
	assert.match(nearlyBlocked.detail, /90% of its 811M\/mo Go allowance is used in Pi/);
	assert.ok(nearlyBlocked.headroom <= 0.1);
});

it("ranks fallback picks by score, drops training models and keeps one model per family", () => {
	const rec = computeRecommendation(baseGo(FLAT_TIME), baseSynth(), FLAT_TIME);
	assert.ok(rec.picks.length >= 2 && rec.picks.length <= 4);
	for (let i = 1; i < rec.picks.length; i++) {
		assert.ok((rec.picks[i - 1]?.score ?? 0) >= (rec.picks[i]?.score ?? 0), "picks are sorted by score");
	}
	for (const pick of rec.picks) {
		assert.ok(!/contributor/i.test(pick.name), `training model leaked into picks: ${pick.name}`);
		assert.ok(!pick.modelId.startsWith("deepseek-v4.1-flash"), "preferred model must not appear as a fallback");
		assert.ok(pick.capability > 0 && pick.capability <= 100);
		assert.ok(pick.economy > 0 && pick.economy <= 100);
		assert.ok(pick.headroom > 0 && pick.headroom <= 1);
		assert.notEqual(pick.pickHint, "");
		assert.notEqual(pick.basis, "");
		assert.notEqual(pick.headline, "");
	}
	// Families are distinct: SubQ Savant 1.4 and 1.5, or a model and its -fast variant, never both appear.
	const families = rec.picks.map((p) =>
		p.name
			.toLowerCase()
			.replace(/\bfast\b/g, "")
			.replace(/\d+(?:\.\d+)*/g, "")
			.replace(/[^a-z]+/g, " ")
			.trim(),
	);
	assert.equal(new Set(families).size, families.length);

	// Language summaries cover the owner's five languages, each with a concrete pick.
	assert.deepEqual(
		rec.languageBest.map((l) => l.profile),
		[...WORK_LANGUAGES],
	);
	for (const lb of rec.languageBest) {
		assert.ok(lb.pick !== null);
		assert.equal(lb.label, PROFILE_LABELS[lb.profile]);
	}
	assert.equal(rec.profile, "general");
	assert.equal(rec.profileLabel, "All-round");
	assert.match(rec.scoringNote, /Design Arena/);
});

it("weights coding strength more for Rust and quota economy more for TypeScript/JavaScript", () => {
	// A strong-but-pricey model (Kimi K3.1 Pro on OpenCode Go) vs a cheap moderate one (GLM 4.7 Flash on Synthetic).
	const go = baseGo(FLAT_TIME, {
		rolling: { status: "ok", percent: 0, resetsAt: "2026-12-29T06:00:00.000Z" },
		weekly: { status: "ok", percent: 0, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 0, resetsAt: "2027-01-23T20:51:03.000Z" },
		models: referenceGoModels(FLAT_TIME).filter((m) => m.id === "kimi-k3.1-pro"),
	});
	const synth = baseSynth({
		windows: withWindow(baseSynth(), "planWeekly", { usedPercent: 0, used: 0 }).windows,
		models: referenceSyntheticModels().filter((m) => m.slug === "zai-org/GLM-4.7-Flash"),
	});
	const rust = pickFallbacks(go, synth, FLAT_TIME, "rust");
	const ts = pickFallbacks(go, synth, FLAT_TIME, "typescript");
	assert.equal(rust[0]?.modelId, "kimi-k3.1-pro");
	assert.equal(ts[0]?.modelId, "hf:zai-org/GLM-4.7-Flash");
	const js = pickFallbacks(go, synth, FLAT_TIME, "javascript");
	assert.equal(js[0]?.modelId, "hf:zai-org/GLM-4.7-Flash");

	const rec = computeRecommendation(go, synth, FLAT_TIME, "rust");
	assert.equal(rec.profile, "rust");
	assert.match(rec.profileWhy, /strongest coding model/);
	assert.equal(rec.picks[0]?.name, "Kimi K3.1 Pro");
	const tsRec = computeRecommendation(go, synth, FLAT_TIME, "typescript");
	assert.match(tsRec.profileWhy, /web\/full-stack/);
	assert.equal(tsRec.picks[0]?.name, "GLM 4.7 Flash");
});

it("drops headroom as meters fill and excludes peak-penalised routes from the top when a flat one exists", () => {
	const flatGo = baseGo(FLAT_TIME);
	const fullGo = baseGo(FLAT_TIME, {
		weekly: { status: "ok", percent: 88, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 88, resetsAt: "2027-01-23T20:51:03.000Z" },
	});
	const deepseek = flatGo.models.find((m) => m.id === "deepseek-v4.1-flash") as GoModelInfo;
	const healthy = goRoute(flatGo, deepseek, FLAT_TIME);
	const full = goRoute(fullGo, deepseek, FLAT_TIME);
	assert.ok(healthy.headroom > full.headroom + 0.3);
	assert.ok(healthy.economy > 0 && full.economy === healthy.economy);

	// While in peak, DeepSeek's Go economy is penalised by the 2× multiplier.
	const peakModel = baseGo(PEAK_TIME).models.find((m) => m.id === "deepseek-v4.1-flash") as GoModelInfo;
	assert.equal(peakModel.peakFactor, 2);
	const peakGo = goRoute(baseGo(PEAK_TIME), peakModel, PEAK_TIME);
	assert.ok(peakGo.economy < healthy.economy);

	// A model near its own monthly cap gets a low headroom (and the route turns into "quota").
	const synthModel = baseSynth().models.find((m) => m.slug === "zai-org/GLM-5.3-Flash") as SyntheticModelInfo;
	const fresh = syntheticRoute(baseSynth(), synthModel, FLAT_TIME);
	const drained = syntheticRoute(
		baseSynth(),
		{ ...synthModel, piMonthTokens: 0.9 * (synthModel.goTokensPerMonth ?? 1) },
		FLAT_TIME,
	);
	assert.ok(fresh.headroom - drained.headroom >= 0.6);
	assert.equal(drained.status, "quota");
});

function hostAgent(overrides: Partial<HostAgent> & { session: string; provider: string; model: string }): HostAgent {
	return {
		agentThing: overrides.agentThing ?? overrides.session,
		title: overrides.title ?? overrides.session,
		project: overrides.project ?? "Project",
		folder: overrides.folder ?? "/tmp/project",
		status: "offline",
		activity: "",
		rounds: 0,
		busySinceMs: 0,
		pending: 0,
		subagents: 0,
		busyConversations: 0,
		lastActivityMs: FLAT_TIME - 60_000,
		running: false,
		workerPid: null,
		workerMemBytes: null,
		workerCpuPercent: null,
		...overrides,
	};
}

it("shows the models in use now, the top pick now and the best alternative to save", () => {
	const agents: HostAgent[] = [
		hostAgent({ session: "s1", provider: "synthetic", model: "syn:large:text" }),
		hostAgent({ session: "s2", provider: "synthetic", model: "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214" }),
		hostAgent({
			session: "s3",
			provider: "OpenCode Go",
			model: "deepseek-v4.1-flash",
			status: "busy",
			activity: "tools: codemode",
		}),
		hostAgent({ session: "s4", provider: "OpenCode Go", model: "subq-savant-1.5", status: "busy" }),
		hostAgent({ session: "s5", provider: "OpenCode Go", model: "glm-5.3" }),
	];
	const rec = computeRecommendation(baseGo(FLAT_TIME), baseSynth(), FLAT_TIME, "general", agents);

	// Alias and canonical ids of the same model merge into one row per provider, busy first.
	assert.equal(rec.inUse.length, 4);
	assert.equal(rec.inUse[0]?.provider, "opencode-go");
	assert.equal(rec.inUse[0]?.modelId, "deepseek-v4.1-flash");
	assert.equal(rec.inUse[0]?.name, "DeepSeek V4.1 Flash 1214");
	assert.equal(rec.inUse[0]?.sessions, 1);
	assert.equal(rec.inUse[0]?.busy, 1);
	assert.equal(rec.inUse[0]?.isPreferred, true);
	assert.equal(rec.inUse[0]?.status, "ok");
	assert.equal(rec.inUse[1]?.modelId, "subq-savant-1.5");
	const synthDeepSeek = rec.inUse.find(
		(u) => u.provider === "synthetic" && u.modelId === "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214",
	);
	assert.ok(synthDeepSeek !== undefined);
	assert.equal(synthDeepSeek.sessions, 2, "syn:large:text and hf:... are the same model");
	assert.equal(synthDeepSeek.busy, 0);
	assert.equal(synthDeepSeek.offline, 2);
	assert.match(synthDeepSeek.rateText, /^\$0\.06 \/ \$0\.30 per M on the plan$/);

	// Top pick now: the preferred model on the healthy Synthetic route, and it is in use.
	assert.equal(rec.topPick.kind, "preferred");
	assert.equal(rec.topPick.provider, "synthetic");
	assert.equal(rec.topPick.providerLabel, "Synthetic Go");
	assert.equal(rec.topPick.modelId, "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.equal(rec.topPick.name, PREFERRED_MODEL.name);
	assert.equal(rec.topPick.badge, "USE DEEPSEEK NOW");
	assert.equal(rec.topPick.inUse, true);
	assert.equal(rec.topPick.status, "ok");

	// Top alternative to save: a strong, cheap-on-quota model that is not the top pick.
	assert.ok(rec.savePick !== null);
	assert.ok(rec.savePick.capability >= 70);
	assert.notEqual(
		`${rec.savePick.provider}:${rec.savePick.modelId}`,
		`${rec.topPick.provider}:${rec.topPick.modelId}`,
	);
	assert.ok(rec.savePick.economy > 0);
});

it("falls back to the best alternative as the top pick when DeepSeek is not usable, and a different save pick", () => {
	const fullSynth = withWindow(baseSynth(), "planWeekly", {
		usedPercent: 100,
		used: 100,
		limited: true,
		resetsAt: "2026-12-29T03:10:00.000Z",
	});
	const go = baseGo(PEAK_TIME);
	const deepseek = go.models.find((m) => m.id === "deepseek-v4.1-flash") as GoModelInfo;
	const cappedGo: OpenCodeGoInfo = {
		...go,
		models: go.models.map((m) => (m.id === "deepseek-v4.1-flash" ? { ...deepseek, piMonthSpendUsd: 90 } : m)),
	};
	const rec = computeRecommendation(cappedGo, fullSynth, PEAK_TIME);
	assert.equal(rec.verdict, "wait");
	assert.ok(rec.picks.length > 0);
	assert.equal(rec.topPick.kind, "fallback");
	assert.equal(rec.topPick.provider, rec.picks[0]?.provider);
	assert.equal(rec.topPick.modelId, rec.picks[0]?.modelId);
	assert.equal(rec.topPick.name, rec.picks[0]?.name);
	assert.equal(rec.topPick.badge, "BEST FALLBACK NOW");
	assert.equal(rec.topPick.why, rec.headline);
	assert.ok(rec.savePick !== null);
	assert.notEqual(
		`${rec.savePick.provider}:${rec.savePick.modelId}`,
		`${rec.topPick.provider}:${rec.topPick.modelId}`,
		"the save alternative is a different model from the fallback top pick",
	);

	// With no live agents, in-use falls back to each model's active-session count.
	const synth = baseSynth({
		models: referenceSyntheticModels().map((m) =>
			m.slug === "zai-org/GLM-5.3" ? { ...m, activeSessions: 3, lastActivityMs: PEAK_TIME } : m,
		),
	});
	const fallbackInUse = collectInUseModels(baseGo(PEAK_TIME), synth, PEAK_TIME, []);
	assert.equal(fallbackInUse.length, 1);
	assert.equal(fallbackInUse[0]?.provider, "synthetic");
	assert.equal(fallbackInUse[0]?.modelId, "hf:zai-org/GLM-5.3");
	assert.equal(fallbackInUse[0]?.sessions, 3);
	assert.equal(fallbackInUse[0]?.busy, 0);
	assert.equal(fallbackInUse[0]?.offline, 0);
});

function recentUsage(patch: Partial<import("../contract.ts").RecentUsage> = {}) {
	return {
		days: [],
		usd7d: 0,
		requests7d: 0,
		tokens7d: 0,
		usd24h: 0,
		requests24h: 0,
		tokens24h: 0,
		...patch,
	};
}

it("uses headroom, recent use and runway to choose the provider for DeepSeek", () => {
	// Synthetic weekly pool nearly gone and heavily used in the last 24h; OpenCode Go healthy.
	const synthTight = withWindow(baseSynth(), "planWeekly", { usedPercent: 86, used: 86 });
	const synthBusy = {
		...synthTight,
		recent: recentUsage({
			usd7d: 15,
			usd24h: 15,
			tokens7d: 280e6,
			tokens24h: 280e6,
			requests7d: 1691,
			requests24h: 1691,
		}),
	};
	const goHealthy = baseGo(FLAT_TIME, {
		rolling: { status: "ok", percent: 0, resetsAt: "2026-12-29T10:00:00.000Z" },
		weekly: { status: "ok", percent: 30, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 25, resetsAt: "2027-01-23T20:51:03.000Z" },
		recent: recentUsage({ usd7d: 2, usd24h: 0.3, requests7d: 40, requests24h: 5 }),
	});
	const rec = computeRecommendation(goHealthy, synthBusy, FLAT_TIME);
	assert.equal(rec.verdict, "use");
	const synthRoute = rec.routes.find((r) => r.provider === "synthetic");
	const goRouteInfo = rec.routes.find((r) => r.provider === "opencode-go");
	assert.ok(synthRoute !== undefined && goRouteInfo !== undefined);
	assert.ok(goRouteInfo.safety > synthRoute.safety, "the healthier route has the higher safety score");
	assert.equal(rec.bestRoute?.provider, "opencode-go");
	assert.equal(rec.topPick.kind, "preferred");
	assert.equal(rec.topPick.provider, "opencode-go");
	assert.match(rec.detail, /Picked OpenCode Go by safety/);
	assert.match(synthRoute.runwayText, /Past the 80% planning line/);
	assert.equal(synthRoute.runwayDays, 0);
	assert.match(synthRoute.availableText, /Plan \/ week: 14% left/);
	assert.match(synthRoute.availableText, /allowance: .* left/i);
	assert.match(synthRoute.recentText, /Last 7d: 280M tokens/);
	assert.match(synthRoute.recentText, /last 24h: 280M tokens/);
	assert.match(goRouteInfo.availableText, /weekly 70% left/);
	assert.match(goRouteInfo.availableText, /\$100 left|cap \$100\.00 of \$100 left/);
	assert.match(goRouteInfo.recentText, /Last 7d: 40 req · \$2\.00/);
	assert.ok(goRouteInfo.runwayText.length > 0);
	assert.ok(goRouteInfo.safety > 0 && goRouteInfo.safety <= 100);
	assert.ok(synthRoute.safety < goRouteInfo.safety);

	// Synthetic healthy: its larger headroom and steady burn win.
	const synthComfy = {
		...withWindow(baseSynth(), "planWeekly", { usedPercent: 30, used: 30 }),
		recent: recentUsage({ usd7d: 1, usd24h: 0.1, tokens7d: 12e6, tokens24h: 2e6, requests7d: 20, requests24h: 3 }),
	};
	const goTight = baseGo(FLAT_TIME, {
		weekly: { status: "ok", percent: 86, resetsAt: "2027-01-04T00:00:00.000Z" },
		recent: recentUsage({ usd7d: 30, requests7d: 300 }),
	});
	const reverse = computeRecommendation(goTight, synthComfy, FLAT_TIME);
	assert.equal(reverse.bestRoute?.provider, "synthetic");
	assert.match(reverse.detail, /Picked Synthetic Go by safety/);
	const reverseSynth = reverse.routes.find((r) => r.provider === "synthetic");
	assert.match(reverseSynth?.runwayText ?? "", /Steady|regenerates|hits 80%/);
});

it("tracks recent week usage and 7-day spend on models", () => {
	const deepseek = baseGo(FLAT_TIME).models.find((m) => m.id === "deepseek-v4.1-flash");
	assert.ok(deepseek !== undefined);
	assert.equal(typeof deepseek.pi7dSpendUsd, "number");
	assert.equal(typeof deepseek.pi7dRequests, "number");
	const synthModel = baseSynth().models.find((m) => m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.ok(synthModel !== undefined);
	assert.equal(typeof synthModel.pi7dTokens, "number");
	assert.equal(typeof synthModel.pi7dUsd, "number");
	assert.equal(typeof synthModel.pi7dRequests, "number");
	const recent = baseGo(FLAT_TIME).recent;
	assert.equal(recent.days.length, 0, "test fixtures default to an empty recent-usage placeholder");
});

it("includes Blood as a language profile alongside the existing languages", () => {
	assert.ok(WORK_LANGUAGES.includes("blood"));
	assert.equal(PROFILE_LABELS.blood, "Blood");
	const rec = computeRecommendation(baseGo(FLAT_TIME), baseSynth(), FLAT_TIME, "blood");
	assert.equal(rec.profileLabel, "Blood");
	assert.equal(rec.languageBest.length, 6);
	assert.ok(rec.languageBest.some((lb) => lb.profile === "blood" && lb.pick !== null));
	assert.ok(pickFallbacks(baseGo(FLAT_TIME), baseSynth(), FLAT_TIME, "blood").length > 0);
	// Blood weights coding strength highly, like Rust.
	assert.match(rec.profileWhy, /compile-time checked systems language/i);
});

it("ranks picks by work categories and recommends a workload-specific top pick", () => {
	const goOpen = baseGo(FLAT_TIME, {
		rolling: { status: "ok", percent: 0, resetsAt: "2026-12-29T10:00:00.000Z" },
		weekly: { status: "ok", percent: 0, resetsAt: "2027-01-04T00:00:00.000Z" },
		monthly: { status: "ok", percent: 0, resetsAt: "2027-01-23T20:51:03.000Z" },
	});
	const base = computeRecommendation(goOpen, baseSynth(), FLAT_TIME);
	assert.deepEqual(base.workCategories, []);
	assert.equal(base.workBest.length, 4);
	assert.deepEqual(
		base.workBest.map((w) => w.category),
		["agent", "research", "graphics", "music"],
	);
	assert.ok(base.workBest.every((w) => w.pick !== null));
	assert.equal(base.workBestPick, null);
	assert.equal(base.topPick.kind, "preferred");

	const music = computeRecommendation(goOpen, baseSynth(), FLAT_TIME, "general", [], ["music"]);
	assert.deepEqual(music.workCategories, ["music"]);
	assert.match(music.workWhy, /creative/);
	assert.ok(music.workBestPick !== null);
	assert.match(music.workBestPick?.workText ?? "", /Fit for Music/);
	assert.ok(music.picks.every((p) => p.workText.includes("Fit for Music")));
	assert.equal(music.topPick.kind, "workload");
	assert.equal(music.topPick.name, "Kimi K3");
	assert.equal(music.topPick.badge, "BEST FOR MUSIC");
	assert.match(music.detail, /For Music the best fit right now is Kimi K3/);

	// Agent programming keeps DeepSeek as the pick (it is strong at agent work and cheaper).
	const agent = computeRecommendation(goOpen, baseSynth(), FLAT_TIME, "general", [], ["agent"]);
	assert.equal(agent.topPick.kind, "preferred");
	assert.equal(agent.topPick.name, PREFERRED_MODEL.name);
	assert.equal(agent.workBestPick?.name, PREFERRED_MODEL.name);

	// Selecting two categories averages their fit and is reflected in the picks.
	const both = computeRecommendation(goOpen, baseSynth(), FLAT_TIME, "general", [], ["agent", "research"]);
	assert.deepEqual(both.workCategories, ["agent", "research"]);
	assert.ok((both.workBestPick?.workScore ?? 0) > 0);
	assert.ok(both.workBestPick !== null);
});
