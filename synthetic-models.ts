// Synthetic (synthetic.new) usage: quota windows, the Go plan's per-model token allowances and subscription
// discounts, local Pi usage estimates and switch advice. Pure data/logic (no Node I/O) so the server collector,
// the page facet and tests share the exact same parsing and recommendation rules.

import type { SyntheticInfo, SyntheticModelInfo, SyntheticWindow } from "./contract.ts";
import { formatUsd } from "./go-models.ts";

type SyntheticRefRow = {
	slug: string;
	name: string;
	/** Provider description from /openai/v1/models (fallback copy when live catalog is unreachable). */
	description: string;
	beta: boolean;
	/** Go plan monthly token allowance (tokens/mo) from synthetic.new's pricing table. */
	goTokensPerMonth: number;
	/** Go plan API-dollar value of that allowance (USD/mo). */
	goApiUsdPerMonth: number;
	/** Subscription-discounted rate (USD per 1M tokens) the plan is deducted at. */
	subInputPerM: number;
	subCacheReadPerM: number;
	subOutputPerM: number;
	/** Usage-based rate (USD per 1M tokens), fallback when the live models API is unreachable. */
	baseInputPerM: number;
	baseCacheReadPerM: number;
	baseOutputPerM: number;
	contextWindow: number;
	/** Category ids and other live ids routing to this model (e.g. syn:large:text). */
	aliases: readonly string[];
};

/**
 * Reference catalog transcribed from Synthetic's pricing page (Go plan "Tokens/mo" + "API $/mo" columns and the
 * model pricing table's subscription-discounted rates, screenshots supplied by the owner). Ordered like Synthetic's
 * Go plan table: largest monthly token allowance first. Live `/openai/v1/models` prices, context lengths and display
 * names override these when available.
 */
export const SYNTHETIC_MODEL_REFERENCE: readonly SyntheticRefRow[] = [
	{
		slug: "openai/gpt-oss-120b",
		name: "GPT-OSS-120B",
		description:
			"OpenAI's largest open-source model. A strong reasoning model with great support for agentic tasks, and a good general-purpose LLM.",
		beta: false,
		goTokensPerMonth: 2.2e9,
		goApiUsdPerMonth: 61,
		subInputPerM: 0.01,
		subCacheReadPerM: 0.003,
		subOutputPerM: 0.05,
		baseInputPerM: 0.1,
		baseCacheReadPerM: 0.02,
		baseOutputPerM: 0.1,
		contextWindow: 131_072,
		aliases: [],
	},
	{
		slug: "zai-org/GLM-4.7-Flash",
		name: "GLM 4.7 Flash",
		description:
			"The smaller, faster sibling of GLM 4.7, in the 30B parameter class, balancing performance and efficiency. Consumes rate limits more slowly.",
		beta: false,
		goTokensPerMonth: 2.2e9,
		goApiUsdPerMonth: 70,
		subInputPerM: 0.01,
		subCacheReadPerM: 0.003,
		subOutputPerM: 0.05,
		baseInputPerM: 0.1,
		baseCacheReadPerM: 0.02,
		baseOutputPerM: 0.5,
		contextWindow: 196_608,
		aliases: ["syn:small:text"],
	},
	{
		slug: "thinkingmachines/Inkling-2-Mini",
		name: "Inkling 2 Mini",
		description:
			"A tiny but capable coding and vision model from Thinking Machines. Fast and consumes rate limits less quickly.",
		beta: true,
		goTokensPerMonth: 1.03e9,
		goApiUsdPerMonth: 30,
		subInputPerM: 0.02,
		subCacheReadPerM: 0.006,
		subOutputPerM: 0.15,
		baseInputPerM: 0.08,
		baseCacheReadPerM: 0.02,
		baseOutputPerM: 0.4,
		contextWindow: 1_024_000,
		aliases: ["syn:small:vision"],
	},
	{
		slug: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
		name: "DeepSeek V4.1 Flash 12/14",
		description: "An efficient reasoning model with vision and a 512K context window.",
		beta: false,
		goTokensPerMonth: 811e6,
		goApiUsdPerMonth: 75,
		subInputPerM: 0.06,
		subCacheReadPerM: 0.003,
		subOutputPerM: 0.3,
		baseInputPerM: 0.6,
		baseCacheReadPerM: 0.03,
		baseOutputPerM: 1.2,
		contextWindow: 524_288,
		aliases: ["syn:large:text", "infinite:small:vision"],
	},
	{
		slug: "zai-org/GLM-5.3-Flash",
		name: "GLM 5.3 Flash",
		description: "An extremely efficient, Opus-4.8-equivalent model with vision.",
		beta: false,
		goTokensPerMonth: 305e6,
		goApiUsdPerMonth: 16,
		subInputPerM: 0.1,
		subCacheReadPerM: 0.02,
		subOutputPerM: 0.25,
		baseInputPerM: 0.15,
		baseCacheReadPerM: 0.04,
		baseOutputPerM: 0.5,
		contextWindow: 524_288,
		aliases: [],
	},
	{
		slug: "Amazon-FMR/Ergo",
		name: "Amazon Ergo",
		description: "A medium-sized, Fable-equivalent text model, especially good at coding.",
		beta: true,
		goTokensPerMonth: 118e6,
		goApiUsdPerMonth: 17,
		subInputPerM: 0.5,
		subCacheReadPerM: 0.01,
		subOutputPerM: 2.2,
		baseInputPerM: 1,
		baseCacheReadPerM: 0.03,
		baseOutputPerM: 3,
		contextWindow: 524_288,
		aliases: [],
	},
	{
		slug: "Qwen/Qwen3.8-27B",
		name: "Qwen 3.8 27B",
		description: "A small but capable coding and vision model from Qwen. Fast and consumes rate limits less quickly.",
		beta: false,
		goTokensPerMonth: 117e6,
		goApiUsdPerMonth: 16,
		subInputPerM: 0.23,
		subCacheReadPerM: 0.05,
		subOutputPerM: 1.1,
		baseInputPerM: 0.45,
		baseCacheReadPerM: 0.09,
		baseOutputPerM: 2.2,
		contextWindow: 262_144,
		aliases: [],
	},
	{
		slug: "zai-org/GLM-5.3",
		name: "GLM 5.3",
		description: "A medium-sized, Fable-equivalent text model, especially good at finding bugs.",
		beta: true,
		goTokensPerMonth: 74.4e6,
		goApiUsdPerMonth: 30,
		subInputPerM: 0.4,
		subCacheReadPerM: 0.07,
		subOutputPerM: 2.2,
		baseInputPerM: 1.4,
		baseCacheReadPerM: 0.26,
		baseOutputPerM: 4.4,
		contextWindow: 524_288,
		aliases: [],
	},
	{
		slug: "moonshotai/Kimi-K3.1-Pro",
		name: "Kimi K3.1 Pro",
		description:
			"A massive 2.8T-parameter open-source model, on par with Claude Fable 5.1 and GPT-6-Astra. Supports vision on uploaded images.",
		beta: false,
		goTokensPerMonth: 47.2e6,
		goApiUsdPerMonth: 21,
		subInputPerM: 0.75,
		subCacheReadPerM: 0.07,
		subOutputPerM: 6,
		baseInputPerM: 2,
		baseCacheReadPerM: 0.2,
		baseOutputPerM: 10,
		contextWindow: 524_288,
		aliases: ["syn:large:vision"],
	},
];

