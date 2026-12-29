// "Recommended Provider / Model Now" for the Status Dashboard: decides whether the owner's preferred model
// (DeepSeek V4.1 Flash 1214) is best used right now, on which provider, or how long to wait — and, when it isn't
// the pick, which model on which provider is the best next choice for coding work (Python, TypeScript, JavaScript,
// Rust, Go). Pure data/logic (no Node I/O) so the page and tests share the exact same rules.
//
// Research basis (snapshot taken Dec 2026): the live model descriptions from OpenCode Go's `/zen/go/v1/models` and
// Synthetic's `/openai/v1/models`, plus Artificial Analysis indices (intelligence / coding-agent / engineering) and
// Design Arena arena scores (code categories / full-stack / website) as published on OpenRouter. Numbers are baked
// into MODEL_RESEARCH; live prices, caps, allowances, peak multipliers and usage come from the snapshot.

import type {
	GoModelInfo,
	GoUsageWindow,
	HostAgent,
	OpenCodeGoInfo,
	RecentUsage,
	SyntheticInfo,
	SyntheticModelInfo,
} from "./contract.ts";
import { formatCount, formatUsd } from "./go-models.ts";
import { formatCountdown, formatMinute, nextPeakChange } from "./local-time.ts";
import { formatTokens } from "./synthetic-models.ts";

/** The model the owner prefers to use whenever it's a sensible choice. */
export const PREFERRED_MODEL = {
	name: "DeepSeek V4.1 Flash 1214",
	syntheticSlug: "deepseek-ai/DeepSeek-V4.1-Flash-1214",
	/** OpenCode Go model ids for it, best first (the -fast variant serves the same model at a higher price). */
	goIds: ["deepseek-v4.1-flash", "deepseek-v4.1-flash-fast"],
} as const;

export type ProviderId = "synthetic" | "opencode-go";
const PROVIDER_LABEL: Record<ProviderId, string> = {
	synthetic: "Synthetic Go",
	"opencode-go": "OpenCode Go",
};

// ---------------------------------------------------------------------------------------------------------------
// Research reference: model coding capability snapshot
// ---------------------------------------------------------------------------------------------------------------

export type ModelResearchRow = {
	/** Identifiers the row matches: model ids, slugs, display names (normalized on lookup). */
	keys: readonly string[];
	name: string;
	/** Artificial Analysis indices (0–100), or null when not published. */
	aaIntelligence: number | null;
	aaCodingAgent: number | null;
	aaEngineering: number | null;
	/** Design Arena Elo scores, or null when the model isn't on that arena. */
	arenaCodeElo: number | null;
	arenaFullstackElo: number | null;
	arenaWebsiteElo: number | null;
	/** Editorial 0–100 score for models with no benchmark data. */
	fallbackScore: number | null;
	note: string;
};

const R = (
	keys: readonly string[],
	name: string,
	aa: readonly [intelligence: number | null, codingAgent: number | null, engineering: number | null],
	arena: readonly [code: number | null, fullstack: number | null, website: number | null],
	note: string,
	fallbackScore: number | null = null,
): ModelResearchRow => ({
	keys,
	name,
	aaIntelligence: aa[0],
	aaCodingAgent: aa[1],
	aaEngineering: aa[2],
	arenaCodeElo: arena[0],
	arenaFullstackElo: arena[1],
	arenaWebsiteElo: arena[2],
	fallbackScore,
	note,
});

/** Coding-capability research snapshot for every model on the owner's two providers (Dec 2026). */
export const MODEL_RESEARCH: readonly ModelResearchRow[] = [
	// DeepSeek
	R(
		[
			"deepseek-v4.1-flash",
			"DeepSeek V4.1 Flash 1214",
			"deepseek-ai/DeepSeek-V4.1-Flash-1214",
			"deepseek/deepseek-v4.1-flash-1214",
		],
		"DeepSeek V4.1 Flash 1214",
		[40, 49, 42],
		[1382, 1408, 1361],
		"December 14 update for coding agents and computer use: parallel tool calls, 1M context (524K on Synthetic); strong on long-horizon agentic tasks and project building.",
	),
	R(
		["deepseek-v4.1-flash-fast", "DeepSeek V4.1 Flash 1214 Fast"],
		"DeepSeek V4.1 Flash 1214 Fast",
		[40, 49, 42],
		[1382, 1408, 1361],
		"Faster serving of DeepSeek V4.1 Flash 1214 — the same model at a higher token price and a smaller Go cap.",
	),
	R(
		["deepseek-v4-pro", "DeepSeek V4 Pro"],
		"DeepSeek V4 Pro",
		[null, null, null],
		[1282, 948, 1273],
		"Flagship DeepSeek (April 2026, 1.6T total / 49B active) for coding, reasoning and agentic work.",
	),
	// Kimi
	R(
		["kimi-k3", "Kimi K3"],
		"Kimi K3",
		[null, null, null],
		[1410, 1363, 1395],
		"Multimodal Kimi with 1M context and always-on thinking for long-horizon agent work (July 2026).",
	),
	R(
		["kimi-k3.1-pro", "Kimi K3.1 Pro", "moonshotai/Kimi-K3.1-Pro"],
		"Kimi K3.1 Pro",
		[43, 49, 47],
		[1408, 1397, 1377],
		"Flagship 2.8T-parameter Kimi (Oct 2026), 1M context, always-on reasoning; long-horizon coding, 3D and research.",
	),
	R(
		["kimi-k3.1-pro-fast", "Kimi K3.1 Pro Fast"],
		"Kimi K3.1 Pro Fast",
		[43, 49, 47],
		[1408, 1397, 1377],
		"Faster serving of Kimi K3.1 Pro — the same model at about 2× the token price and a smaller Go cap.",
	),
	R(
		["kimi-k3.2-flash", "Kimi K3.2 Flash"],
		"Kimi K3.2 Flash",
		[44, null, 47],
		[null, null, null],
		"Kimi's first Flash tier (Dec 2026): cost-efficient multimodal reasoning, 1M context, always-on thinking for everyday coding and agents.",
	),
	// GLM
	R(
		["glm-5.3", "GLM-5.3", "zai-org/GLM-5.3"],
		"GLM 5.3",
		[null, 40, 34],
		[1337, 1410, 1328],
		"Z.ai's flagship (Aug 2026) for long-horizon coding, agents and complex project delivery; Synthetic calls it Fable-equivalent and especially good at finding bugs.",
	),
	R(
		["glm-5.3-fast", "GLM-5.3 Fast"],
		"GLM 5.3 Fast",
		[null, 40, 34],
		[1337, 1410, 1328],
		"High-speed serving of GLM 5.3 — the same model at about 2× the token price.",
	),
	R(
		["glm-5.4", "GLM-5.4"],
		"GLM 5.4",
		[37, null, 43],
		[1340, 1382, 1305],
		"Flagship GLM with native vision and Z.ai's Loop Transformer architecture (Dec 2026); generalized coding and complex project delivery.",
	),
	R(
		["glm-5.3-flash", "GLM-5.3-Flash", "zai-org/GLM-5.3-Flash"],
		"GLM 5.3 Flash",
		[26, 37, 32],
		[1321, null, 1306],
		"Z.ai's native multimodal Flash model for efficient coding and long-horizon agent tasks (Aug 2026); Synthetic rates it Opus-4.8-equivalent with vision.",
	),
	R(
		["glm-4.7-flash", "GLM-4.7-Flash", "zai-org/GLM-4.7-Flash", "GLM 4.7 Flash"],
		"GLM 4.7 Flash",
		[null, null, null],
		[1220, null, 1232],
		"30B-class GLM (Jan 2026) optimized for agentic coding, balancing performance and efficiency; huge 2.2B-token Go allowance.",
	),
	// OpenAI
	R(
		["gpt-5.6-luna", "GPT-5.6 Luna"],
		"GPT-5.6 Luna",
		[null, null, null],
		[null, null, null],
		"Cost-efficient GPT-5.6 model for fast, high-volume workloads (Jul 2026).",
		50,
	),
	R(
		["gpt-6-luna", "GPT-6 Luna"],
		"GPT-6 Luna",
		[24, null, 29],
		[null, null, null],
		"OpenAI's most efficient GPT-6 model for focused, high-volume tasks (Sep 2026); fast and cheap for routine edits.",
	),
	R(
		["gpt-oss-120b", "openai/gpt-oss-120b", "GPT-OSS-120B"],
		"GPT-OSS-120B",
		[null, null, null],
		[null, null, null],
		"OpenAI's 117B open-weight reasoning MoE from August 2025; dated for hard coding, fine for simple edits, with a big 2.2B-token allowance.",
		25,
	),
	// Anthropic
	R(
		["claude-haiku-5-5", "Claude Haiku 5.5", "anthropic/claude-haiku-5.5"],
		"Claude Haiku 5.5",
		[34, 30, 39],
		[1336, 1256, 1303],
		"Anthropic's small fast Claude (Oct 2026) for high-volume work, subagents and computer use.",
	),
	// MiniMax
	R(
		["minimax-m3", "MiniMax-M3"],
		"MiniMax M3",
		[null, null, null],
		[1286, 1255, 1295],
		"MiniMax multimodal coding model for long-context reasoning and agent tasks (Jun 2026).",
	),
	R(
		["minimax-m3.1-flash", "MiniMax M3.1 Flash"],
		"MiniMax M3.1 Flash",
		[null, null, null],
		[null, null, null],
		"MiniMax's frontier multimodal Flash model (Oct 2026), 1M context, tunable thinking depth; big gains on agentic and coding benchmarks.",
		62,
	),
	R(
		["minimax-m4", "MiniMax M4"],
		"MiniMax M4",
		[43, null, 47],
		[null, null, null],
		"Flagship 2.74T total / 66B active multimodal MiniMax (Dec 2026) for demanding agentic work and complex software engineering.",
	),
	// Xiaomi MiMo
	R(
		["mimo-v2.6-pro", "MiMo-V2.6-Pro"],
		"MiMo-V2.6-Pro",
		[27, null, 31],
		[1369, null, 1363],
		"Xiaomi's 1T+ flagship (Sep 2026) for multimodal reasoning and coding-agent execution.",
	),
	R(
		["mimo-v2.6-flash", "MiMo-V2.6-Flash"],
		"MiMo-V2.6-Flash",
		[null, null, null],
		[null, null, null],
		"Xiaomi's 309B/15B-active MoE (Sep 2026) for multimodal coding agents and long-context automation.",
		50,
	),
	// Qwen
	R(
		["qwen3.7-plus", "Qwen3.7 Plus"],
		"Qwen3.7 Plus",
		[null, null, null],
		[1311, 1205, 1312],
		"Qwen multimodal reasoning model for visual analysis, planning and tool use (Jun 2026).",
	),
	R(
		["qwen3.8-max", "Qwen3.8 Max"],
		"Qwen3.8 Max",
		[null, null, null],
		[null, null, null],
		"2.4-trillion-parameter multimodal Qwen flagship (Aug 2026) for coding, professional work and long-horizon agentic workflows.",
		68,
	),
	R(
		["qwen3.8-flash", "Qwen3.8 Flash"],
		"Qwen3.8 Flash",
		[null, null, null],
		[null, null, null],
		"Qwen vision-language model for visual reasoning, documents and agent tasks (Aug 2026).",
		52,
	),
	R(
		["qwen3.8-27b", "Qwen3.8-27B", "Qwen/Qwen3.8-27B", "Qwen/Qwen3.8-27B-FP8", "Qwen 3.8 27B"],
		"Qwen 3.8 27B",
		[null, null, null],
		[null, null, null],
		"Small dense vision-language Qwen (Aug 2026) for coding, professional workflows and long-running agent tasks; fast, 262K context.",
		58,
	),
	R(
		["qwen4-max", "Qwen4 Max"],
		"Qwen4 Max",
		[39, null, 46],
		[null, null, null],
		"Flagship Qwen4 (Nov 2026) for coding, office productivity, frontend design and complex agentic tasks.",
	),
	// Others on OpenCode Go
	R(
		["grok-4.7", "Grok 4.7"],
		"Grok 4.7",
		[34, 42, 39],
		[1319, 1326, 1294],
		"xAI's frontier model (Sep 2026), strong at long-running software engineering and verifying its own work.",
	),
	R(
		["gemini-4-argon", "Gemini 4 Argon"],
		"Gemini 4 Argon",
		[null, 45, null],
		[1382, 1310, 1368],
		"Google's flagship reasoning model (Oct 2026) for complex software engineering, math, science and autonomous agents.",
	),
	R(
		["step-5", "Step 5"],
		"Step 5",
		[37, null, 43],
		[1367, null, 1344],
		"StepFun's 600B total / 27B active flagship (Dec 2026) for agentic work, coding and professional tasks; text, image and video input.",
	),
	R(
		["hy4", "Hy4"],
		"Hy4",
		[32, null, 38],
		[1311, 1368, 1304],
		"Tencent's next-generation multimodal productivity model (Nov 2026) with stronger agent and complex task execution.",
	),
	R(
		["hy4-flash", "Hy4.1 flash", "Hy4.1 Flash", "tencent/hy4.1-flash", "tencent/hy4-flash"],
		"Hy4.1 flash",
		[22, null, 27],
		[1274, null, 1273],
		"Tencent's lower-cost Hy4 tier (Nov 2026), 1M context, for everyday agent and productivity tasks.",
	),
	R(
		["longcat-2.5", "LongCat-2.5"],
		"LongCat-2.5",
		[null, null, null],
		[null, null, null],
		"Meituan's multimodal reasoning model (Nov 2026) for long-horizon coding and agent tasks, 1M context.",
		55,
	),
	R(
		["subq-savant-1.4", "SubQ Savant 1.4"],
		"SubQ Savant 1.4",
		[null, null, null],
		[null, null, null],
		"Subquadratic's long-context reasoning model (Dec 2026): reads up to 4M tokens per request, tool calling, structured outputs, image and PDF input.",
		84,
	),
	R(
		["subq-savant-1.5", "SubQ Savant 1.5", "subquadratic/subq-savant-1.5"],
		"SubQ Savant 1.5",
		[38, 51, 40],
		[null, null, null],
		"Subquadratic's long-context reasoning model (Dec 2026): traces dependencies across a codebase, reads up to 4M tokens per request, multi-step tool use.",
	),
	R(
		["muse-ember-1.1", "Muse Ember 1.1", "meta/muse-ember-1.1"],
		"Muse Ember 1.1",
		[37, 46, 42],
		[null, null, null],
		"Meta's efficient reasoning model (Dec 2026) for high-volume agent work: tool calls, coding subtasks, routing and extraction.",
	),
	// Synthetic-only
	R(
		["amazon-fmr/ergo", "amazon/ergo-1.0", "Amazon Ergo", "Ergo"],
		"Amazon Ergo",
		[35, null, 39],
		[null, null, null],
		"Amazon's open-weight agentic reasoning model (Dec 2026, 1.1T total / 55B active) for agent and software development work; Synthetic calls it Fable-equivalent, especially good at coding.",
	),
	R(
		["thinkingmachines/inkling-2-mini", "Inkling 2 Mini"],
		"Inkling 2 Mini",
		[19, null, 26],
		[null, null, null],
		"Thinking Machines' tiny 3.4B-active looped-transformer coding and vision model (Nov 2026); fast, 1M context.",
	),
];

