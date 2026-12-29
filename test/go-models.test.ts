// Tests for OpenCode Go per-model limits, peak-rate parsing, local usage aggregation and model-switch advice.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import {
	collectGoLocalModelStats,
	collectOpenCodeGo,
	OPENCODE_GO_MODELS_URL,
	OPENCODE_GO_USAGE_URL,
} from "../collect.ts";
import type { OpenCodeGoInfo } from "../contract.ts";
import {
	computeGoAdvice,
	GO_MODEL_REFERENCE,
	modelRowAdvice,
	monthlyWindowStartMs,
	parseOpenCodeGoModels,
	peakInfoFromMultipliers,
	referenceGoModels,
} from "../go-models.ts";

const MONDAY_PEAK = Date.parse("2026-12-28T02:00:00.000Z"); // Monday 02:00 UTC (inside 01:00–04:00 UTC peak)
const MONDAY_OFF_PEAK = Date.parse("2026-12-28T05:00:00.000Z"); // Monday 05:00 UTC (between peak windows)

function byId(models: OpenCodeGoInfo["models"], id: string) {
	const found = models.find((m) => m.id === id);
	assert.ok(found !== undefined, `expected model ${id} in catalog`);
	return found;
}

function baseGo(nowMs: number): OpenCodeGoInfo {
	return {
		configured: true,
		ok: true,
		rolling: { status: "ok", percent: 12, resetsAt: new Date(nowMs + 3600_000).toISOString() },
		weekly: { status: "ok", percent: 4, resetsAt: new Date(nowMs + 3 * 86400_000).toISOString() },
		monthly: { status: "ok", percent: 24, resetsAt: new Date(nowMs + 20 * 86400_000).toISOString() },
		monthlyStartMs: nowMs - 10 * 86400_000,
		models: referenceGoModels(nowMs),
		recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
		modelsLive: true,
		limitsNote: "",
		checkedAt: new Date(nowMs).toISOString(),
		durationMs: 50,
		error: "",
	};
}

function withActiveModel(go: OpenCodeGoInfo, id: string, patch: Partial<OpenCodeGoInfo["models"][number]> = {}) {
	const models = go.models.map((m) =>
		m.id === id ? { ...m, activeSessions: 2, ...patch } : { ...m, activeSessions: 0 },
	);
	return { ...go, models };
}

it("reference catalog matches every screenshot model and its limits/rates", () => {
	assert.equal(GO_MODEL_REFERENCE.length, 34);
	assert.equal(new Set(GO_MODEL_REFERENCE.map((r) => r.id)).size, 34);
	const models = referenceGoModels(MONDAY_PEAK);
	assert.equal(byId(models, "kimi-k3").est5hGo, 98);
	assert.equal(byId(models, "kimi-k3").est5hGoPlus, 392);
	assert.equal(byId(models, "kimi-k3").monthlyLimitGo, 15);
	assert.equal(byId(models, "glm-5.3").monthlyLimitGo, 200);
	assert.equal(byId(models, "glm-5.3").est5hGo, 2640);
	assert.equal(byId(models, "deepseek-v4.1-flash").est5hGo, 43300);
	assert.equal(byId(models, "deepseek-v4.1-flash").monthlyLimitGo, 100);
	assert.equal(byId(models, "hy4-flash").est5hGo, 60700);
	assert.equal(byId(models, "hy4-flash").inputPerM, 0.07);
	assert.equal(byId(models, "minimax-m3.1-flash").est5hGoPlus, 15500);
	assert.equal(byId(models, "subq-savant-1.5").est5hGo, 7020);
	assert.match(byId(models, "deepseek-v4.1-flash").description, /December 14 update of DeepSeek V4\.1 Flash/);
	const beam = byId(models, "beam-contributor");
	assert.equal(beam.unlimited, true);
	assert.equal(beam.training, true);
	assert.equal(beam.monthlyLimitGo, null);
});