const REFERENCE_BY_SLUG: ReadonlyMap<string, SyntheticRefRow> = new Map(
	SYNTHETIC_MODEL_REFERENCE.map((row) => [row.slug.toLowerCase(), row]),
);

/** Quantization suffixes Synthetic has put on live Hugging Face slugs (e.g. Qwen/Qwen3.8-27B-FP8). */
const QUANT_SUFFIX = /-(?:fp8|fp4|bf16|fp16|int8|int4|awq|gguf)$/i;

/** The Go plan reference row for a live slug: exact match, else ignoring a quantization suffix. */
function referenceForSlug(slug: string): SyntheticRefRow | undefined {
	const key = slug.toLowerCase();
	const exact = REFERENCE_BY_SLUG.get(key);
	if (exact !== undefined) return exact;
	const stripped = key.replace(QUANT_SUFFIX, "");
	const byStripped = REFERENCE_BY_SLUG.get(stripped);
	if (byStripped !== undefined) return byStripped;
	for (const [refKey, row] of REFERENCE_BY_SLUG) {
		if (refKey.replace(QUANT_SUFFIX, "") === stripped) return row;
	}
	return undefined;
}

/** Local Pi usage recorded for one Synthetic model id (canonical or alias), from worker transcripts + conversations. */
export type SyntheticLocalModelStats = {
	/** Tokens billed (input + output + cache read + cache write) in the last 30 days. */
	monthTokens: number;
	/** Assistant responses in the last 30 days. */
	monthRequests: number;
	/** Usage-based USD value in the last 30 days. */
	monthUsd: number;
	/** Assistant responses in the last 5 hours. */
	requests5h: number;
	/** Tokens billed in the last 7 days. */
	tokens7d: number;
	/** Usage-based USD value in the last 7 days. */
	usd7d: number;
	/** Assistant responses in the last 7 days. */
	requests7d: number;
	activeSessions: number;
	lastActivityMs: number;
};