const QUANT_SUFFIX = /-(?:fp8|fp4|bf16|fp16|int8|int4|awq|gguf|nvfp4|mxfp4)$/i;

/**
 * Normalized lookup key of a model identifier (id, slug or display name): lowercase alphanumerics, its org prefix
 * (e.g. `zai-org/`, `hf:`) and a trailing quantization tag (`-FP8`, `-BF16`, …) stripped.
 */
export function modelKey(identifier: string): string {
	let s = identifier.trim().toLowerCase();
	if (s.startsWith("hf:")) s = s.slice(3);
	const slash = s.lastIndexOf("/");
	if (slash >= 0) s = s.slice(slash + 1);
	while (QUANT_SUFFIX.test(s)) s = s.replace(QUANT_SUFFIX, "");
	return s.replace(/[^a-z0-9]+/g, "");
}

function keyVariants(identifier: string): string[] {
	const out = new Set<string>();
	const stripped = modelKey(identifier);
	if (stripped !== "") out.add(stripped);
	const full = identifier
		.trim()
		.toLowerCase()
		.replace(/^hf:/, "")
		.replace(QUANT_SUFFIX, "")
		.replace(/[^a-z0-9]+/g, "");
	if (full !== "") out.add(full);
	return [...out];
}

const RESEARCH_BY_KEY: ReadonlyMap<string, ModelResearchRow> = (() => {
	const map = new Map<string, ModelResearchRow>();
	for (const row of MODEL_RESEARCH) {
		for (const key of row.keys) {
			for (const variant of keyVariants(key)) {
				if (!map.has(variant)) map.set(variant, row);
			}
		}
	}
	return map;
})();

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const clamp100 = (n: number) => Math.max(0, Math.min(100, n));
const pctText = (n: number) => `${Math.round(n * 10) / 10}%`;

function rateUsd(n: number): string {
	if (!Number.isFinite(n)) return "—";
	if (n >= 1) return `$${n.toFixed(2)}`;
	if (n >= 0.01) return `$${n.toFixed(2)}`;
	return `$${n.toFixed(3)}`;
}

function localClock(atMs: number): string {
	if (!Number.isFinite(atMs) || atMs <= 0) return "";
	const d = new Date(atMs);
	return formatMinute(d.getHours() * 60 + d.getMinutes());
}

function contextText(tokens: number): string {
	if (!Number.isFinite(tokens) || tokens <= 0) return "";
	if (tokens >= 1_000_000) return `${Math.round(tokens / 1_000_000)}M context`;
	return `${Math.round(tokens / 1000)}K context`;
}

export type ModelCapability = {
	/** 0–100 coding capability score. */
	score: number;
	/** 0–100 web/full-stack signal (Design Arena website/full-stack Elo), or null when unavailable. */
	webScore: number | null;
	/** 0–100 reasoning (Artificial Analysis intelligence, normalized). */
	reasoning: number;
	/** 0–100 coding-agent / tool-use strength (AA coding-agent, normalized). */
	agent: number;
	/** 0–100 software-engineering strength (AA engineering, normalized). */
	engineering: number;
	/** 0–100 creative / multimodal signal (reasoning + vision/image/video/audio keywords + web arenas). */
	creative: number;
	/** Research display name ("" for models outside the snapshot). */
	name: string;
	/** How the score was derived ("AA coding-agent 49 · …"). */
	basis: string;
	/** Strengths sentence from the research snapshot. */
	note: string;
	/** True when the model is in the research snapshot. */
	known: boolean;
};

function capabilityFromResearch(r: ModelResearchRow): ModelCapability {
	const aaRaw = r.aaCodingAgent ?? r.aaIntelligence;
	const aaScore = aaRaw !== null ? clamp100(aaRaw * 1.75) : null;
	const arenaScore = r.arenaCodeElo !== null ? clamp100((r.arenaCodeElo - 1000) / 4.5) : null;
	let score: number;
	if (aaScore !== null && arenaScore !== null) score = 0.55 * aaScore + 0.45 * arenaScore;
	else if (aaScore !== null) score = aaScore;
	else if (arenaScore !== null) score = arenaScore;
	else score = r.fallbackScore ?? 50;
	const webElos = [r.arenaWebsiteElo, r.arenaFullstackElo].filter((v): v is number => v !== null);
	const webScore = webElos.length > 0 ? clamp100((Math.max(...webElos) - 1100) / 3) : null;
	const parts: string[] = [];
	if (r.aaCodingAgent !== null) parts.push(`AA coding-agent ${r.aaCodingAgent}`);
	if (r.aaIntelligence !== null) parts.push(`AA intelligence ${r.aaIntelligence}`);
	if (r.aaEngineering !== null) parts.push(`AA engineering ${r.aaEngineering}`);
	if (r.arenaCodeElo !== null) parts.push(`Design Arena code ${r.arenaCodeElo}`);
	const normalized = (v: number | null, fallback: number): number => (v === null ? fallback : clamp100(v * 1.75));
	const reasoning = normalized(r.aaIntelligence, score);
	const agent = normalized(r.aaCodingAgent, reasoning);
	const engineering = normalized(r.aaEngineering, agent);
	const creativeSignal = /vision|image|video|multimodal|audio|music|creative|graphic|design|3d/i.test(
		`${r.note} ${r.name}`,
	)
		? 10
		: 0;
	const creative = clamp100(0.65 * reasoning + 0.2 * (webScore ?? reasoning) + creativeSignal);
	return {
		score: Math.round(score),
		webScore,
		reasoning: Math.round(reasoning),
		agent: Math.round(agent),
		engineering: Math.round(engineering),
		creative: Math.round(creative),
		name: r.name,
		basis: parts.length > 0 ? parts.join(" · ") : "Editorial estimate (no benchmark entry)",
		note: r.note,
		known: true,
	};
}