it("evaluates peak multipliers against UTC day/hour windows", () => {
	const ref = GO_MODEL_REFERENCE.find((r) => r.id === "deepseek-v4.1-flash");
	assert.ok(ref !== undefined);
	const peak = peakInfoFromMultipliers(ref.multipliers, MONDAY_PEAK);
	assert.equal(peak.peakFactor, 2);
	assert.equal(peak.maxPeakFactor, 2);
	assert.match(peak.peakSchedule, /Mon–Fri/);
	assert.match(peak.peakSchedule, /01:00–04:00/);
	assert.equal(peakInfoFromMultipliers(ref.multipliers, MONDAY_OFF_PEAK).peakFactor, 1);
	assert.equal(peakInfoFromMultipliers(ref.multipliers, Date.parse("2026-12-26T02:00:00Z")).peakFactor, 1);
	assert.equal(peakInfoFromMultipliers(null, MONDAY_PEAK).maxPeakFactor, 1);
});

it("parses live /models, merges reference 5h estimates, estimates new models and applies local stats", () => {
	const stats = new Map([
		[
			"glm-5.3",
			{
				monthSpendUsd: 4.25,
				spend5hUsd: 0.5,
				monthRequests: 42,
				spend7dUsd: 1.5,
				requests7d: 12,
				activeSessions: 3,
				lastActivityMs: 123,
			},
		],
	]);
	const models = parseOpenCodeGoModels(
		{
			data: [
				{
					id: "glm-5.3",
					name: "GLM-5.3",
					type: "chat",
					family: "glm",
					description: "Flagship GLM model for long-horizon coding",
					limit: { context: 1000000 },
					cost: { text: { input: { price: 1.5, cache: { read: 0.3 } }, output: { price: 4.5 } } },
					go: { monthly_usage: { go: 210, "go-plus": 420 }, training: false, zdr: true, featured: true },
				},
				{
					id: "brand-new-coder",
					name: "Brand New Coder",
					type: "chat",
					limit: { context: 500000 },
					cost: { text: { input: { price: 0.2 }, output: { price: 0.6 } } },
					go: { monthly_usage: { go: 40, "go-plus": 120 }, training: false, zdr: true },
				},
				{
					id: "jev-decision",
					name: "Decision Model",
					type: "decision",
					cost: { text: { input: { price: 0.04 }, output: { price: 0 } } },
					go: { monthly_usage: { go: 10, "go-plus": 40 }, training: false },
				},
			],
		},
		MONDAY_PEAK,
		stats,
	);
	assert.equal(models.length, 2);
	const glm = byId(models, "glm-5.3");
	assert.equal(glm.inputPerM, 1.5);
	assert.equal(glm.monthlyLimitGo, 210);
	assert.equal(glm.est5hGo, 2640, "keeps reference est. 5h for listed models");
	assert.equal(glm.est5hEstimated, false);
	assert.equal(glm.description, "Flagship GLM model for long-horizon coding");
	assert.equal(glm.piMonthSpendUsd, 4.25);
	assert.equal(glm.pi7dSpendUsd, 1.5);
	assert.equal(glm.pi7dRequests, 12);
	assert.equal(glm.activeSessions, 3);
	const fresh = byId(models, "brand-new-coder");
	assert.equal(fresh.est5hEstimated, true);
	assert.ok(fresh.est5hGo > 1000);
	assert.throws(() => parseOpenCodeGoModels({}, MONDAY_PEAK), /data list/);
});

it("computes billing month start from monthly reset timestamp", () => {
	assert.equal(monthlyWindowStartMs("2027-01-23T20:51:03.000Z"), Date.parse("2026-12-23T20:51:03.000Z"));
	assert.equal(monthlyWindowStartMs("not a date"), null);
});

it("advises NO SWITCH NEEDED when meters are healthy on an efficient model", () => {
	const go = withActiveModel(baseGo(MONDAY_OFF_PEAK), "hy4-flash", { pi5hSpendUsd: 0.3 });
	const advice = computeGoAdvice(go, MONDAY_OFF_PEAK);
	assert.equal(advice.level, "ok");
	assert.equal(advice.badge, "NO SWITCH NEEDED");
});

it("advises switching off DeepSeek during active 2× peak window to non-peak models", () => {
	const go = withActiveModel(baseGo(MONDAY_PEAK), "deepseek-v4.1-flash", { pi5hSpendUsd: 1.2 });
	const advice = computeGoAdvice(go, MONDAY_PEAK);
	assert.equal(advice.level, "tip");
	assert.equal(advice.badge, "PEAK RATE");
	assert.ok(advice.targets.length > 0);
	for (const t of advice.targets) {
		const m = byId(go.models, t.modelId);
		assert.equal(m.peakFactor, 1);
		assert.equal(m.training, false);
	}
});