/** "2.20B", "811M", "74.4M", "52.8K" — compact token counts. */
export function formatTokens(tokens: number): string {
	if (!Number.isFinite(tokens) || tokens <= 0) return "0";
	if (tokens >= 1e9) return `${(tokens / 1e9).toFixed(2)}B`;
	if (tokens >= 1e8) return `${Math.round(tokens / 1e6)}M`;
	if (tokens >= 1e6) return `${(tokens / 1e6).toFixed(tokens >= 1e7 ? 1 : 2).replace(/\.0+$/, "")}M`;
	if (tokens >= 1e3) return `${(tokens / 1e3).toFixed(tokens >= 1e5 ? 0 : 1).replace(/\.0+$/, "")}K`;
	return String(Math.round(tokens));
}

function clampPercent(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function safePercent(used: number, limit: number): number {
	if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return 0;
	return clampPercent((used / limit) * 100);
}

function isoOrEmpty(value: unknown): string {
	if (typeof value !== "string" || value === "") return "";
	const ms = Date.parse(value);
	return Number.isNaN(ms) ? "" : new Date(ms).toISOString();
}

function finiteNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}

/**
 * Parses Synthetic's `GET /v2/quotas` payload into metered windows. Handles every window shape the API has shown:
 * `planWeeklyLimit` (percentage plan allowance), `subscription` (request allowance), `rollingFiveHourLimit`,
 * `weeklyTokenLimit` (credits), `search.hourly` and `freeToolCalls`. Throws when the payload is not an object.
 */
export function parseSyntheticQuotas(payload: unknown): { plan: string; windows: SyntheticWindow[] } {
	const body = asRecord(payload);
	if (body === null) throw new Error("Synthetic quotas response was not an object");
	const windows: SyntheticWindow[] = [];

	const planWeekly = asRecord(body.planWeeklyLimit);
	const percentRemaining = finiteNumber(planWeekly?.percentRemaining);
	if (planWeekly !== null && percentRemaining !== null) {
		const usedPercent = clampPercent(100 - percentRemaining);
		const nextRegenPercent = finiteNumber(planWeekly.nextRegenPercent);
		windows.push({
			id: "planWeekly",
			label: "Plan / week",
			usedPercent,
			used: usedPercent,
			limit: 100,
			unit: "percent",
			resetsAt: isoOrEmpty(planWeekly.nextRegenAt),
			resetNote: nextRegenPercent !== null ? `+${nextRegenPercent}% next regen` : "",
			limited: usedPercent >= 100,
		});
	}

	const subscription = asRecord(body.subscription);
	const subLimit = finiteNumber(subscription?.limit);
	const subRequests = finiteNumber(subscription?.requests);
	if (subscription !== null && subLimit !== null && subRequests !== null && subLimit > 0) {
		windows.push({
			id: "subscription",
			label: "Subscription requests",
			usedPercent: safePercent(subRequests, subLimit),
			used: subRequests,
			limit: subLimit,
			unit: "requests",
			resetsAt: isoOrEmpty(subscription.renewsAt),
			resetNote: "",
			limited: subRequests >= subLimit,
		});
	}

	const rolling = asRecord(body.rollingFiveHourLimit);
	const rollingMax = finiteNumber(rolling?.max);
	const rollingRemaining = finiteNumber(rolling?.remaining);
	if (rolling !== null && rollingMax !== null && rollingRemaining !== null && rollingMax > 0) {
		const used = Math.max(0, rollingMax - rollingRemaining);
		const tickPercent = finiteNumber(rolling.tickPercent);
		windows.push({
			id: "rollingFiveHour",
			label: "Requests / 5h",
			usedPercent: safePercent(used, rollingMax),
			used: Math.round(used),
			limit: rollingMax,
			unit: "requests",
			resetsAt: isoOrEmpty(rolling.nextTickAt),
			resetNote: tickPercent !== null ? `+${(tickPercent * rollingMax).toFixed(1)} next tick` : "",
			limited: rolling.limited === true,
		});
	}

	const weeklyToken = asRecord(body.weeklyTokenLimit);
	const weeklyRemaining = finiteNumber(weeklyToken?.percentRemaining);
	if (weeklyToken !== null && weeklyRemaining !== null) {
		const usedPercent = clampPercent(100 - weeklyRemaining);
		windows.push({
			id: "weeklyToken",
			label: "Credits / week",
			usedPercent,
			used: usedPercent,
			limit: 100,
			unit: "percent",
			resetsAt: isoOrEmpty(weeklyToken.nextRegenAt),
			resetNote:
				typeof weeklyToken.nextRegenCredits === "string" && weeklyToken.nextRegenCredits !== ""
					? `+${weeklyToken.nextRegenCredits} next regen`
					: "",
			limited: usedPercent >= 100,
		});
	}

	const searchHourly = asRecord(asRecord(body.search)?.hourly);
	const searchLimit = finiteNumber(searchHourly?.limit);
	const searchRequests = finiteNumber(searchHourly?.requests);
	if (searchHourly !== null && searchLimit !== null && searchRequests !== null && searchLimit > 0) {
		windows.push({
			id: "searchHourly",
			label: "Search / hour",
			usedPercent: safePercent(searchRequests, searchLimit),
			used: searchRequests,
			limit: searchLimit,
			unit: "requests",
			resetsAt: isoOrEmpty(searchHourly.renewsAt),
			resetNote: "",
			limited: searchRequests >= searchLimit,
		});
	}

	const freeTools = asRecord(body.freeToolCalls);
	const freeLimit = finiteNumber(freeTools?.limit);
	const freeRequests = finiteNumber(freeTools?.requests);
	if (freeTools !== null && freeLimit !== null && freeRequests !== null && freeLimit > 0) {
		windows.push({
			id: "freeToolCalls",
			label: "Free tool calls / day",
			usedPercent: safePercent(freeRequests, freeLimit),
			used: freeRequests,
			limit: freeLimit,
			unit: "requests",
			resetsAt: isoOrEmpty(freeTools.renewsAt),
			resetNote: "",
			limited: freeRequests >= freeLimit,
		});
	}

	const plan = planWeekly !== null ? "Go subscription" : windows.length > 0 ? "Subscription" : "Pay-as-you-go";
	return { plan, windows };
}