/** Research-based coding capability of a model, looked up by any of its ids/slugs/names. */
export function capabilityFor(identifiers: readonly string[]): ModelCapability {
	for (const ident of identifiers) {
		if (ident === "") continue;
		for (const key of keyVariants(ident)) {
			const row = RESEARCH_BY_KEY.get(key);
			if (row !== undefined) return capabilityFromResearch(row);
		}
	}
	return {
		score: 50,
		webScore: null,
		reasoning: 50,
		agent: 50,
		engineering: 50,
		creative: 50,
		name: "",
		basis: "Not in the research snapshot — defaulted to a mid-range 50/100",
		note: "",
		known: false,
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Routes: one model on one provider, with cost, quota and availability
// ---------------------------------------------------------------------------------------------------------------

export type RouteStatus = "ok" | "peak" | "quota" | "limited" | "error" | "unconfigured" | "missing";

export type ModelRouteInfo = {
	provider: ProviderId;
	providerLabel: string;
	/** Provider model id ("" when the provider isn't configured or doesn't offer the model). */
	modelId: string;
	/** Ids to pick in Pi, best first (e.g. ["syn:large:text", "hf:deepseek-ai/…"] or ["deepseek-v4.1-flash"]). */
	pickIds: string[];
	name: string;
	contextWindow: number;
	capability: ModelCapability;
	/** Quota value 0–100: how cheaply one request burns the plan/meter. */
	economy: number;
	/** Remaining headroom 0–1 across the shared meters and this model's own cap/allowance. */
	headroom: number;
	rateText: string;
	/** Short rate for compact cards (no usage-based parenthetical), e.g. "$0.06 / $0.30 per M on the plan". */
	shortRateText: string;
	usageText: string;
	status: RouteStatus;
	statusLabel: string;
	detail: string;
	/** Peak multiplier in effect right now (1 = flat rate). */
	peakFactor: number;
	/** True when the model can be used now (flat rate or at a peak multiplier). */
	usableNow: boolean;
	/** ms until the route is flat-rate/healthy again (peak end, meter reset, quota regen); 0 when ok. */
	waitMs: number;
	waitUntilMs: number;
	waitReason: string;
	localSessions: number;
	localText: string;
	/** What is left on the provider's quotas for this model right now. */
	availableText: string;
	/** Recent local Pi usage on this provider (last 7 days + last 24 hours). */
	recentText: string;
	/** Days until the route's planning ceiling at the recent pace, or null when steady/unknown. */
	runwayDays: number | null;
	/** Human explanation of the runway projection. */
	runwayText: string;
	/** Route safety 0–100: 55% headroom to the hard limit + 45% runway to the 80% planning ceiling. */
	safety: number;
};

/** Synthetic quota windows that meter model usage (search/free-tool windows don't gate model requests). */
const SYNTHETIC_MODEL_WINDOWS = new Set(["planWeekly", "weeklyToken", "rollingFiveHour", "subscription"]);

function msUntil(iso: string, nowMs: number): number {
	if (iso === "") return 0;
	const at = Date.parse(iso);
	return Number.isNaN(at) ? 0 : Math.max(0, at - nowMs);
}

function syntheticPickIds(m: SyntheticModelInfo): string[] {
	const preferredAlias =
		m.aliases.find((a) => a === "syn:large:text") ?? m.aliases.find((a) => a.startsWith("syn:")) ?? m.aliases[0];
	const out: string[] = [];
	if (preferredAlias !== undefined) out.push(preferredAlias);
	if (m.id !== "" && !out.includes(m.id)) out.push(m.id);
	for (const alias of m.aliases) if (!out.includes(alias)) out.push(alias);
	return out;
}

function placeholderRoute(
	provider: ProviderId,
	status: RouteStatus,
	statusLabel: string,
	detail: string,
): ModelRouteInfo {
	return {
		provider,
		providerLabel: PROVIDER_LABEL[provider],
		modelId: "",
		pickIds: [],
		name: PREFERRED_MODEL.name,
		contextWindow: 0,
		capability: capabilityFor([PREFERRED_MODEL.name]),
		economy: 0,
		headroom: 0,
		rateText: "",
		shortRateText: "",
		usageText: "",
		status,
		statusLabel,
		detail,
		peakFactor: 1,
		usableNow: false,
		waitMs: 0,
		waitUntilMs: 0,
		waitReason: "",
		localSessions: 0,
		localText: "",
		availableText: "",
		recentText: "",
		runwayDays: null,
		runwayText: "",
		safety: 0,
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Headroom, recent use and runway: how long each provider keeps us going at the recent pace
// ---------------------------------------------------------------------------------------------------------------

/** Plan against reaching 80% of a quota (comfortable margin), while hard blocking stays at 90% (or 85% allowance/cap). */
const SAFE_CEILING_PCT = 80;
/** A week of projected runway (to the planning ceiling) earns full runway marks in the safety score. */
const RUNWAY_FULL_SCORE_DAYS = 7;
/** Synthetic weekly credits regenerate 100% over a week (in +2% steps, ~14.3%/day). */
const WEEKLY_REGEN_PCT_PER_DAY = 100 / 7;

type RouteForecast = {
	availableText: string;
	recentText: string;
	runwayDays: number | null;
	runwayText: string;
	safety: number;
};

function fmtShortDays(days: number): string {
	if (!Number.isFinite(days)) return "—";
	if (days >= 2) return `${days >= 10 ? Math.round(days) : Math.round(days * 10) / 10} days`;
	const hours = Math.max(0, days) * 24;
	if (hours >= 1) return `${hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
	return `${Math.max(1, Math.round(hours * 60))}m`;
}

function hasRecentUsage(recent: RecentUsage): boolean {
	return (
		recent.tokens7d > 0 ||
		recent.usd7d > 0 ||
		recent.requests7d > 0 ||
		recent.tokens24h > 0 ||
		recent.usd24h > 0 ||
		recent.requests24h > 0
	);
}

function safetyScoreOf(headroom: number, runwayDays: number | null, hasRecent: boolean): number {
	const runwayScore = runwayDays === null ? (hasRecent ? 1 : 0.6) : clamp01(runwayDays / RUNWAY_FULL_SCORE_DAYS);
	return Math.round(100 * (0.55 * clamp01(headroom) + 0.45 * runwayScore) * 10) / 10;
}

function syntheticRecentText(recent: RecentUsage): string {
	if (!hasRecentUsage(recent)) return "No Pi usage recorded in the last 7 days";
	let text = `Last 7d: ${formatTokens(recent.tokens7d)} tokens · ${formatCount(recent.requests7d)} req · $${recent.usd7d.toFixed(2)} API value`;
	if (recent.tokens24h > 0 || recent.usd24h > 0 || recent.requests24h > 0) {
		text += ` · last 24h: ${formatTokens(recent.tokens24h)} tokens · ${formatCount(recent.requests24h)} req · $${recent.usd24h.toFixed(2)}`;
	}
	return text;
}

function goRecentText(recent: RecentUsage): string {
	if (!hasRecentUsage(recent)) return "No Pi usage recorded in the last 7 days";
	let text = `Last 7d: ${formatCount(recent.requests7d)} req · $${recent.usd7d.toFixed(2)}`;
	if (recent.requests24h > 0 || recent.usd24h > 0) {
		text += ` · last 24h: ${formatCount(recent.requests24h)} req · $${recent.usd24h.toFixed(2)}`;
	}
	return text;
}

/** Synthetic route forecast: weekly credit pool with regeneration, plus the model's monthly token allowance. */
function syntheticForecast(
	synth: SyntheticInfo,
	model: SyntheticModelInfo,
	weekly: SyntheticInfo["windows"][number] | undefined,
	headroom: number,
	allowanceRatio: number,
): RouteForecast {
	const recent = synth.recent;
	const hasRecent = hasRecentUsage(recent);
	const weekUsed = weekly?.usedPercent ?? 0;
	const weekLeft = Math.max(0, 100 - weekUsed);
	const allowLeft = Math.max(0, 100 - allowanceRatio * 100);
	const allowParts: string[] = [];
	if (weekly !== undefined) allowParts.push(`${weekly.label}: ${pctText(weekLeft)} left`);
	if (model.goTokensPerMonth !== null) {
		const tokensLeft = Math.max(0, model.goTokensPerMonth - model.piMonthTokens);
		allowParts.push(
			`${model.name} allowance: ${pctText(allowLeft)} left (${formatTokens(tokensLeft)} of ${formatTokens(model.goTokensPerMonth)} tokens/mo)`,
		);
	}
	const availableText = allowParts.join(" · ") || "No quota windows reported";

	const dailyTokens = Math.max(recent.tokens7d / 7, recent.tokens24h);
	const dailyUsd = Math.max(recent.usd7d / 7, recent.usd24h);
	let runwayDays: number | null = null;
	let runwayText = "No recent Pi usage to project from";

	if (weekly !== undefined) {
		if (weekUsed >= 90) {
			runwayDays = 0;
			runwayText = `${weekly.label} is already at ${pctText(weekUsed)} (hard cutoff 90%)`;
		} else if (!hasRecent) {
			runwayText = "No recent Pi usage to project from";
		} else if (weekUsed <= 0) {
			runwayText = `${weekly.label} is full`;
		} else {
			// Calibrate the weekly pool's dollar size from how much of it the last 7 days of local usage consumed.
			const poolUsd = recent.usd7d > 0 ? recent.usd7d / (weekUsed / 100) : 0;
			const burnPctPerDay = poolUsd > 0 ? (dailyUsd / poolUsd) * 100 : 0;
			const regen = WEEKLY_REGEN_PCT_PER_DAY;
			if (burnPctPerDay > 0 && burnPctPerDay <= regen) {
				runwayText = `Steady: weekly pool regenerates ~${regen.toFixed(1)}%/day vs ~${burnPctPerDay.toFixed(1)}%/day recent use`;
			} else if (burnPctPerDay > 0) {
				const toCeiling = Math.max(0, SAFE_CEILING_PCT - weekUsed);
				if (toCeiling <= 0) {
					runwayDays = 0;
					runwayText = `Past the ${SAFE_CEILING_PCT}% planning line (${pctText(weekUsed)} used; hard cutoff 90%) — burning ~${burnPctPerDay.toFixed(1)}%/day vs ~${regen.toFixed(1)}%/day regen`;
				} else {
					const net = Math.max(0.01, burnPctPerDay - regen);
					runwayDays = toCeiling / net;
					runwayText = `~${fmtShortDays(runwayDays)} until ${weekly.label} reaches ${SAFE_CEILING_PCT}% at the recent pace (~${burnPctPerDay.toFixed(1)}%/day used vs ~${regen.toFixed(1)}%/day regen)`;
				}
			}
		}
	}

	// The model's own monthly Go token allowance.
	if (model.goTokensPerMonth !== null && model.goTokensPerMonth > 0 && dailyTokens > 0) {
		const safeTokens = (SAFE_CEILING_PCT / 100) * model.goTokensPerMonth;
		const remaining = safeTokens - model.piMonthTokens;
		if (remaining <= 0) {
			if (runwayDays === null || runwayDays > 0) {
				runwayDays = 0;
				runwayText = `Past the ${SAFE_CEILING_PCT}% planning line on ${model.name}'s monthly Go allowance (${pctText(allowanceRatio * 100)} used in Pi)`;
			}
		} else {
			const allowDays = remaining / dailyTokens;
			if (runwayDays === null || allowDays < runwayDays) {
				runwayDays = allowDays;
				runwayText = `~${fmtShortDays(allowDays)} until ${model.name} hits ${SAFE_CEILING_PCT}% of its monthly Go allowance at ${formatTokens(dailyTokens)} tokens/day`;
			}
		}
	}

	return {
		availableText,
		recentText: syntheticRecentText(recent),
		runwayDays,
		runwayText,
		safety: safetyScoreOf(headroom, runwayDays, hasRecent),
	};
}

/** One OpenCode Go window's runway to the planning ceiling before its reset. */
function goWindowRunway(
	label: string,
	win: GoUsageWindow,
	elapsedMs: number,
	scope: string,
	nowMs: number,
): { days: number; text: string } | null {
	if (win.status === "rate-limited") return { days: 0, text: `${label} meter is rate-limited` };
	if (win.percent <= 0 || win.resetsAt === "") return null;
	const resetsAt = Date.parse(win.resetsAt);
	if (Number.isNaN(resetsAt)) return null;
	const remainingMs = Math.max(0, resetsAt - nowMs);
	const elapsedDays = Math.max(elapsedMs, 3600_000) / (24 * 3600_000);
	const burnPctPerDay = win.percent / elapsedDays;
	const resetInDays = remainingMs / (24 * 3600_000);
	const toCeiling = SAFE_CEILING_PCT - win.percent;
	if (toCeiling <= 0) {
		return {
			days: 0,
			text: `${label} meter is at ${pctText(win.percent)}, past the ${SAFE_CEILING_PCT}% planning line (${scope}, resets in ${fmtShortDays(resetInDays)})`,
		};
	}
	const days = toCeiling / burnPctPerDay;
	if (days >= resetInDays) return null;
	return {
		days,
		text: `~${fmtShortDays(days)} until the ${label} meter reaches ${SAFE_CEILING_PCT}% at ${scope} pace (~${burnPctPerDay.toFixed(1)}%/day; resets in ${fmtShortDays(resetInDays)})`,
	};
}

/** OpenCode Go route forecast: shared 5h/weekly/monthly meters (elapsed average pace) plus the model's monthly cap. */
function goForecast(
	go: OpenCodeGoInfo,
	model: GoModelInfo,
	headroom: number,
	capRatio: number,
	capped: boolean,
	nowMs: number,
): RouteForecast {
	const recent = go.recent;
	const hasRecent = hasRecentUsage(recent);
	const capLeftUsd = capped ? Math.max(0, (model.monthlyLimitGo ?? 0) - model.piMonthSpendUsd) : 0;
	const allowParts = [
		`weekly ${pctText(100 - go.weekly.percent)} left`,
		`monthly ${pctText(100 - go.monthly.percent)} left`,
		`5h ${pctText(100 - go.rolling.percent)} left`,
		capped
			? `${model.name} cap ${formatUsd(capLeftUsd)} of ${formatUsd(model.monthlyLimitGo ?? 0)} left`
			: "unlimited model cap",
	];
	const availableText = allowParts.join(" · ");

	const candidates: { days: number; text: string }[] = [];
	const weekReset = Date.parse(go.weekly.resetsAt);
	const weekElapsed = Number.isNaN(weekReset) ? 0 : 7 * 24 * 3600_000 - Math.max(0, weekReset - nowMs);
	const week = goWindowRunway("weekly", go.weekly, weekElapsed, "this week's", nowMs);
	if (week !== null) candidates.push(week);
	const monthReset = Date.parse(go.monthly.resetsAt);
	const monthElapsed =
		go.monthlyStartMs !== null
			? nowMs - go.monthlyStartMs
			: Number.isNaN(monthReset)
				? 0
				: 30 * 24 * 3600_000 - Math.max(0, monthReset - nowMs);
	const month = goWindowRunway("monthly", go.monthly, monthElapsed, "this month's", nowMs);
	if (month !== null) candidates.push(month);
	const rollReset = Date.parse(go.rolling.resetsAt);
	const rollElapsed = Number.isNaN(rollReset) ? 0 : 5 * 3600_000 - Math.max(0, rollReset - nowMs);
	const roll = goWindowRunway("5-hour", go.rolling, rollElapsed, "the 5-hour", nowMs);
	if (roll !== null) candidates.push(roll);

	if (capped && model.monthlyLimitGo !== null && model.pi7dSpendUsd > 0) {
		const dailyModelUsd = model.pi7dSpendUsd / 7;
		const toCeiling = (SAFE_CEILING_PCT / 100) * model.monthlyLimitGo - model.piMonthSpendUsd;
		if (toCeiling <= 0) {
			candidates.push({
				days: 0,
				text: `${model.name} is past ${SAFE_CEILING_PCT}% of its ${formatUsd(model.monthlyLimitGo)}/mo model cap (${pctText(capRatio * 100)} used in Pi)`,
			});
		} else {
			const capDays = toCeiling / dailyModelUsd;
			candidates.push({
				days: capDays,
				text: `~${fmtShortDays(capDays)} until ${model.name} hits ${SAFE_CEILING_PCT}% of its ${formatUsd(model.monthlyLimitGo)}/mo cap at $${dailyModelUsd.toFixed(2)}/day (7d average)`,
			});
		}
	}

	candidates.sort((a, b) => a.days - b.days);
	const tightest = candidates[0] ?? null;
	const runwayDays = tightest !== null ? tightest.days : null;
	const runwayText =
		tightest !== null
			? tightest.text
			: hasRecent
				? `Resets outpace the recent burn — stays under the ${SAFE_CEILING_PCT}% planning line`
				: "No recent Pi usage to project from";

	return {
		availableText,
		recentText: goRecentText(recent),
		runwayDays,
		runwayText,
		safety: safetyScoreOf(headroom, runwayDays, hasRecent),
	};
}

/** Evaluates a Synthetic model right now: plan quota windows, Go allowance, rates and local Pi usage. */
export function syntheticRoute(synth: SyntheticInfo, model: SyntheticModelInfo, nowMs: number): ModelRouteInfo {
	const capability = capabilityFor([model.slug, model.name, model.id, model.description]);
	const windows = synth.windows.filter((w) => SYNTHETIC_MODEL_WINDOWS.has(w.id));
	const worstWindow = windows.reduce((max, w) => Math.max(max, w.limited ? 1 : clamp01(w.usedPercent / 100)), 0);
	const allowanceRatio =
		model.goTokensPerMonth !== null && model.goTokensPerMonth > 0
			? clamp01(model.piMonthTokens / model.goTokensPerMonth)
			: 0;
	const headroom = clamp01(1 - Math.max(worstWindow, allowanceRatio));
	const allowanceScore =
		model.goTokensPerMonth !== null && model.goTokensPerMonth > 0
			? clamp01((Math.log10(model.goTokensPerMonth) - 7) / 2.5)
			: 0.25;
	const subIn = model.subInputPerM ?? model.inputPerM;
	const subOut = model.subOutputPerM ?? model.outputPerM;
	const priceScore = clamp01(1 - (0.3 * subIn + 0.7 * subOut) / 1.5);
	const economy = Math.round(100 * (0.4 * allowanceScore + 0.6 * priceScore));

	const rateText =
		model.subInputPerM !== null && model.subOutputPerM !== null
			? `${rateUsd(model.subInputPerM)} / ${rateUsd(model.subOutputPerM)} per M on the plan (usage-based ${rateUsd(model.inputPerM)} / ${rateUsd(model.outputPerM)})`
			: `${rateUsd(model.inputPerM)} / ${rateUsd(model.outputPerM)} per M (usage-based)`;
	const shortRateText =
		model.subInputPerM !== null && model.subOutputPerM !== null
			? `${rateUsd(model.subInputPerM)} / ${rateUsd(model.subOutputPerM)} per M on the plan`
			: `${rateUsd(model.inputPerM)} / ${rateUsd(model.outputPerM)} per M`;

	const weekly = windows.find((w) => w.id === "planWeekly" || w.id === "weeklyToken");
	const usageParts: string[] = [];
	if (weekly !== undefined) usageParts.push(`${weekly.label} ${pctText(weekly.usedPercent)} used`);
	if (model.goTokensPerMonth !== null) {
		usageParts.push(
			`${pctText(allowanceRatio * 100)} of its ${formatTokens(model.goTokensPerMonth)}/mo Go allowance used in Pi`,
		);
	}
	const usageText = usageParts.join(" · ") || "No quota windows reported";

	const localParts: string[] = [];
	if (model.activeSessions > 0) {
		localParts.push(`${model.activeSessions} Pi session${model.activeSessions === 1 ? "" : "s"} on it`);
	}
	if (model.piMonthTokens > 0) localParts.push(`${formatTokens(model.piMonthTokens)} tokens in 30d`);
	const forecast = syntheticForecast(synth, model, weekly, headroom, allowanceRatio);

	const base: ModelRouteInfo = {
		provider: "synthetic",
		providerLabel: PROVIDER_LABEL.synthetic,
		modelId: model.id,
		pickIds: syntheticPickIds(model),
		name: model.name,
		contextWindow: model.contextWindow,
		capability,
		economy,
		headroom,
		rateText,
		shortRateText,
		usageText,
		status: "ok",
		statusLabel: "USE NOW",
		detail: "",
		peakFactor: 1,
		usableNow: true,
		waitMs: 0,
		waitUntilMs: 0,
		waitReason: "",
		localSessions: model.activeSessions,
		localText: localParts.join(" · "),
		...forecast,
	};

	if (!synth.configured) {
		return {
			...base,
			status: "unconfigured",
			statusLabel: "NOT CONFIGURED",
			usableNow: false,
			headroom: 0,
			safety: 0,
			detail: "No Synthetic API key found (models.json, auth.json or SYNTHETIC_API_KEY).",
		};
	}
	if (!synth.ok) {
		return {
			...base,
			status: "error",
			statusLabel: "ERROR",
			usableNow: false,
			headroom: 0,
			safety: 0,
			detail: synth.error !== "" ? `Synthetic request failed: ${synth.error}` : "Synthetic request failed.",
		};
	}

	const blocking = windows.filter((w) => w.limited || w.usedPercent >= 90);
	if (blocking.length > 0) {
		const worst = [...blocking].sort(
			(a, b) => Number(b.limited) - Number(a.limited) || b.usedPercent - a.usedPercent,
		)[0] as (typeof blocking)[number];
		const waitMs = msUntil(worst.resetsAt, nowMs);
		const untilMs = waitMs > 0 ? nowMs + waitMs : 0;
		const regen = worst.id === "planWeekly" || worst.id === "weeklyToken";
		return {
			...base,
			status: worst.limited || worst.usedPercent >= 100 ? "limited" : "quota",
			statusLabel: worst.limited ? `${worst.label.toUpperCase()} LIMITED` : `${worst.label.toUpperCase()} HIGH`,
			usableNow: false,
			waitMs,
			waitUntilMs: untilMs,
			waitReason: regen ? "plan regen" : `${worst.label} reset`,
			safety: 0,
			detail: `${worst.label} is ${pctText(worst.usedPercent)} used${
				untilMs > 0
					? ` — ${regen ? "next regen" : "resets"} at ${localClock(untilMs)} (in ${formatCountdown(waitMs)})`
					: ""
			}.`,
		};
	}
	if (model.goTokensPerMonth !== null && allowanceRatio >= 0.85) {
		return {
			...base,
			status: "quota",
			statusLabel: "ALLOWANCE HIGH",
			usableNow: false,
			safety: 0,
			detail: `${pctText(allowanceRatio * 100)} of its ${formatTokens(model.goTokensPerMonth)}/mo Go allowance is used in Pi (Pi-only estimate; resets with the monthly plan).`,
		};
	}
	const weeklyLeftText =
		weekly !== undefined
			? `${weekly.label} ${Math.max(0, Math.round((100 - weekly.usedPercent) * 10) / 10)}% left`
			: null;
	const allowanceLeft =
		model.goTokensPerMonth !== null ? Math.max(0, Math.round((1 - allowanceRatio) * 1000) / 10) : null;
	return {
		...base,
		detail: `Plan quota is healthy${
			weeklyLeftText !== null ? ` (${weeklyLeftText})` : ""
		} and no peak multiplier applies on Synthetic${
			allowanceLeft !== null
				? `; ${allowanceLeft}% of its ${formatTokens(model.goTokensPerMonth ?? 0)}/mo Go allowance is left in Pi`
				: ""
		}.`,
	};
}

/** Evaluates an OpenCode Go model right now: shared meters, monthly model cap, peak multiplier and local usage. */
export function goRoute(go: OpenCodeGoInfo, model: GoModelInfo, nowMs: number): ModelRouteInfo {
	const capability = capabilityFor([model.id, model.name, model.description]);
	const meters: readonly { label: string; win: GoUsageWindow }[] = [
		{ label: "5-hour", win: go.rolling },
		{ label: "weekly", win: go.weekly },
		{ label: "monthly", win: go.monthly },
	];
	const worstMeter = meters.reduce(
		(max, m) => Math.max(max, m.win.status === "rate-limited" ? 1 : clamp01(m.win.percent / 100)),
		0,
	);
	const capped = !model.unlimited && model.monthlyLimitGo !== null && model.monthlyLimitGo > 0;
	const capRatio = capped ? clamp01(model.piMonthSpendUsd / (model.monthlyLimitGo ?? 1)) : 0;
	const headroom = clamp01(1 - Math.max(worstMeter, capRatio));

	const throughputScore = clamp01((Math.log10(Math.max(model.est5hGo, 1)) - 2) / 2.6);
	const monthlyCapScore = capped ? clamp01(Math.log10(Math.max(model.monthlyLimitGo ?? 10, 1) / 10) / 1.3) : 1;
	const priceScore = clamp01(1 - (0.3 * model.inputPerM + 0.7 * model.outputPerM) / 4);
	const peakPenalty = model.peakFactor > 1 ? model.peakFactor : 1;
	const economy = Math.round(
		100 * (0.35 * (throughputScore / peakPenalty) + 0.3 * monthlyCapScore + 0.35 * (priceScore / peakPenalty)),
	);

	const peakNote =
		model.peakFactor > 1
			? ` (${model.peakFactor}× now)`
			: model.maxPeakFactor > 1
				? ` (up to ${model.maxPeakFactor}× in peak hours)`
				: "";
	const rateText = `${rateUsd(model.inputPerM)} / ${rateUsd(model.outputPerM)} per M${peakNote}`;
	const usageText = `5h ${pctText(go.rolling.percent)} · weekly ${pctText(go.weekly.percent)} · monthly ${pctText(go.monthly.percent)}${
		capped
			? ` · model cap ${formatUsd(model.piMonthSpendUsd)} of ${formatUsd(model.monthlyLimitGo ?? 0)} used (Pi)`
			: " · unlimited model cap"
	}`;
	const localText =
		model.activeSessions > 0
			? `${model.activeSessions} Pi session${model.activeSessions === 1 ? "" : "s"} on it`
			: "";
	const forecast = goForecast(go, model, headroom, capRatio, capped, nowMs);

	const base: ModelRouteInfo = {
		provider: "opencode-go",
		providerLabel: PROVIDER_LABEL["opencode-go"],
		modelId: model.id,
		pickIds: [model.id],
		name: model.name,
		contextWindow: model.contextWindow,
		capability,
		economy,
		headroom,
		rateText,
		shortRateText: rateText,
		usageText,
		status: "ok",
		statusLabel: "USE NOW",
		detail: "",
		peakFactor: model.peakFactor,
		usableNow: true,
		waitMs: 0,
		waitUntilMs: 0,
		waitReason: "",
		localSessions: model.activeSessions,
		localText,
		...forecast,
	};

	if (!go.configured) {
		return {
			...base,
			status: "unconfigured",
			statusLabel: "NOT CONFIGURED",
			usableNow: false,
			headroom: 0,
			peakFactor: 1,
			safety: 0,
			detail: "No OpenCode Go provider or OPENCODE_API_KEY found on this machine.",
		};
	}
	if (!go.ok) {
		return {
			...base,
			status: "error",
			statusLabel: "ERROR",
			usableNow: false,
			headroom: 0,
			peakFactor: 1,
			safety: 0,
			detail: go.error !== "" ? `OpenCode Go request failed: ${go.error}` : "OpenCode Go request failed.",
		};
	}

	const blocking = meters.filter((m) => m.win.status === "rate-limited" || m.win.percent >= 90);
	if (blocking.length > 0) {
		const worst = blocking[0] as (typeof blocking)[number];
		const waitMs = msUntil(worst.win.resetsAt, nowMs);
		const untilMs = waitMs > 0 ? nowMs + waitMs : 0;
		const rateLimited = worst.win.status === "rate-limited";
		return {
			...base,
			status: rateLimited ? "limited" : "quota",
			statusLabel: rateLimited ? `RATE LIMITED (${worst.label})` : `${worst.label.toUpperCase()} METER HIGH`,
			usableNow: false,
			safety: 0,
			waitMs,
			waitUntilMs: untilMs,
			waitReason: `${worst.label} meter reset`,
			detail: `${worst.label} meter is ${rateLimited ? "rate-limited" : `at ${pctText(worst.win.percent)}`}${
				untilMs > 0 ? ` — resets at ${localClock(untilMs)} (in ${formatCountdown(waitMs)})` : ""
			}.`,
		};
	}
	if (capped && capRatio >= 0.85) {
		const waitMs = msUntil(go.monthly.resetsAt, nowMs);
		const untilMs = waitMs > 0 ? nowMs + waitMs : 0;
		return {
			...base,
			status: "quota",
			statusLabel: "MODEL CAP HIGH",
			usableNow: false,
			safety: 0,
			waitMs,
			waitUntilMs: untilMs,
			waitReason: "monthly billing reset",
			detail: `${model.name} has used ~${Math.round(capRatio * 100)}% of its ${formatUsd(model.monthlyLimitGo ?? 0)}/mo model cap in Pi (usage outside Pi Roam isn't counted locally)${
				untilMs > 0 ? ` — resets at ${localClock(untilMs)} (in ${formatCountdown(waitMs)})` : ""
			}.`,
		};
	}
	if (model.peakFactor > 1) {
		const change = nextPeakChange(model.peakWindows, nowMs);
		const waitMs = change?.inPeak ? Math.max(0, change.atMs - nowMs) : 0;
		const untilMs = waitMs > 0 ? nowMs + waitMs : 0;
		return {
			...base,
			status: "peak",
			statusLabel: `PEAK ${model.peakFactor}×`,
			usableNow: true,
			waitMs,
			waitUntilMs: untilMs,
			waitReason: "peak pricing ends",
			detail: `${model.peakFactor}× pricing is active${
				untilMs > 0 ? ` until ${localClock(untilMs)} (in ${formatCountdown(waitMs)})` : ""
			} — requests burn the shared meters ${model.peakFactor}× faster.`,
		};
	}
	const capLeftText = capped
		? ` and ${Math.max(0, Math.round((1 - capRatio) * 100))}% of its ${formatUsd(model.monthlyLimitGo ?? 0)}/mo model cap is left`
		: " and its model cap is unlimited";
	return {
		...base,
		detail: `All shared meters are healthy (5h ${pctText(go.rolling.percent)} · weekly ${pctText(go.weekly.percent)} · monthly ${pctText(go.monthly.percent)})${capLeftText}.`,
	};
}

// ---------------------------------------------------------------------------------------------------------------
// Fallback picks: the best next choice for coding work per language profile
// ---------------------------------------------------------------------------------------------------------------

export const LANGUAGE_PROFILES = ["general", "python", "typescript", "javascript", "rust", "go", "blood"] as const;
export type LanguageProfile = (typeof LANGUAGE_PROFILES)[number];
/** The languages the owner writes code in, in display order. */
export const WORK_LANGUAGES: readonly LanguageProfile[] = ["python", "typescript", "javascript", "rust", "go", "blood"];

export const PROFILE_LABELS: Record<LanguageProfile, string> = {
	general: "All-round",
	python: "Python",
	typescript: "TypeScript",
	javascript: "JavaScript",
	rust: "Rust",
	go: "Go",
	blood: "Blood",
};

type ProfileSpec = { capabilityWeight: number; webBlend: number; why: string };

/**
 * How much each language profile weighs raw model strength against quota economy (and, for TS/JS, the web /
 * full-stack arena signal). Mainstream compiled or interpreted languages all benefit from strong coding models;
 * Rust and Go lean on correctness (strongest model wins), while TypeScript/JavaScript iterate quickly and also
 * reward cheap, high-throughput models that score well on web arenas.
 */
const PROFILE_SPECS: Record<LanguageProfile, ProfileSpec> = {
	general: {
		capabilityWeight: 0.62,
		webBlend: 0,
		why: "Balanced: coding strength plus how cheaply a model burns your quota.",
	},
	python: {
		capabilityWeight: 0.6,
		webBlend: 0.1,
		why: "Leans on reasoning strength and long context (scripts, data work, services) with a cost check.",
	},
	typescript: {
		capabilityWeight: 0.52,
		webBlend: 0.4,
		why: "Weighs web/full-stack arena strength and cheap throughput for fast UI/Node iteration.",
	},
	javascript: {
		capabilityWeight: 0.52,
		webBlend: 0.4,
		why: "Weighs web/full-stack arena strength and cheap throughput for fast UI/Node iteration.",
	},
	rust: {
		capabilityWeight: 0.75,
		webBlend: 0,
		why: "Compile-time checks punish sloppy edits, so it weights the strongest coding model highest.",
	},
	go: {
		capabilityWeight: 0.68,
		webBlend: 0.05,
		why: "Values reliable code generation at high throughput for many packages and services.",
	},
	blood: {
		capabilityWeight: 0.72,
		webBlend: 0,
		why: "A compile-time checked systems language (pre-alpha): weights the strongest coding models for precise edits and long context.",
	},
};

export const PROFILE_WHY: Record<LanguageProfile, string> = {
	general: PROFILE_SPECS.general.why,
	python: PROFILE_SPECS.python.why,
	typescript: PROFILE_SPECS.typescript.why,
	javascript: PROFILE_SPECS.javascript.why,
	rust: PROFILE_SPECS.rust.why,
	go: PROFILE_SPECS.go.why,
	blood: PROFILE_SPECS.blood.why,
};

// ---------------------------------------------------------------------------------------------------------------
// What are you going to be doing? Work categories (select any number)
// ---------------------------------------------------------------------------------------------------------------

export const WORK_CATEGORIES = ["agent", "research", "graphics", "music"] as const;
export type WorkCategory = (typeof WORK_CATEGORIES)[number];

export const WORK_LABELS: Record<WorkCategory, string> = {
	agent: "Agent Programming Work",
	research: "General Research",
	graphics: "Building Video or Graphics",
	music: "Music",
};

export const WORK_SHORT: Record<WorkCategory, string> = {
	agent: "Agent Programming",
	research: "General Research",
	graphics: "Video & Graphics",
	music: "Music",
};

export const WORK_WHY: Record<WorkCategory, string> = {
	agent: "Weighs coding-agent / tool-use strength, engineering and strong code generation for autonomous multi-step work.",
	research: "Weighs reasoning strength and long context for reading, synthesis and analysis.",
	graphics: "Weighs reasoning plus vision / image / video / multimodal and design signals for visual work.",
	music: "Weighs reasoning and creative / multimodal signals; neither provider lists a dedicated music model, so the strongest creative generalists win.",
};

/** 0–100 fit of one route for a work category, from the research snapshot's indices and context window. */
export function workScore(route: ModelRouteInfo, category: WorkCategory): number {
	const c = route.capability;
	if (category === "agent") {
		return clamp100(Math.round(0.45 * c.agent + 0.3 * c.engineering + 0.25 * c.score));
	}
	if (category === "research") {
		const ctx = Math.min(100, (Math.log10(Math.max(route.contextWindow, 1000)) / Math.log10(1_000_000)) * 100);
		return clamp100(Math.round(0.52 * c.reasoning + 0.28 * ctx + 0.2 * c.score));
	}
	if (category === "graphics") {
		const signal = /vision|image|video|multimodal|design|graphic|3d/i.test(`${c.note} ${route.name}`) ? 8 : 0;
		return clamp100(Math.round(0.4 * c.reasoning + 0.35 * c.creative + 0.25 * (c.webScore ?? c.score) + signal));
	}
	const signal = /audio|music|creative|multimodal/i.test(`${c.note} ${route.name}`) ? 8 : 0;
	return clamp100(Math.round(0.5 * c.reasoning + 0.5 * c.creative + signal));
}

function workWhyFor(categories: readonly WorkCategory[]): string {
	return categories.map((c) => WORK_WHY[c]).join(" ");
}

function workLabelsText(categories: readonly WorkCategory[]): string {
	return categories.map((c) => WORK_SHORT[c]).join(" + ");
}

export type RecommendPick = {
	provider: ProviderId;
	providerLabel: string;
	modelId: string;
	pickId: string;
	name: string;
	score: number;
	capability: number;
	economy: number;
	headroom: number;
	headline: string;
	basis: string;
	note: string;
	rateText: string;
	shortRateText: string;
	usageText: string;
	contextText: string;
	localText: string;
	pickHint: string;
	/** 0–100 fit for the selected work categories, or 0 when none selected. */
	workScore: number;
	/** Short workload-fit line when work categories are selected. */
	workText: string;
};

function pickHintFor(provider: ProviderId, pickIds: readonly string[], modelId: string): string {
	const id = pickIds[0] ?? modelId;
	if (id === "") return "";
	const label = provider === "synthetic" ? "Synthetic" : "OpenCode Go";
	const alt = provider === "synthetic" && pickIds.length > 1 ? ` (or ${pickIds[1]})` : "";
	return `In Pi pick ${label} → ${id}${alt}`;
}

function capWord(score: number): string {
	if (score >= 85) return "Top-tier coding";
	if (score >= 75) return "Very strong coding";
	if (score >= 65) return "Strong coding";
	if (score >= 50) return "Solid coding";
	return "Lightweight coding";
}

function econWord(route: ModelRouteInfo): string {
	if (route.headroom < 0.3) return "quota tight";
	if (route.economy >= 70) return "cheap on quota";
	if (route.economy >= 50) return "good quota value";
	return "burns quota faster";
}

function scoreRoute(route: ModelRouteInfo, spec: ProfileSpec, categories: readonly WorkCategory[] = []): RecommendPick {
	const blend = route.capability.webScore !== null ? spec.webBlend : 0;
	const cap = route.capability.score;
	let effectiveCapability =
		blend > 0 && route.capability.webScore !== null ? (1 - blend) * cap + blend * route.capability.webScore : cap;
	let capabilityWeight = spec.capabilityWeight;
	let work = 0;
	if (categories.length > 0) {
		work = categories.reduce((sum, c) => sum + workScore(route, c), 0) / categories.length;
		effectiveCapability = 0.25 * effectiveCapability + 0.75 * work;
		capabilityWeight = Math.max(capabilityWeight, 0.85);
	}
	const safetyFactor = 0.7 + 0.3 * (route.safety / 100);
	const score = (effectiveCapability * capabilityWeight + route.economy * (1 - capabilityWeight)) * safetyFactor;
	return {
		provider: route.provider,
		providerLabel: route.providerLabel,
		modelId: route.modelId,
		pickId: route.pickIds[0] ?? route.modelId,
		name: route.name,
		score: Math.round(score * 10) / 10,
		capability: cap,
		economy: route.economy,
		headroom: route.headroom,
		headline: `${capWord(cap)} · ${econWord(route)}`,
		basis: route.capability.basis,
		note: route.capability.note,
		rateText: route.rateText,
		shortRateText: route.shortRateText,
		usageText: route.usageText,
		contextText: contextText(route.contextWindow),
		localText: route.localText,
		pickHint: pickHintFor(route.provider, route.pickIds, route.modelId),
		workScore: Math.round(work * 10) / 10,
		workText:
			categories.length > 0
				? `Fit for ${workLabelsText(categories)}: ${Math.round(work)}/100 (headroom ${Math.round(route.headroom * 100)}%, safety ${route.safety}/100)`
				: "",
	};
}

function isPreferredModelRoute(route: ModelRouteInfo): boolean {
	if (route.provider === "synthetic") {
		return (
			modelKey(route.modelId) === modelKey(PREFERRED_MODEL.syntheticSlug) ||
			modelKey(route.name) === modelKey(PREFERRED_MODEL.name)
		);
	}
	return (PREFERRED_MODEL.goIds as readonly string[]).includes(route.modelId);
}

function findSyntheticPreferred(models: readonly SyntheticModelInfo[]): SyntheticModelInfo | null {
	const key = modelKey(PREFERRED_MODEL.syntheticSlug);
	return models.find((m) => modelKey(m.slug) === key || modelKey(m.id) === key || modelKey(m.name) === key) ?? null;
}

function findGoPreferred(models: readonly GoModelInfo[]): GoModelInfo | null {
	for (const id of PREFERRED_MODEL.goIds) {
		const hit = models.find((m) => m.id === id);
		if (hit !== undefined) return hit;
	}
	return models.find((m) => modelKey(m.name) === modelKey(PREFERRED_MODEL.name)) ?? null;
}

/** The preferred model's route on each provider (always both rows, so the table is complete). */
function preferredRoutes(go: OpenCodeGoInfo, synth: SyntheticInfo, nowMs: number): ModelRouteInfo[] {
	const routes: ModelRouteInfo[] = [];
	const synthModel = findSyntheticPreferred(synth.models);
	if (synthModel !== null) routes.push({ ...syntheticRoute(synth, synthModel, nowMs), name: PREFERRED_MODEL.name });
	else {
		routes.push(
			synth.configured && synth.ok
				? placeholderRoute(
						"synthetic",
						"missing",
						"NOT OFFERED",
						`The current Synthetic catalog doesn't list ${PREFERRED_MODEL.name}.`,
					)
				: placeholderRoute(
						"synthetic",
						synth.configured ? "error" : "unconfigured",
						synth.configured ? "ERROR" : "NOT CONFIGURED",
						synth.configured
							? synth.error !== ""
								? `Synthetic request failed: ${synth.error}`
								: "Synthetic request failed."
							: "No Synthetic API key found (models.json, auth.json or SYNTHETIC_API_KEY).",
					),
		);
	}
	const goModel = findGoPreferred(go.models);
	if (goModel !== null) routes.push({ ...goRoute(go, goModel, nowMs), name: PREFERRED_MODEL.name });
	else {
		routes.push(
			go.configured && go.ok
				? placeholderRoute(
						"opencode-go",
						"missing",
						"NOT OFFERED",
						`The current OpenCode Go catalog doesn't list ${PREFERRED_MODEL.name}.`,
					)
				: placeholderRoute(
						"opencode-go",
						go.configured ? "error" : "unconfigured",
						go.configured ? "ERROR" : "NOT CONFIGURED",
						go.configured
							? go.error !== ""
								? `OpenCode Go request failed: ${go.error}`
								: "OpenCode Go request failed."
							: "No OpenCode Go provider or OPENCODE_API_KEY found on this machine.",
					),
		);
	}
	return routes;
}

/** Every model the owner can reach right now, except training-data (Contributor) models and the preferred model. */
function candidateRoutes(go: OpenCodeGoInfo, synth: SyntheticInfo, nowMs: number): ModelRouteInfo[] {
	const out: ModelRouteInfo[] = [];
	if (synth.configured) {
		for (const m of synth.models) out.push(syntheticRoute(synth, m, nowMs));
	}
	if (go.configured) {
		for (const m of go.models) {
			if (m.training) continue;
			out.push(goRoute(go, m, nowMs));
		}
	}
	return out.filter((r) => r.usableNow && !isPreferredModelRoute(r));
}

/** Model-family key for de-duplicating picks (version numbers and a "Fast" suffix ignored). */
function familyKey(name: string): string {
	return name
		.toLowerCase()
		.replace(/\bfast\b/g, " ")
		.replace(/\d+(?:\.\d+)*/g, " ")
		.replace(/[^a-z]+/g, " ")
		.trim();
}

function rankPicks(
	candidates: readonly ModelRouteInfo[],
	profile: LanguageProfile,
	categories: readonly WorkCategory[] = [],
): RecommendPick[] {
	const spec = PROFILE_SPECS[profile];
	const ranked = candidates
		.map((r) => scoreRoute(r, spec, categories))
		.sort(
			(a, b) =>
				b.score - a.score || b.capability - a.capability || b.economy - a.economy || a.name.localeCompare(b.name),
		);
	const seen = new Set<string>();
	const out: RecommendPick[] = [];
	for (const pick of ranked) {
		const family = familyKey(pick.name) || pick.modelId;
		if (seen.has(family)) continue;
		seen.add(family);
		out.push(pick);
	}
	return out;
}

// ---------------------------------------------------------------------------------------------------------------
// At a glance: what is in use now, the top pick now, and the best alternative to save
// ---------------------------------------------------------------------------------------------------------------

/** One model that Pi's non-archived sessions are set to (grouped by provider + model). */
export type InUseModel = {
	provider: ProviderId | "other";
	providerLabel: string;
	modelId: string;
	/** Id to pick in Pi for this model. */
	pickId: string;
	name: string;
	/** Non-archived sessions set to this model. */
	sessions: number;
	busy: number;
	idle: number;
	offline: number;
	isPreferred: boolean;
	/** Route status on that provider right now, or null when the model isn't in the provider's catalog. */
	status: RouteStatus | null;
	statusLabel: string;
	rateText: string;
	lastActivityMs: number;
};

/** The model to use right now: the preferred model when usable, else the best fallback pick. */
export type TopPickSummary = {
	kind: "preferred" | "fallback" | "workload" | "none";
	provider: ProviderId | null;
	providerLabel: string;
	modelId: string;
	pickId: string;
	name: string;
	badge: string;
	why: string;
	rateText: string;
	pickHint: string;
	status: RouteStatus | "none";
	statusLabel: string;
	/** True when this model is among the models in use now. */
	inUse: boolean;
	availableText: string;
	recentText: string;
	runwayText: string;
	safety: number;
};

export type WorkBest = { category: WorkCategory; label: string; pick: RecommendPick | null };

function matchSyntheticModel(models: readonly SyntheticModelInfo[], identifier: string): SyntheticModelInfo | null {
	const key = modelKey(identifier);
	if (key === "") return null;
	return (
		models.find(
			(m) =>
				modelKey(m.id) === key ||
				modelKey(m.slug) === key ||
				modelKey(m.name) === key ||
				m.aliases.some((alias) => modelKey(alias) === key),
		) ?? null
	);
}

function matchGoModel(models: readonly GoModelInfo[], identifier: string): GoModelInfo | null {
	const key = modelKey(identifier);
	if (key === "") return null;
	return models.find((m) => modelKey(m.id) === key || modelKey(m.name) === key) ?? null;
}

function agentProvider(agent: HostAgent, synth: SyntheticInfo, go: OpenCodeGoInfo): ProviderId | "other" {
	const p = agent.provider.trim().toLowerCase();
	if (p.includes("synthetic")) return "synthetic";
	if (p.includes("opencode")) return "opencode-go";
	if (go.models.some((m) => modelKey(m.id) === modelKey(agent.model))) return "opencode-go";
	if (matchSyntheticModel(synth.models, agent.model) !== null) return "synthetic";
	return "other";
}

/**
 * Groups the models Pi's non-archived sessions are set to, from the live host agents (status busy/idle/offline) or,
 * when no agents are given, from each model's active-session count. Busy models come first.
 */
export function collectInUseModels(
	go: OpenCodeGoInfo,
	synth: SyntheticInfo,
	nowMs: number,
	agents: readonly HostAgent[] = [],
): InUseModel[] {
	type Group = {
		provider: ProviderId | "other";
		providerName: string;
		modelId: string;
		sessions: number;
		busy: number;
		idle: number;
		offline: number;
		lastActivityMs: number;
	};
	const groups = new Map<string, Group>();
	const providerLabelOf = (provider: ProviderId | "other", raw: string): string => {
		if (provider === "synthetic") return PROVIDER_LABEL.synthetic;
		if (provider === "opencode-go") return PROVIDER_LABEL["opencode-go"];
		return raw !== "" ? raw : "Other";
	};
	if (agents.length > 0) {
		for (const agent of agents) {
			const provider = agentProvider(agent, synth, go);
			// Resolve aliases to the provider's canonical model id so e.g. "syn:large:text" and
			// "hf:deepseek-ai/DeepSeek-V4.1-Flash-1214" are one row.
			let canonicalId = agent.model;
			if (provider === "synthetic") {
				const model = matchSyntheticModel(synth.models, agent.model);
				if (model !== null) canonicalId = model.id;
			} else if (provider === "opencode-go") {
				const model = matchGoModel(go.models, agent.model);
				if (model !== null) canonicalId = model.id;
			}
			const key = `${provider}:${modelKey(canonicalId)}`;
			let g = groups.get(key);
			if (g === undefined) {
				g = {
					provider,
					providerName: providerLabelOf(provider, agent.provider),
					modelId: canonicalId,
					sessions: 0,
					busy: 0,
					idle: 0,
					offline: 0,
					lastActivityMs: 0,
				};
				groups.set(key, g);
			}
			g.sessions += 1;
			if (agent.status === "busy") g.busy += 1;
			else if (agent.status === "idle") g.idle += 1;
			else g.offline += 1;
			if (agent.lastActivityMs > g.lastActivityMs) g.lastActivityMs = agent.lastActivityMs;
		}
	} else {
		for (const m of synth.models) {
			if (m.activeSessions <= 0) continue;
			groups.set(`synthetic:${modelKey(m.id)}`, {
				provider: "synthetic",
				providerName: PROVIDER_LABEL.synthetic,
				modelId: m.id,
				sessions: m.activeSessions,
				busy: 0,
				idle: 0,
				offline: 0,
				lastActivityMs: m.lastActivityMs,
			});
		}
		for (const m of go.models) {
			if (m.activeSessions <= 0) continue;
			groups.set(`opencode-go:${modelKey(m.id)}`, {
				provider: "opencode-go",
				providerName: PROVIDER_LABEL["opencode-go"],
				modelId: m.id,
				sessions: m.activeSessions,
				busy: 0,
				idle: 0,
				offline: 0,
				lastActivityMs: m.lastActivityMs,
			});
		}
	}
	const out: InUseModel[] = [];
	for (const g of groups.values()) {
		let providerLabel = g.providerName;
		let modelId = g.modelId;
		let name = g.modelId !== "" ? g.modelId : "Unknown model";
		let route: ModelRouteInfo | null = null;
		if (g.provider === "synthetic") {
			const model = matchSyntheticModel(synth.models, g.modelId);
			if (model !== null) {
				modelId = model.id;
				name = model.name;
				route = syntheticRoute(synth, model, nowMs);
				providerLabel = PROVIDER_LABEL.synthetic;
			}
		} else if (g.provider === "opencode-go") {
			const model = matchGoModel(go.models, g.modelId);
			if (model !== null) {
				modelId = model.id;
				name = model.name;
				route = goRoute(go, model, nowMs);
				providerLabel = PROVIDER_LABEL["opencode-go"];
			}
		}
		out.push({
			provider: g.provider,
			providerLabel,
			modelId,
			pickId: route?.pickIds[0] ?? modelId,
			name,
			sessions: g.sessions,
			busy: g.busy,
			idle: g.idle,
			offline: g.offline,
			isPreferred: route !== null && isPreferredModelRoute(route),
			status: route?.status ?? null,
			statusLabel: route?.statusLabel ?? "",
			rateText: route?.shortRateText ?? "",
			lastActivityMs: g.lastActivityMs,
		});
	}
	out.sort(
		(a, b) =>
			b.busy - a.busy ||
			b.idle - a.idle ||
			b.sessions - a.sessions ||
			b.lastActivityMs - a.lastActivityMs ||
			a.name.localeCompare(b.name),
	);
	return out;
}

/** The best usable alternative for saving quota: strong enough for coding (capability ≥ 70), then cheapest on quota. */
function bestSaveRoute(
	routes: readonly ModelRouteInfo[],
	exclude: { provider: ProviderId; modelId: string } | null,
): ModelRouteInfo | null {
	const remaining = routes.filter(
		(r) => exclude === null || r.provider !== exclude.provider || r.modelId !== exclude.modelId,
	);
	const strong = remaining.filter((r) => r.capability.score >= 70);
	const pool = strong.length > 0 ? strong : remaining;
	return (
		[...pool].sort(
			(a, b) => b.economy - a.economy || b.capability.score - a.capability.score || a.name.localeCompare(b.name),
		)[0] ?? null
	);
}

// ---------------------------------------------------------------------------------------------------------------
// The merged recommendation
// ---------------------------------------------------------------------------------------------------------------

export type RecommendVerdict = "use" | "use-peak" | "wait" | "unavailable";

export type LanguageBest = { profile: LanguageProfile; label: string; pick: RecommendPick | null };

export type RecommendResult = {
	verdict: RecommendVerdict;
	level: "ok" | "tip" | "warn" | "urgent";
	/** Short badge: "USE DEEPSEEK NOW", "PEAK 2× FOR 1h 02m", "WAIT 1h 02m", "DEEPSEEK NOT AVAILABLE". */
	badge: string;
	headline: string;
	detail: string;
	/** "In Pi pick Synthetic → syn:large:text (or hf:…)" for the route to use now, else "". */
	pickHint: string;
	preferredName: string;
	/** The route to use for the preferred model now (ok or peak), or null. */
	bestRoute: ModelRouteInfo | null;
	/** The preferred model on each provider (Synthetic first, then OpenCode Go). */
	routes: ModelRouteInfo[];
	/** ms to wait until the preferred model is flat-rate/healthy again; 0 when it's usable now or unknown. */
	waitMs: number;
	waitUntilMs: number;
	waitUntilText: string;
	/** Language profile the picks are ranked for. */
	profile: LanguageProfile;
	profileLabel: string;
	profileWhy: string;
	/** Best fallback picks for `profile`, highest score first (top 4). */
	picks: RecommendPick[];
	/** Best fallback pick for each of the owner's languages. */
	languageBest: LanguageBest[];
	/** Work categories selected (any number); empty means no workload weighting. */
	workCategories: WorkCategory[];
	workWhy: string;
	/** Best usable model for each work category (with the chosen language profile). */
	workBest: WorkBest[];
	/** Best usable model for the selected category mix, or null when none are selected. */
	workBestPick: RecommendPick | null;
	/** Models currently set in Pi's non-archived sessions (busy first). */
	inUse: InUseModel[];
	/** What to use right now: the preferred model when usable (and the best fit for the selected work), else the best fit/fallback. */
	topPick: TopPickSummary;
	/** Best usable alternative for saving quota (capability ≥ 70, then cheapest on quota), or null. */
	savePick: RecommendPick | null;
	scoringNote: string;
};

const SCORING_NOTE =
	"Coding strength: research snapshot of provider model descriptions, Artificial Analysis indices (intelligence, coding-agent, engineering) and Design Arena arena scores (code, full-stack, website), Dec 2026. Quota value: live token rates, 5-hour throughput, monthly caps or Go allowances, peak multipliers and your current usage. Training-data (Contributor) models are never recommended.";

/** Ranked fallback picks for one language profile (exported for tests and the language summary). */
export function pickFallbacks(
	go: OpenCodeGoInfo,
	synth: SyntheticInfo,
	nowMs: number,
	profile: LanguageProfile,
	limit = 4,
	categories: readonly WorkCategory[] = [],
): RecommendPick[] {
	return rankPicks(candidateRoutes(go, synth, nowMs), profile, categories).slice(0, limit);
}

/**
 * The whole "Recommended Provider / Model Now" decision: whether the preferred model (DeepSeek V4.1 Flash 1214)
 * is best used now (and on which provider), or how long to wait, plus the best next-choice models for coding work.
 */
export function computeRecommendation(
	go: OpenCodeGoInfo,
	synth: SyntheticInfo,
	nowMs: number,
	profile: LanguageProfile = "general",
	agents: readonly HostAgent[] = [],
	categories: readonly WorkCategory[] = [],
): RecommendResult {
	const routes = preferredRoutes(go, synth, nowMs);
	const candidates = candidateRoutes(go, synth, nowMs);
	const usablePreferred = routes.filter((r) => r.usableNow);
	const allUsable = [...candidates, ...usablePreferred];
	const picks = rankPicks(candidates, profile, categories).slice(0, 4);
	const languageBest: LanguageBest[] = WORK_LANGUAGES.map((each) => ({
		profile: each,
		label: PROFILE_LABELS[each],
		pick: rankPicks(candidates, each, categories)[0] ?? null,
	}));
	const workBest: WorkBest[] = WORK_CATEGORIES.map((each) => ({
		category: each,
		label: WORK_SHORT[each],
		pick: rankPicks(allUsable, profile, [each])[0] ?? null,
	}));
	const workBestPick = categories.length > 0 ? (rankPicks(allUsable, profile, categories)[0] ?? null) : null;
	const fallback = picks[0] ?? null;
	const fallbackText = fallback !== null ? `${fallback.name} on ${fallback.providerLabel}` : "";
	const routeSummary = (skip: ModelRouteInfo | null): string =>
		routes
			.filter((r) => r !== skip && r.status !== "unconfigured" && r.status !== "missing")
			.map((r) => `${r.providerLabel}: ${r.detail}`)
			.join(" ");
	const pickBySafety = (list: readonly ModelRouteInfo[]): ModelRouteInfo | null =>
		[...list].sort(
			(a, b) =>
				b.safety - a.safety ||
				b.headroom - a.headroom ||
				(a.provider === "synthetic" ? -1 : 1) ||
				a.name.localeCompare(b.name),
		)[0] ?? null;
	const pickIsPreferred = (pick: RecommendPick): boolean =>
		pick.provider === "synthetic"
			? modelKey(pick.modelId) === modelKey(PREFERRED_MODEL.syntheticSlug)
			: (PREFERRED_MODEL.goIds as readonly string[]).includes(pick.modelId);

	const inUse = collectInUseModels(go, synth, nowMs, agents);
	const spec = PROFILE_SPECS[profile];
	const inUseMatch = (provider: ProviderId, modelId: string, name: string): boolean =>
		inUse.some(
			(u) =>
				u.provider === provider &&
				(modelKey(u.modelId) === modelKey(modelId) || modelKey(u.name) === modelKey(name)),
		);
	const findUsableRoute = (provider: ProviderId, modelId: string): ModelRouteInfo | null =>
		allUsable.find((r) => r.provider === provider && modelKey(r.modelId) === modelKey(modelId)) ?? null;
	const finish = (part: Omit<RecommendResult, "inUse" | "topPick" | "savePick">): RecommendResult => {
		let topPick: TopPickSummary;
		const deepseekPick = part.bestRoute !== null ? scoreRoute(part.bestRoute, spec, categories) : null;
		const workWins =
			categories.length > 0 &&
			workBestPick !== null &&
			!pickIsPreferred(workBestPick) &&
			(deepseekPick === null || workBestPick.score >= deepseekPick.score + 1);
		if (workWins && workBestPick !== null) {
			const route = findUsableRoute(workBestPick.provider, workBestPick.modelId);
			topPick = {
				kind: "workload",
				provider: workBestPick.provider,
				providerLabel: workBestPick.providerLabel,
				modelId: workBestPick.modelId,
				pickId: workBestPick.pickId,
				name: workBestPick.name,
				badge: `BEST FOR ${workLabelsText(categories).toUpperCase()}`,
				why: `${workBestPick.headline}${workBestPick.workText !== "" ? ` · ${workBestPick.workText}` : ""}`,
				rateText: workBestPick.shortRateText,
				pickHint: workBestPick.pickHint,
				status: route?.status ?? "ok",
				statusLabel: route?.statusLabel ?? "USE NOW",
				inUse: inUseMatch(workBestPick.provider, workBestPick.modelId, workBestPick.name),
				availableText: route?.availableText ?? "",
				recentText: route?.recentText ?? "",
				runwayText: route?.runwayText ?? "",
				safety: route?.safety ?? 0,
			};
		} else if (part.bestRoute !== null) {
			const best = part.bestRoute;
			topPick = {
				kind: "preferred",
				provider: best.provider,
				providerLabel: best.providerLabel,
				modelId: best.modelId,
				pickId: best.pickIds[0] ?? best.modelId,
				name: PREFERRED_MODEL.name,
				badge: part.badge,
				why: best.detail,
				rateText: best.shortRateText,
				pickHint: pickHintFor(best.provider, best.pickIds, best.modelId),
				status: best.status,
				statusLabel: best.statusLabel,
				inUse: inUseMatch(best.provider, best.modelId, PREFERRED_MODEL.name),
				availableText: best.availableText,
				recentText: best.recentText,
				runwayText: best.runwayText,
				safety: best.safety,
			};
		} else if (fallback !== null) {
			const route =
				candidates.find((c) => c.provider === fallback.provider && c.modelId === fallback.modelId) ?? null;
			topPick = {
				kind: "fallback",
				provider: fallback.provider,
				providerLabel: fallback.providerLabel,
				modelId: fallback.modelId,
				pickId: fallback.pickId,
				name: fallback.name,
				badge: part.verdict === "unavailable" ? "USE THIS INSTEAD" : "BEST FALLBACK NOW",
				why: part.headline,
				rateText: fallback.shortRateText,
				pickHint: fallback.pickHint,
				status: route?.status ?? "ok",
				statusLabel: route?.statusLabel ?? "USE NOW",
				inUse: inUseMatch(fallback.provider, fallback.modelId, fallback.name),
				availableText: route?.availableText ?? "",
				recentText: route?.recentText ?? "",
				runwayText: route?.runwayText ?? "",
				safety: route?.safety ?? 0,
			};
		} else {
			topPick = {
				kind: "none",
				provider: null,
				providerLabel: "",
				modelId: "",
				pickId: "",
				name: "No model is usable right now",
				badge: part.badge,
				why: "Configure Synthetic or OpenCode Go, then press Refresh.",
				rateText: "",
				pickHint: "",
				status: "none",
				statusLabel: "",
				inUse: false,
				availableText: "",
				recentText: "",
				runwayText: "",
				safety: 0,
			};
		}
		const saveRoute = bestSaveRoute(
			candidates,
			topPick.kind === "fallback" || topPick.kind === "workload"
				? { provider: topPick.provider as ProviderId, modelId: topPick.modelId }
				: null,
		);
		const workNote =
			topPick.kind === "workload"
				? ` For ${workLabelsText(categories)} the best fit right now is ${topPick.name} on ${topPick.providerLabel}${workBestPick?.workText !== undefined && workBestPick.workText !== "" ? ` (${workBestPick.workText})` : ""}.`
				: "";
		return {
			...part,
			detail: `${part.detail}${workNote}`,
			inUse,
			topPick,
			savePick: saveRoute !== null ? scoreRoute(saveRoute, spec) : null,
		};
	};

	const okRoutes = routes.filter((r) => r.status === "ok");
	const peakRoutes = routes.filter((r) => r.status === "peak");
	const base = {
		preferredName: PREFERRED_MODEL.name,
		routes,
		profile,
		profileLabel: PROFILE_LABELS[profile],
		profileWhy: PROFILE_WHY[profile],
		picks,
		languageBest,
		workCategories: [...categories],
		workWhy: categories.length > 0 ? workWhyFor(categories) : "",
		workBest,
		workBestPick,
		scoringNote: SCORING_NOTE,
	};

	if (okRoutes.length > 0) {
		const best = pickBySafety(okRoutes) as ModelRouteInfo;
		const others = routeSummary(best);
		const compared = okRoutes
			.filter((r) => r !== best)
			.map((r) => `${r.providerLabel} safety ${r.safety}/100 (${r.runwayText})`)
			.join("; ");
		return finish({
			...base,
			verdict: "use",
			level: "ok",
			badge: "USE DEEPSEEK NOW",
			headline: `Use ${PREFERRED_MODEL.name} now — on ${best.providerLabel}`,
			detail: `${best.detail}${others !== "" ? ` ${others}` : ""}${
				compared !== "" ? ` Picked ${best.providerLabel} by safety ${best.safety}/100 over ${compared}.` : ""
			}`,
			pickHint: pickHintFor(best.provider, best.pickIds, best.modelId),
			bestRoute: best,
			waitMs: 0,
			waitUntilMs: 0,
			waitUntilText: "",
		});
	}

	if (peakRoutes.length > 0) {
		const best = pickBySafety(peakRoutes) as ModelRouteInfo;
		const countdown = formatCountdown(best.waitMs);
		const others = routeSummary(best);
		return finish({
			...base,
			verdict: "use-peak",
			level: "tip",
			badge: `PEAK ${best.peakFactor}× FOR ${countdown}`,
			headline: `${PREFERRED_MODEL.name} is available on ${best.providerLabel}, but at ${best.peakFactor}× pricing for ${countdown}`,
			detail: `${best.detail}${
				best.waitUntilMs > 0 ? ` Flat rate returns at ${localClock(best.waitUntilMs)}.` : ""
			} Use it now if the task is worth the multiplier${fallbackText !== "" ? `, or use ${fallbackText} below until then` : ""}.${others !== "" ? ` ${others}` : ""}`,
			pickHint: pickHintFor(best.provider, best.pickIds, best.modelId),
			bestRoute: best,
			waitMs: best.waitMs,
			waitUntilMs: best.waitUntilMs,
			waitUntilText: localClock(best.waitUntilMs),
		});
	}

	const waitables = routes.filter((r) => r.waitMs > 0).sort((a, b) => a.waitMs - b.waitMs);
	const summary = routeSummary(null);
	if (waitables.length > 0) {
		const soonest = waitables[0] as ModelRouteInfo;
		const countdown = formatCountdown(soonest.waitMs);
		return finish({
			...base,
			verdict: "wait",
			level: "warn",
			badge: `WAIT ${countdown}`,
			headline: `Wait ${countdown} for ${PREFERRED_MODEL.name} — ${soonest.waitReason} at ${localClock(soonest.waitUntilMs)}`,
			detail: `${summary}${fallbackText !== "" ? ` In the meantime, the best next choice is ${fallbackText} below.` : ""}`,
			pickHint: "",
			bestRoute: null,
			waitMs: soonest.waitMs,
			waitUntilMs: soonest.waitUntilMs,
			waitUntilText: localClock(soonest.waitUntilMs),
		});
	}

	return finish({
		...base,
		verdict: "unavailable",
		level: "urgent",
		badge: "DEEPSEEK NOT AVAILABLE",
		headline: `${PREFERRED_MODEL.name} isn't available on your providers right now`,
		detail: `${summary !== "" ? `${summary} ` : ""}${
			fallbackText !== ""
				? `Use ${fallbackText} instead — see the best next choices below.`
				: "Configure Synthetic or OpenCode Go, then press Refresh."
		}`,
		pickHint: "",
		bestRoute: null,
		waitMs: 0,
		waitUntilMs: 0,
		waitUntilText: "",
	});
}