it("flags heavy-5h-draw active models and suggests lighter replacements", () => {
	const go = withActiveModel(baseGo(MONDAY_OFF_PEAK), "kimi-k3", { pi5hSpendUsd: 0.4 });
	const advice = computeGoAdvice(go, MONDAY_OFF_PEAK);
	assert.equal(advice.level, "tip");
	assert.equal(advice.fromModelName, "Kimi K3");
	for (const t of advice.targets) {
		assert.ok(byId(go.models, t.modelId).est5hGo > 98);
	}
});

it("warns early at 75% rolling meter and escalates to SWITCH NOW when rate-limited", () => {
	const base = withActiveModel(baseGo(MONDAY_OFF_PEAK), "kimi-k3");
	const warm = { ...base, rolling: { ...base.rolling, percent: 78 } };
	const warmAdvice = computeGoAdvice(warm, MONDAY_OFF_PEAK);
	assert.equal(warmAdvice.level, "warn");
	assert.equal(warmAdvice.badge, "SWITCH SOON");
	assert.ok(warmAdvice.targets.some((t) => t.name.includes("Hy4.1") || t.name.includes("DeepSeek")));

	const hot = { ...base, rolling: { status: "rate-limited", percent: 100, resetsAt: base.rolling.resetsAt } };
	const hotAdvice = computeGoAdvice(hot, MONDAY_OFF_PEAK);
	assert.equal(hotAdvice.level, "urgent");
	assert.equal(hotAdvice.badge, "SWITCH NOW");
	for (const t of hotAdvice.targets) {
		assert.equal(byId(base.models, t.modelId).training, false, "never auto-recommends data-training models");
	}
});

it("recommends higher monthly-cap models when an active model nears its per-model dollar cap", () => {
	const base = withActiveModel(baseGo(MONDAY_OFF_PEAK), "kimi-k3.2-flash", { piMonthSpendUsd: 13.2 });
	const advice = computeGoAdvice(base, MONDAY_OFF_PEAK);
	assert.equal(advice.level, "urgent");
	assert.match(advice.headline, /Kimi K3\.2 Flash/);
	assert.ok(advice.targets.length > 0);
	for (const t of advice.targets) {
		const m = byId(base.models, t.modelId);
		assert.ok(m.monthlyLimitGo === null || m.monthlyLimitGo > 15);
	}

	const watch = withActiveModel(baseGo(MONDAY_OFF_PEAK), "kimi-k3.2-flash", { piMonthSpendUsd: 8 });
	assert.equal(computeGoAdvice(watch, MONDAY_OFF_PEAK).badge, "WATCH CAP");
});

it("handles monthly meter exhaustion with high-cap models and per-row guidance", () => {
	const base = withActiveModel(baseGo(MONDAY_OFF_PEAK), "glm-5.4", { piMonthSpendUsd: 6 });
	const exhausted = {
		...base,
		monthly: { status: "rate-limited", percent: 100, resetsAt: base.monthly.resetsAt },
	};
	const advice = computeGoAdvice(exhausted, MONDAY_OFF_PEAK);
	assert.equal(advice.level, "urgent");
	assert.match(advice.headline, /Monthly Go meter/);
	const row = modelRowAdvice(byId(base.models, "kimi-k3"), base.models);
	assert.equal(row.tone, "warn");
});