/** "$0.0000006" (per token) → 0.6 (USD per 1M tokens). */
function perMillionFromPricing(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value)) return value * 1e6;
	if (typeof value !== "string") return null;
	const cleaned = value.replace(/[$,\s]/g, "");
	if (cleaned === "") return null;
	const n = Number(cleaned);
	return Number.isFinite(n) ? Math.round(n * 1e6 * 1e6) / 1e6 : null;
}

type LiveSyntheticEntry = {
	id: string;
	name: string;
	displayName: string;
	slug: string;
	description: string;
	contextWindow: number;
	maxOutput: number;
	inputPerM: number | null;
	outputPerM: number | null;
	cacheReadPerM: number | null;
	cacheWritePerM: number | null;
};

function liveEntryOf(raw: unknown): LiveSyntheticEntry | null {
	const rec = asRecord(raw);
	if (rec === null || typeof rec.id !== "string" || rec.id === "") return null;
	const id = rec.id;
	const slug =
		typeof rec.hugging_face_id === "string" && rec.hugging_face_id !== ""
			? rec.hugging_face_id
			: id.startsWith("hf:")
				? id.slice(3)
				: id;
	const pricing = asRecord(rec.pricing);
	const prompt = perMillionFromPricing(pricing?.prompt);
	const completion = perMillionFromPricing(pricing?.completion);
	// Zero prices (category placeholders like infinite:small:vision) count as unknown: fall back to the reference.
	const positive = (v: number | null): number | null => (v !== null && v > 0 ? v : null);
	const cacheRead = perMillionFromPricing(pricing?.input_cache_reads);
	const cacheWrite = perMillionFromPricing(pricing?.input_cache_writes);
	return {
		id,
		name: typeof rec.name === "string" ? rec.name : id,
		displayName: typeof rec.display_name === "string" ? rec.display_name : "",
		slug,
		description: typeof rec.description === "string" ? rec.description : "",
		contextWindow: finiteNumber(rec.context_length) ?? 0,
		maxOutput: finiteNumber(rec.max_output_length) ?? 0,
		inputPerM: positive(prompt),
		outputPerM: positive(completion),
		cacheReadPerM: positive(cacheRead),
		cacheWritePerM: positive(cacheWrite),
	};
}

function sumLocal(
	ids: readonly string[],
	stats: Map<string, SyntheticLocalModelStats> | undefined,
): {
	tokens: number;
	requests: number;
	usd: number;
	requests5h: number;
	tokens7d: number;
	usd7d: number;
	requests7d: number;
	activeSessions: number;
	lastActivityMs: number;
} {
	const out = {
		tokens: 0,
		requests: 0,
		usd: 0,
		requests5h: 0,
		tokens7d: 0,
		usd7d: 0,
		requests7d: 0,
		activeSessions: 0,
		lastActivityMs: 0,
	};
	if (stats === undefined) return out;
	for (const id of ids) {
		const s = stats.get(id);
		if (s === undefined) continue;
		out.tokens += s.monthTokens;
		out.requests += s.monthRequests;
		out.usd += s.monthUsd;
		out.requests5h += s.requests5h;
		out.tokens7d += s.tokens7d;
		out.usd7d += s.usd7d;
		out.requests7d += s.requests7d;
		out.activeSessions += s.activeSessions;
		if (s.lastActivityMs > out.lastActivityMs) out.lastActivityMs = s.lastActivityMs;
	}
	return out;
}

function sortModels(models: SyntheticModelInfo[]): SyntheticModelInfo[] {
	return models.sort((a, b) => {
		const ta = a.goTokensPerMonth ?? -1;
		const tb = b.goTokensPerMonth ?? -1;
		return tb !== ta ? tb - ta : a.name.localeCompare(b.name);
	});
}

