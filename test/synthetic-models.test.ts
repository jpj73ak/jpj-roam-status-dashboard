// Tests for the Synthetic (synthetic.new) parsers and advice: quota windows, the /openai/v1/models catalog merge
// with the Go plan reference, local Pi usage attribution, key lookup (models.json / auth.json / env) and advice levels.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { findSyntheticApiKey, findSyntheticProviderIds, parseJsonc } from "../collect.ts";
import type { SyntheticInfo, SyntheticModelInfo } from "../contract.ts";
import {
	bestAllowanceModels,
	computeSyntheticAdvice,
	creditPoolSummary,
	formatTokens,
	parseSyntheticModels,
	parseSyntheticQuotas,
	referenceSyntheticModels,
	type SyntheticLocalModelStats,
	syntheticModelIds,
	syntheticModelRowAdvice,
} from "../synthetic-models.ts";

const GO_QUOTAS = {
	subscription: { limit: 500, requests: 125, renewsAt: "2026-12-29T05:30:20.919Z" },
	search: { hourly: { limit: 250, requests: 3, renewsAt: "2026-12-29T01:30:20.920Z" } },
	planWeeklyLimit: { nextRegenAt: "2026-12-29T02:56:24.000Z", percentRemaining: 97.982, nextRegenPercent: 2 },
};

const LIVE_MODELS = {
	data: [
		{
			id: "infinite:small:vision",
			display_name: "DeepSeek V4.1 Flash 12/14",
			hugging_face_id: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
			context_length: 524288,
			max_output_length: 65536,
			pricing: { prompt: "0", completion: "0", input_cache_reads: "0", input_cache_writes: "0" },
		},
		{
			id: "syn:large:text",
			display_name: "syn:large:text",
			hugging_face_id: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
			context_length: 524288,
			max_output_length: 65536,
			pricing: {
				prompt: "$0.0000006",
				completion: "$0.0000012",
				input_cache_reads: "$0.00000003",
				input_cache_writes: "0",
			},
		},
		{
			id: "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214",
			display_name: "DeepSeek V4.1 Flash 12/14",
			hugging_face_id: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
			context_length: 524288,
			max_output_length: 65536,
			pricing: {
				prompt: "$0.0000006",
				completion: "$0.0000012",
				input_cache_reads: "$0.00000003",
				input_cache_writes: "0",
			},
		},
		{
			id: "hf:Qwen/Qwen3.8-27B",
			display_name: "Qwen 3.8 27B",
			hugging_face_id: "Qwen/Qwen3.8-27B-FP8",
			context_length: 262144,
			max_output_length: 65536,
			pricing: {
				prompt: "$0.00000045",
				completion: "$0.0000022",
				input_cache_reads: "$0.00000009",
				input_cache_writes: "0",
			},
		},
		{
			id: "hf:zai-org/GLM-5.3",
			display_name: "GLM 5.3",
			hugging_face_id: "zai-org/GLM-5.3",
			context_length: 524288,
			max_output_length: 65536,
			pricing: {
				prompt: "$0.0000014",
				completion: "$0.0000044",
				input_cache_reads: "$0.00000026",
				input_cache_writes: "0",
			},
		},
	],
};

it("parses Go plan quota windows from the live /v2/quotas shape", () => {
	const quota = parseSyntheticQuotas(GO_QUOTAS);
	assert.equal(quota.plan, "Go subscription");
	const byId = new Map(quota.windows.map((w) => [w.id, w]));
	assert.equal(quota.windows.length, 3);

	const weekly = byId.get("planWeekly");
	assert.ok(weekly !== undefined);
	assert.equal(weekly.usedPercent, 2);
	assert.equal(weekly.used, 2);
	assert.equal(weekly.limit, 100);
	assert.equal(weekly.unit, "percent");
	assert.equal(weekly.resetsAt, "2026-12-29T02:56:24.000Z");
	assert.equal(weekly.resetNote, "+2% next regen");
	assert.equal(weekly.limited, false);

	const sub = byId.get("subscription");
	assert.ok(sub !== undefined);
	assert.equal(sub.used, 125);
	assert.equal(sub.limit, 500);
	assert.equal(sub.usedPercent, 25);
	assert.equal(sub.unit, "requests");
	assert.equal(sub.resetsAt, "2026-12-29T05:30:20.919Z");

	const search = byId.get("searchHourly");
	assert.ok(search !== undefined);
	assert.equal(search.used, 3);
	assert.equal(search.limit, 250);
	assert.equal(search.usedPercent, 1.2);
});