it("aggregates local Pi worker transcripts and active conversations read-only", async () => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "ops-go-usage-test-"));
	try {
		const workerFile = path.join(dir, "worker-store.sqlite");
		const wdb = new DatabaseSync(workerFile);
		wdb.exec('CREATE TABLE "pi.harness.durable:entries" ("id" INTEGER PRIMARY KEY, "record" TEXT)');
		const nowMs = MONDAY_OFF_PEAK;
		const monthStart = nowMs - 10 * 86400_000;
		const insert = (id: number, model: string, provider: string, ts: number, cost: number) =>
			wdb.prepare('INSERT INTO "pi.harness.durable:entries" ("id", "record") VALUES (?, ?)').run(
				id,
				JSON.stringify({
					kind: "pi.assistant",
					model: [{ role: "assistant", provider, model, timestamp: ts, usage: { cost: { total: cost } } }],
				}),
			);
		insert(1, "kimi-k3.2-flash", "opencode-go", nowMs - 600_000, 1.25);
		insert(2, "kimi-k3.2-flash", "opencode-go", nowMs - 3_600_000, 0.5);
		insert(3, "kimi-k3.2-flash", "opencode-go", nowMs - 6 * 3600_000, 2); // in month, outside 5h
		insert(4, "kimi-k3.2-flash", "opencode-go", monthStart - 1000, 50); // before billing month
		insert(5, "claude-sonnet-5", "anthropic", nowMs - 1000, 99); // other provider
		wdb.close();

		const convFile = path.join(dir, "store.sqlite");
		const cdb = new DatabaseSync(convFile);
		cdb.exec(
			'CREATE TABLE "pi.sessions.store:pi.sessions.conversations" ("model" TEXT, "lastActivityAt" INTEGER, "archived" INTEGER)',
		);
		const addConv = (model: string, provider: string, ts: number, archived: number) =>
			cdb
				.prepare('INSERT INTO "pi.sessions.store:pi.sessions.conversations" VALUES (?, ?, ?)')
				.run(JSON.stringify({ model, provider }), ts, archived);
		addConv("kimi-k3.2-flash", "prov-1", nowMs - 5000, 0);
		addConv("kimi-k3.2-flash", "prov-1", nowMs - 1000, 0);
		addConv("kimi-k3.2-flash", "prov-1", nowMs - 200, 1); // archived
		cdb.close();

		const { stats } = collectGoLocalModelStats({
			providerId: "prov-1",
			conversationStorePaths: [convFile],
			workerStorePaths: [workerFile],
			monthlyStartMs: monthStart,
			nowMs,
		});
		const s = stats.get("kimi-k3.2-flash");
		assert.ok(s !== undefined);
		assert.ok(Math.abs(s.monthSpendUsd - 3.75) < 1e-9);
		assert.ok(Math.abs(s.spend5hUsd - 1.75) < 1e-9);
		assert.equal(s.monthRequests, 3);
		assert.equal(s.activeSessions, 2);
		assert.equal(s.lastActivityMs, nowMs - 1000);

		// Full collector integration: /usage + /models + local stats merged, no API key leakage.
		const resetDate = new Date(monthStart);
		resetDate.setUTCMonth(resetDate.getUTCMonth() + 1);
		const info = await collectOpenCodeGo({
			storePaths: [],
			workerStorePaths: [workerFile],
			env: { OPENCODE_API_KEY: "oc_sk_never_in_snapshot" },
			fetchImpl: (async (url: string | URL | Request) => {
				if (String(url) === OPENCODE_GO_USAGE_URL) {
					return new Response(
						JSON.stringify({
							usage: {
								rolling: { status: "ok", percent: 20, resetsAt: new Date(nowMs + 3600_000).toISOString() },
								weekly: { status: "ok", percent: 10, resetsAt: new Date(nowMs + 86400_000).toISOString() },
								monthly: {
									status: "ok",
									percent: 30,
									resetsAt: resetDate.toISOString(),
								},
							},
						}),
						{ status: 200 },
					);
				}
				assert.equal(String(url), OPENCODE_GO_MODELS_URL);
				return new Response(
					JSON.stringify({
						data: [
							{
								id: "kimi-k3.2-flash",
								name: "Kimi K3.2 Flash",
								type: "chat",
								limit: { context: 1048576 },
								cost: { text: { input: { price: 0.3 }, output: { price: 1.2 } } },
								go: { monthly_usage: { go: 15, "go-plus": 60 }, training: false, zdr: true },
							},
						],
					}),
					{ status: 200 },
				);
			}) as typeof fetch,
		});
		assert.equal(info.ok, true, info.error);
		assert.equal(info.modelsLive, true);
		assert.equal(info.models.length, 1);
		assert.ok(Math.abs(info.models[0].piMonthSpendUsd - 3.75) < 1e-9);
		assert.equal(JSON.stringify(info).includes("oc_sk_never_in_snapshot"), false);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