/** The reference catalog as model rows (fallback when `/openai/v1/models` is unreachable). */
export function referenceSyntheticModels(stats?: Map<string, SyntheticLocalModelStats>): SyntheticModelInfo[] {
	const models: SyntheticModelInfo[] = SYNTHETIC_MODEL_REFERENCE.map((row) => {
		const id = `hf:${row.slug}`;
		const local = sumLocal([id, ...row.aliases], stats);
		return {
			id,
			name: row.name,
			slug: row.slug,
			family: row.slug.split("/")[0] ?? "",
			description: row.description,
			beta: row.beta,
			aliases: [...row.aliases],
			contextWindow: row.contextWindow,
			maxOutput: 0,
			goTokensPerMonth: row.goTokensPerMonth,
			goApiUsdPerMonth: row.goApiUsdPerMonth,
			inputPerM: row.baseInputPerM,
			outputPerM: row.baseOutputPerM,
			cacheReadPerM: row.baseCacheReadPerM,
			cacheWritePerM: null,
			subInputPerM: row.subInputPerM,
			subOutputPerM: row.subOutputPerM,
			subCacheReadPerM: row.subCacheReadPerM,
			piMonthTokens: local.tokens,
			piMonthRequests: local.requests,
			piMonthUsd: local.usd,
			pi5hRequests: local.requests5h,
			pi7dTokens: local.tokens7d,
			pi7dUsd: local.usd7d,
			pi7dRequests: local.requests7d,
			activeSessions: local.activeSessions,
			lastActivityMs: local.lastActivityMs,
		};
	});
	return sortModels(models);
}

/**
 * Parses Synthetic's `GET /openai/v1/models` payload: groups category aliases (`syn:*`, `infinite:*`) under their
 * canonical `hf:<slug>` model by `hugging_face_id`, merges live prices with the Go plan reference (token allowances,
 * subscription-discounted rates) and attaches local Pi usage across canonical + alias ids.
 */
export function parseSyntheticModels(
	payload: unknown,
	stats?: Map<string, SyntheticLocalModelStats>,
): SyntheticModelInfo[] {
	const rec = asRecord(payload);
	const list = Array.isArray(rec?.data)
		? (rec.data as unknown[])
		: Array.isArray(payload)
			? (payload as unknown[])
			: null;
	if (list === null) throw new Error("Synthetic models response did not include a data array");
	const entries = list.map(liveEntryOf).filter((e): e is LiveSyntheticEntry => e !== null);
	if (entries.length === 0) throw new Error("Synthetic models response had no models");

	const groups = new Map<string, LiveSyntheticEntry[]>();
	for (const entry of entries) {
		const key = entry.slug.toLowerCase();
		const group = groups.get(key);
		if (group === undefined) groups.set(key, [entry]);
		else group.push(entry);
	}

	const models: SyntheticModelInfo[] = [];
	for (const [, group] of groups) {
		const ref = referenceForSlug((group[0] as LiveSyntheticEntry).slug);
		const canonical =
			group.find((e) => e.id === `hf:${e.slug}`) ??
			group.find((e) => e.id.startsWith("hf:")) ??
			(group[0] as LiveSyntheticEntry);
		const aliases = [...new Set(group.filter((e) => e.id !== canonical.id).map((e) => e.id))].sort();
		const priced = [canonical, ...group.filter((e) => e !== canonical)].find((e) => e.inputPerM !== null);
		const slug = canonical.slug;
		const displayFromSlug = slug.includes("/") ? (slug.split("/")[1] ?? slug) : slug;
		const name =
			ref?.name ??
			(canonical.displayName !== "" && canonical.displayName !== canonical.id
				? canonical.displayName
				: displayFromSlug);
		const maxOf = (pick: (e: LiveSyntheticEntry) => number): number =>
			group.reduce((max, e) => Math.max(max, pick(e)), 0);
		const local = sumLocal([canonical.id, ...aliases], stats);
		models.push({
			id: canonical.id,
			name,
			slug,
			family: slug.split("/")[0] ?? "",
			description: group.find((e) => e.description !== "")?.description ?? ref?.description ?? "",
			beta: ref?.beta ?? false,
			aliases,
			contextWindow: maxOf((e) => e.contextWindow) || (ref?.contextWindow ?? 0),
			maxOutput: maxOf((e) => e.maxOutput),
			goTokensPerMonth: ref?.goTokensPerMonth ?? null,
			goApiUsdPerMonth: ref?.goApiUsdPerMonth ?? null,
			inputPerM: priced?.inputPerM ?? ref?.baseInputPerM ?? 0,
			outputPerM: priced?.outputPerM ?? ref?.baseOutputPerM ?? 0,
			cacheReadPerM: priced?.cacheReadPerM ?? ref?.baseCacheReadPerM ?? null,
			cacheWritePerM: priced?.cacheWritePerM ?? null,
			subInputPerM: ref?.subInputPerM ?? null,
			subOutputPerM: ref?.subOutputPerM ?? null,
			subCacheReadPerM: ref?.subCacheReadPerM ?? null,
			piMonthTokens: local.tokens,
			piMonthRequests: local.requests,
			piMonthUsd: local.usd,
			pi5hRequests: local.requests5h,
			pi7dTokens: local.tokens7d,
			pi7dUsd: local.usd7d,
			pi7dRequests: local.requests7d,
			activeSessions: local.activeSessions,
			lastActivityMs: local.lastActivityMs,
		});
	}
	return sortModels(models);
}