it("handles pay-as-you-go, limited and invalid quota payloads", () => {
	const payg = parseSyntheticQuotas({});
	assert.equal(payg.plan, "Pay-as-you-go");
	assert.deepEqual(payg.windows, []);

	const limited = parseSyntheticQuotas({
		subscription: { limit: 10, requests: 10, renewsAt: "2026-12-29T05:30:20.919Z" },
	});
	assert.equal(limited.windows[0]?.limited, true);

	const rolling = parseSyntheticQuotas({
		rollingFiveHourLimit: {
			nextTickAt: "2026-12-29T05:00:00.000Z",
			tickPercent: 0.1,
			remaining: 30,
			max: 100,
			limited: false,
		},
	});
	assert.equal(rolling.windows.length, 1);
	assert.equal(rolling.windows[0]?.id, "rollingFiveHour");
	assert.equal(rolling.windows[0]?.used, 70);
	assert.equal(rolling.windows[0]?.usedPercent, 70);
	assert.equal(rolling.windows[0]?.limit, 100);

	assert.throws(() => parseSyntheticQuotas(null), /not an object/);
});

it("groups aliases under their canonical model and merges live prices with the Go reference", () => {
	const stats = new Map<string, SyntheticLocalModelStats>([
		[
			"syn:large:text",
			{
				monthTokens: 1000,
				monthRequests: 3,
				monthUsd: 0.5,
				requests5h: 1,
				tokens7d: 1000,
				usd7d: 0.5,
				requests7d: 3,
				activeSessions: 2,
				lastActivityMs: 100,
			},
		],
		[
			"hf:deepseek-ai/DeepSeek-V4.1-Flash-1214",
			{
				monthTokens: 500,
				monthRequests: 1,
				monthUsd: 0.25,
				requests5h: 0,
				tokens7d: 500,
				usd7d: 0.25,
				requests7d: 1,
				activeSessions: 1,
				lastActivityMs: 200,
			},
		],
	]);
	const models = parseSyntheticModels(LIVE_MODELS, stats);
	assert.equal(models.length, 3);
	const deepseek = models.find((m) => m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.ok(deepseek !== undefined);
	assert.equal(deepseek.id, "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.equal(deepseek.name, "DeepSeek V4.1 Flash 12/14");
	assert.deepEqual(deepseek.aliases, ["infinite:small:vision", "syn:large:text"]);
	assert.equal(deepseek.beta, false);
	assert.equal(deepseek.goTokensPerMonth, 811e6);
	assert.equal(deepseek.goApiUsdPerMonth, 75);
	assert.equal(deepseek.subInputPerM, 0.06);
	assert.equal(deepseek.subOutputPerM, 0.3);
	assert.equal(deepseek.subCacheReadPerM, 0.003);
	assert.equal(deepseek.inputPerM, 0.6);
	assert.equal(deepseek.outputPerM, 1.2);
	assert.equal(deepseek.cacheReadPerM, 0.03);
	// Local usage is summed across the canonical id and its aliases.
	assert.equal(deepseek.piMonthTokens, 1500);
	assert.equal(deepseek.piMonthRequests, 4);
	assert.equal(deepseek.piMonthUsd, 0.75);
	assert.equal(deepseek.pi5hRequests, 1);
	assert.equal(deepseek.activeSessions, 3);
	assert.equal(deepseek.lastActivityMs, 200);
	assert.equal(deepseek.family, "deepseek-ai");

	// Live slug Qwen/Qwen3.8-27B-FP8 still matches the Qwen/Qwen3.8-27B reference row.
	const qwen = models.find((m) => m.slug.toLowerCase().startsWith("qwen/qwen3.8-27b"));
	assert.ok(qwen !== undefined);
	assert.equal(qwen.name, "Qwen 3.8 27B");
	assert.equal(qwen.goTokensPerMonth, 117e6);
	assert.equal(qwen.goApiUsdPerMonth, 16);
	assert.equal(qwen.subInputPerM, 0.23);
	assert.equal(qwen.subOutputPerM, 1.1);
	assert.equal(qwen.contextWindow, 262144);
	assert.equal(qwen.inputPerM, 0.45);

	const glm = models.find((m) => m.slug === "zai-org/GLM-5.3");
	assert.ok(glm !== undefined);
	assert.equal(glm.beta, true);
	assert.equal(glm.goTokensPerMonth, 74.4e6);
	assert.equal(glm.inputPerM, 1.4);
});

it("builds the reference fallback catalog and the id list for transcript attribution", () => {
	const models = referenceSyntheticModels();
	assert.equal(models.length, 9);
	assert.equal(models[0]?.goTokensPerMonth, 2.2e9);
	assert.equal(models[models.length - 1]?.slug, "moonshotai/Kimi-K3.1-Pro");
	const ids = syntheticModelIds(models);
	assert.ok(ids.includes("hf:zai-org/GLM-5.3"));
	assert.ok(ids.includes("syn:large:text"));
	assert.ok(ids.includes("infinite:small:vision"));
});

it("formats token counts compactly", () => {
	assert.equal(formatTokens(2.2e9), "2.20B");
	assert.equal(formatTokens(1.03e9), "1.03B");
	assert.equal(formatTokens(811e6), "811M");
	assert.equal(formatTokens(305e6), "305M");
	assert.equal(formatTokens(74.4e6), "74.4M");
	assert.equal(formatTokens(52_794), "52.8K");
	assert.equal(formatTokens(999), "999");
	assert.equal(formatTokens(0), "0");
});

function synthFixture(windows: SyntheticInfo["windows"], models?: SyntheticModelInfo[]): SyntheticInfo {
	return {
		configured: true,
		ok: true,
		plan: "Go subscription",
		windows,
		models: models ?? referenceSyntheticModels(),
		recent: { days: [], usd7d: 0, requests7d: 0, tokens7d: 0, usd24h: 0, requests24h: 0, tokens24h: 0 },
		modelsLive: true,
		limitsNote: "",
		checkedAt: "2026-12-29T00:00:00.000Z",
		durationMs: 50,
		error: "",
	};
}

const WEEKLY = (usedPercent: number, limited = false) => ({
	id: "planWeekly",
	label: "Plan / week",
	usedPercent,
	used: usedPercent,
	limit: 100,
	unit: "percent",
	resetsAt: "2026-12-29T02:56:24.000Z",
	resetNote: "+2% next regen",
	limited,
});

it("escalates Synthetic advice from ok to urgent as the plan fills up", () => {
	const now = Date.parse("2026-12-29T00:00:00.000Z");
	const ok = computeSyntheticAdvice(synthFixture([WEEKLY(2)]), now);
	assert.equal(ok.level, "ok");
	assert.equal(ok.badge, "NO SWITCH NEEDED");
	assert.ok(ok.targets.length === 3);
	assert.equal(ok.targets[0]?.modelId, "hf:zai-org/GLM-4.7-Flash");

	const tip = computeSyntheticAdvice(synthFixture([WEEKLY(55)]), now);
	assert.equal(tip.level, "tip");
	assert.equal(tip.badge, "WATCH QUOTA");

	const warn = computeSyntheticAdvice(synthFixture([WEEKLY(80)]), now);
	assert.equal(warn.level, "warn");
	assert.equal(warn.badge, "SWITCH SOON");

	const urgent = computeSyntheticAdvice(synthFixture([WEEKLY(95)]), now);
	assert.equal(urgent.level, "urgent");
	assert.equal(urgent.badge, "SWITCH NOW");

	const limited = computeSyntheticAdvice(synthFixture([WEEKLY(60, true)]), now);
	assert.equal(limited.level, "urgent");
});

it("explains the shared weekly credit pool vs each model's monthly token allowance", () => {
	const models = referenceSyntheticModels().map((m) => {
		if (m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214") {
			return { ...m, piMonthTokens: 279_670_868, activeSessions: 4 };
		}
		if (m.slug === "zai-org/GLM-5.3") return { ...m, piMonthTokens: 3519, activeSessions: 1 };
		return m;
	});
	const summary = creditPoolSummary(synthFixture([WEEKLY(91.7)], models));
	assert.equal(summary.hasWeekly, true);
	assert.equal(summary.weeklyUsedPercent, 91.7);
	assert.equal(summary.weeklyLeftPercent, 8.3);
	assert.match(summary.verdict, /shared weekly credit pool is 91\.7% used \(8\.3% left\)/);
	assert.match(summary.verdict, /nearly hit, not the per-model monthly token allowance/);
	assert.equal(summary.rows.length, 2);
	assert.equal(summary.rows[0]?.modelId, "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.equal(summary.rows[0]?.usedPercent, 34.5);
	assert.equal(
		summary.rows[0]?.text,
		"DeepSeek V4.1 Flash 12/14: 280M / 811M monthly tokens used (34.5%), but the shared weekly credit pool is 91.7% used",
	);
	assert.match(
		summary.rows[1]?.text ?? "",
		/GLM 5\.3: 3\.5K \/ 74\.4M monthly tokens used \(0%\), but the shared weekly credit pool is 91\.7% used/,
	);

	const comfortable = creditPoolSummary(synthFixture([WEEKLY(20)], models));
	assert.match(comfortable.verdict, /plenty of room/);
	const half = creditPoolSummary(synthFixture([WEEKLY(60)], models));
	assert.match(half.verdict, /keep an eye on it/);
	const noWeekly = creditPoolSummary(synthFixture([], models));
	assert.equal(noWeekly.hasWeekly, false);
	assert.match(noWeekly.verdict, /No weekly credit pool/);
	assert.match(noWeekly.rows[0]?.text ?? "", /^DeepSeek V4\.1 Flash 12\/14: 280M \/ 811M monthly tokens used/);
	assert.equal(noWeekly.rows[0]?.text.includes("shared weekly credit pool"), false);
});

it("warns when one model eats its own Go allowance and advises row swaps", () => {
	const now = Date.parse("2026-12-29T00:00:00.000Z");
	const models = referenceSyntheticModels().map((m) =>
		m.slug === "moonshotai/Kimi-K3.1-Pro" ? { ...m, piMonthTokens: m.goTokensPerMonth ?? 0, activeSessions: 1 } : m,
	);
	const advice = computeSyntheticAdvice(synthFixture([WEEKLY(10)], models), now);
	assert.equal(advice.level, "warn");
	assert.equal(advice.badge, "WATCH MODEL");
	assert.match(advice.headline, /Kimi K3\.1 Pro/);

	const kimi = models.find((m) => m.slug === "moonshotai/Kimi-K3.1-Pro");
	assert.ok(kimi !== undefined);
	const row = syntheticModelRowAdvice(kimi, models);
	assert.equal(row.tone, "warn");
	assert.match(row.text, /In use/);
	assert.match(row.text, /100% of its 47\.2M tokens\/mo/);

	const top = models.find((m) => m.slug === "openai/gpt-oss-120b");
	assert.ok(top !== undefined);
	const topRow = syntheticModelRowAdvice(top, models);
	assert.equal(topRow.tone, "good");
	assert.match(topRow.text, /2\.20B tokens\/mo/);

	const empty = bestAllowanceModels(models, 2);
	assert.equal(empty.length, 2);
	assert.equal(empty[0]?.goTokensPerMonth, 2.2e9);
});

it("parses JSONC models.json and finds the Synthetic key from models.json, auth.json or env", async () => {
	const parsed = parseJsonc(
		'{\n  // a comment\n  "providers": {\n    "synthetic": { "apiKey": "syn_models_key", },\n  },\n}\n',
	);
	assert.deepEqual(parsed, { providers: { synthetic: { apiKey: "syn_models_key" } } });

	const dir = await mkdtemp(path.join(os.tmpdir(), "synth-key-"));
	try {
		const modelsJson = path.join(dir, "models.json");
		await writeFile(
			modelsJson,
			JSON.stringify({
				providers: { synthetic: { baseUrl: "https://api.synthetic.new/openai/v1", apiKey: "syn_models_key" } },
			}),
		);
		assert.equal(
			findSyntheticApiKey({ modelsJsonPaths: [modelsJson], authJsonPaths: [], env: {} }),
			"syn_models_key",
		);

		// A $VAR apiKey resolves against the environment.
		await writeFile(
			modelsJson,
			JSON.stringify({
				providers: { synthetic: { baseUrl: "https://api.synthetic.new/openai/v1", apiKey: "$SYNTHETIC_API_KEY" } },
			}),
		);
		assert.equal(
			findSyntheticApiKey({
				modelsJsonPaths: [modelsJson],
				authJsonPaths: [],
				env: { SYNTHETIC_API_KEY: "syn_env_key" },
			}),
			"syn_env_key",
		);

		// No synthetic entry in models.json: the Pi auth.json is used next.
		await writeFile(modelsJson, JSON.stringify({ providers: { other: { apiKey: "other_key" } } }));
		const authJson = path.join(dir, "auth.json");
		await writeFile(authJson, JSON.stringify({ synthetic: { type: "api_key", key: "syn_auth_key" } }));
		assert.equal(
			findSyntheticApiKey({ modelsJsonPaths: [modelsJson], authJsonPaths: [authJson], env: {} }),
			"syn_auth_key",
		);

		// Nothing on disk: the environment variable is the last resort.
		assert.equal(
			findSyntheticApiKey({
				modelsJsonPaths: [path.join(dir, "missing.json")],
				authJsonPaths: [path.join(dir, "missing-auth.json")],
				env: { SYNTHETIC_API_KEY: "syn_env_only" },
			}),
			"syn_env_only",
		);
		assert.equal(
			findSyntheticApiKey({
				modelsJsonPaths: [path.join(dir, "missing.json")],
				authJsonPaths: [path.join(dir, "missing-auth.json")],
				env: {},
			}),
			"",
		);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

it("finds Synthetic provider ids only when there are stores to read", () => {
	assert.deepEqual(findSyntheticProviderIds([]), { conversationIds: ["synthetic"], modelIdScoped: ["compatible"] });
});