/** Every live id a Synthetic catalog covers (canonical ids and aliases), for attributing local transcripts. */
export function syntheticModelIds(models: readonly SyntheticModelInfo[]): string[] {
	const out = new Set<string>();
	for (const m of models) {
		out.add(m.id);
		for (const a of m.aliases) out.add(a);
	}
	return [...out];
}

export type SyntheticAdviceTarget = { modelId: string; name: string; reason: string };

export type SyntheticAdvice = {
	level: "ok" | "tip" | "warn" | "urgent";
	badge: string;
	headline: string;
	detail: string;
	targetsLabel: string;
	targets: SyntheticAdviceTarget[];
};

function windowIn(seconds: number): string {
	const safe = Math.max(0, Math.floor(seconds));
	const d = Math.floor(safe / 86_400);
	const h = Math.floor((safe % 86_400) / 3600);
	const m = Math.floor((safe % 3600) / 60);
	if (d > 0) return `${d}d ${h}h`;
	if (h > 0) return `${h}h ${m}m`;
	return `${m}m`;
}

function resetInText(resetsAt: string, nowMs: number): string {
	const ms = Date.parse(resetsAt);
	if (Number.isNaN(ms)) return "";
	return windowIn(Math.max(0, (ms - nowMs) / 1000));
}

function allowanceReason(m: SyntheticModelInfo): string {
	const parts: string[] = [];
	if (m.goTokensPerMonth !== null) parts.push(`${formatTokens(m.goTokensPerMonth)} tokens/mo on Go`);
	if (m.goApiUsdPerMonth !== null) parts.push(`${formatUsd(m.goApiUsdPerMonth)} API value`);
	if (m.subInputPerM !== null && m.subOutputPerM !== null) {
		parts.push(`sub rate ${formatUsd(m.subInputPerM)}/${formatUsd(m.subOutputPerM)} per M in/out`);
	} else {
		parts.push(`${formatUsd(m.inputPerM)}/${formatUsd(m.outputPerM)} per M in/out`);
	}
	if (m.beta) parts.push("Beta");
	return parts.join(" · ");
}

/** Models that stretch the Go plan the furthest: the largest monthly token allowances in the catalog. */
export function bestAllowanceModels(all: readonly SyntheticModelInfo[], limit = 3): SyntheticModelInfo[] {
	return all
		.filter((m) => m.goTokensPerMonth !== null)
		.sort((a, b) => (b.goTokensPerMonth ?? 0) - (a.goTokensPerMonth ?? 0))
		.slice(0, limit);
}

/** Whether a model's local Pi usage is eating a big share of its Go token allowance (>= 50% in the last 30 days). */
export function modelAllowanceUsedRatio(m: SyntheticModelInfo): number {
	if (m.goTokensPerMonth === null || m.goTokensPerMonth <= 0 || m.piMonthTokens <= 0) return 0;
	return m.piMonthTokens / m.goTokensPerMonth;
}

function alternativesFor(m: SyntheticModelInfo, all: readonly SyntheticModelInfo[], limit = 2): SyntheticModelInfo[] {
	return all
		.filter((c) => c.id !== m.id && c.goTokensPerMonth !== null)
		.sort((a, b) => (b.goTokensPerMonth ?? 0) - (a.goTokensPerMonth ?? 0))
		.slice(0, limit);
}

/**
 * Decides when the user should switch Synthetic models and which models to move to, from the live quota windows
 * (plan weekly percentage, subscription requests, hourly search) and which models their Pi sessions are using.
 */
export function computeSyntheticAdvice(synth: SyntheticInfo, nowMs: number): SyntheticAdvice {
	const all = synth.models;
	const stretches = bestAllowanceModels(all, 3);
	const targets: SyntheticAdviceTarget[] = stretches.map((m) => ({
		modelId: m.id,
		name: m.name,
		reason: allowanceReason(m),
	}));
	const targetsLabel = "Best Go plan allowance-stretchers";

	if (!synth.configured || all.length === 0) {
		return {
			level: "ok",
			badge: "NO DATA",
			headline: "Synthetic limits will appear once a Synthetic key is configured",
			detail: "Add the synthetic provider in Pi Roam's Models (models.json) or set SYNTHETIC_API_KEY, then refresh.",
			targetsLabel,
			targets,
		};
	}

	const active = all
		.filter((m) => m.activeSessions > 0 || m.piMonthTokens > 0)
		.sort(
			(a, b) =>
				b.piMonthTokens - a.piMonthTokens ||
				b.activeSessions - a.activeSessions ||
				b.lastActivityMs - a.lastActivityMs,
		);
	const current = active[0] ?? null;
	const worst = [...synth.windows].sort((a, b) => b.usedPercent - a.usedPercent)[0] ?? null;
	const limited = synth.windows.filter((w) => w.limited || w.usedPercent >= 100);
	const usageLine =
		synth.windows.length === 0
			? "No quota windows were reported."
			: synth.windows
					.map((w) => {
						const reset = resetInText(w.resetsAt, nowMs);
						const amount =
							w.unit === "requests" ? `${w.used}/${w.limit}` : `${Math.round(w.usedPercent * 10) / 10}% used`;
						return `${w.label}: ${amount}${reset !== "" ? ` (resets in ${reset})` : ""}`;
					})
					.join(" · ");

	const overModel = active.find((m) => modelAllowanceUsedRatio(m) >= 0.5) ?? null;

	// 1. A window is exhausted or nearly exhausted.
	if (limited.length > 0 || (worst !== null && worst.usedPercent >= 90)) {
		const w = limited[0] ?? worst;
		const reset = w !== null ? resetInText(w.resetsAt, nowMs) : "";
		return {
			level: "urgent",
			badge: "SWITCH NOW",
			headline:
				w !== null
					? `${w.label} is ${w.usedPercent >= 100 || w.limited ? "used up" : `${Math.round(w.usedPercent)}% used`}${reset !== "" ? ` — resets in ${reset}` : ""}`
					: "Synthetic quota is nearly used up",
			detail: `${usageLine}. Move to the lightest models on the plan until the window resets, then come back to heavier ones.`,
			targetsLabel,
			targets,
		};
	}
	// 2. A window is getting tight.
	if (worst !== null && worst.usedPercent >= 75) {
		const reset = resetInText(worst.resetsAt, nowMs);
		return {
			level: "warn",
			badge: "SWITCH SOON",
			headline: `${worst.label} is ${Math.round(worst.usedPercent)}% used${reset !== "" ? ` — resets in ${reset}` : ""}`,
			detail: `${usageLine}. Consider dropping to a lighter model for routine work.`,
			targetsLabel,
			targets,
		};
	}
	// 3. One model is eating its own Go allowance.
	if (overModel !== null) {
		const pct = Math.round(modelAllowanceUsedRatio(overModel) * 100);
		const alt = alternativesFor(overModel, all, 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			level: "warn",
			badge: "WATCH MODEL",
			headline: `${overModel.name} has used ~${pct}% of its ${formatTokens(overModel.goTokensPerMonth ?? 0)} tokens/mo Go allowance`,
			detail: `${usageLine}. For routine work try ${alt || "a larger-allowance model"}.`,
			targetsLabel,
			targets,
		};
	}
	// 4. Some headroom has been used: a tip with the stretch picks.
	if (worst !== null && worst.usedPercent >= 50) {
		const reset = resetInText(worst.resetsAt, nowMs);
		return {
			level: "tip",
			badge: "WATCH QUOTA",
			headline: `${worst.label} is ${Math.round(worst.usedPercent)}% used${reset !== "" ? ` — resets in ${reset}` : ""}`,
			detail: `${usageLine}. Nothing to do yet; these models stretch the plan the furthest if it gets tight.`,
			targetsLabel,
			targets,
		};
	}
	return {
		level: "ok",
		badge: "NO SWITCH NEEDED",
		headline: "Plan quota has comfortable headroom",
		detail: `${usageLine}. ${current !== null ? `You are on ${current.name}. ` : ""}Stay on your current models.`,
		targetsLabel,
		targets,
	};
}

/** Per-row advice for the Synthetic model table: use, allowance pressure and what to move to. */
/** One model's monthly token allowance usage line for the weekly-credit-pool explanation. */
export type CreditPoolRow = {
	modelId: string;
	name: string;
	usedTokens: number;
	allowanceTokens: number | null;
	/** Percent of the model's monthly Go allowance used in Pi (Pi-only estimate), or null when no allowance is known. */
	usedPercent: number | null;
	/** e.g. "DeepSeek V4.1 Flash 12/14: 280M / 811M monthly tokens used (34.5%), but the shared weekly credit pool is 91.7% used". */
	text: string;
};

export type CreditPoolSummary = {
	/** True when Synthetic reported a weekly plan window (planWeekly or weeklyToken). */
	hasWeekly: boolean;
	/** Weekly credit pool used percent (0–100), or 0 when no weekly window was reported. */
	weeklyUsedPercent: number;
	/** Weekly credit pool left percent (0–100), or 0. */
	weeklyLeftPercent: number;
	/** One-sentence answer about which limit is the one being reached. */
	verdict: string;
	rows: CreditPoolRow[];
};

/**
 * Compares the shared weekly credit pool (the subscription-wide budget that regenerates slowly, e.g. +2% at a time)
 * with each model's own monthly token allowance — so "34% of DeepSeek's monthly tokens" and "92% of weekly credits"
 * read as two different meters instead of a contradiction.
 */
export function creditPoolSummary(synth: SyntheticInfo): CreditPoolSummary {
	const weekly =
		synth.windows.find((w) => w.id === "planWeekly") ?? synth.windows.find((w) => w.id === "weeklyToken") ?? null;
	const weeklyUsedPercent = weekly !== null ? Math.round(weekly.usedPercent * 10) / 10 : 0;
	const weeklyLeftPercent = weekly !== null ? Math.max(0, Math.round((100 - weekly.usedPercent) * 10) / 10) : 0;
	const usedModels = synth.models
		.filter((m) => m.piMonthTokens > 0 || m.activeSessions > 0)
		.sort(
			(a, b) =>
				b.piMonthTokens - a.piMonthTokens || b.activeSessions - a.activeSessions || a.name.localeCompare(b.name),
		);
	const rows: CreditPoolRow[] = usedModels.map((m) => {
		const allowance = m.goTokensPerMonth;
		const usedPercent =
			allowance !== null && allowance > 0 ? Math.round((m.piMonthTokens / allowance) * 1000) / 10 : null;
		const allowancePart =
			allowance !== null && usedPercent !== null
				? `${formatTokens(m.piMonthTokens)} / ${formatTokens(allowance)} monthly tokens used (${usedPercent}%)`
				: `${formatTokens(m.piMonthTokens)} tokens used in 30 days`;
		const text =
			weekly !== null
				? `${m.name}: ${allowancePart}, but the shared weekly credit pool is ${weeklyUsedPercent}% used`
				: `${m.name}: ${allowancePart}`;
		return {
			modelId: m.id,
			name: m.name,
			usedTokens: m.piMonthTokens,
			allowanceTokens: allowance,
			usedPercent,
			text,
		};
	});
	let verdict = "No weekly credit pool was reported; per-model monthly token allowances are listed below.";
	if (weekly !== null) {
		const leftText = `${weeklyLeftPercent}% left`;
		if (weeklyUsedPercent >= 75) {
			verdict = `The shared weekly credit pool is ${weeklyUsedPercent}% used (${leftText}) — that is the limit that is nearly hit, not the per-model monthly token allowance.`;
		} else if (weeklyUsedPercent >= 50) {
			verdict = `The shared weekly credit pool is ${weeklyUsedPercent}% used (${leftText}) — keep an eye on it; per-model monthly token allowances are separate limits.`;
		} else {
			verdict = `The shared weekly credit pool is ${weeklyUsedPercent}% used (${leftText}) — plenty of room; per-model monthly token allowances are separate limits.`;
		}
	}
	return { hasWeekly: weekly !== null, weeklyUsedPercent, weeklyLeftPercent, verdict, rows };
}

export function syntheticModelRowAdvice(
	m: SyntheticModelInfo,
	all: readonly SyntheticModelInfo[],
): { text: string; tone: "good" | "warn" | "neutral" } {
	const inUse = m.activeSessions > 0 || m.piMonthTokens > 0;
	const ratio = modelAllowanceUsedRatio(m);
	if (inUse && ratio >= 0.5) {
		const alt = alternativesFor(m, all, 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			text: `In use · ~${Math.round(ratio * 100)}% of its ${formatTokens(m.goTokensPerMonth ?? 0)} tokens/mo Go allowance used in Pi (30 days) — move routine work to ${alt || "a larger-allowance model"}`,
			tone: "warn",
		};
	}
	if (m.goTokensPerMonth === null) {
		return {
			text: `${inUse ? "In use · " : ""}Not in the Go plan reference — usage-based pricing only (no monthly token allowance listed).`,
			tone: "neutral",
		};
	}
	if (m.goTokensPerMonth >= 1e9) {
		return {
			text: `${inUse ? "In use · " : ""}Excellent allowance-stretcher (${formatTokens(m.goTokensPerMonth)} tokens/mo on Go, ${formatUsd(m.goApiUsdPerMonth ?? 0)} API value) — top target when the plan gets tight.`,
			tone: "good",
		};
	}
	if (m.goTokensPerMonth <= 50e6) {
		const alt = alternativesFor(m, all, 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			text: `${inUse ? "In use · " : ""}Small Go allowance (${formatTokens(m.goTokensPerMonth)} tokens/mo) — expensive on the plan. Move routine work to ${alt}.`,
			tone: "warn",
		};
	}
	return {
		text: `${inUse ? "In use · " : ""}Balanced option (${formatTokens(m.goTokensPerMonth)} tokens/mo on Go, ${formatUsd(m.goApiUsdPerMonth ?? 0)} API value).`,
		tone: "neutral",
	};
}
