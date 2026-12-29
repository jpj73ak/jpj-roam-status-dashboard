// OpenCode Go per-model limits, rates and switch advice. Pure data/logic (no Node I/O) so the page facet,
// server collector and tests all share the exact same parsing and recommendation rules.

import type { GoModelInfo, GoPeakWindow, OpenCodeGoInfo } from "./contract.ts";

/** OpenCode's weekday peak multiplier rule (Mon–Fri 01:00–04:00 and 06:00–10:00 UTC, 2× price). */
const DEEPSEEK_PEAK_RULE = {
	when: {
		utc_days: { in: ["mon", "tue", "wed", "thu", "fri"] },
		any: [
			{ all: [{ utc_hours: { gte: "01:00" } }, { utc_hours: { lt: "04:00" } }] },
			{ all: [{ utc_hours: { gte: "06:00" } }, { utc_hours: { lt: "10:00" } }] },
		],
	},
	factor: 2,
};

type ReferenceRow = {
	id: string;
	name: string;
	family: string;
	description: string;
	monthlyLimitGo: number | null;
	monthlyLimitGoPlus: number | null;
	est5hGo: number;
	est5hGoPlus: number;
	inputPerM: number;
	outputPerM: number;
	cacheReadPerM: number | null;
	cacheWritePerM: number | null;
	contextWindow: number;
	training: boolean;
	zdr: boolean;
	featured: boolean;
	multipliers: unknown[] | null;
};

/**
 * Reference catalog transcribed from OpenCode Go's Limits table (screenshots supplied by the owner) plus base
 * token rates from `/zen/go/v1/models`. Ordered exactly like OpenCode's table (fewest est. 5h requests first).
 * Live `/models` responses override prices/caps and append any newly released models.
 */
export const GO_MODEL_REFERENCE: readonly ReferenceRow[] = [
	{
		id: "kimi-k3",
		name: "Kimi K3",
		description: "Multimodal Kimi model with 1M context and always-on thinking for long-horizon agent work",
		family: "kimi",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 98,
		est5hGoPlus: 392,
		inputPerM: 3,
		outputPerM: 15,
		cacheReadPerM: 0.3,
		cacheWritePerM: 3,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "glm-5.3-fast",
		name: "GLM-5.3 Fast",
		description: "Flagship GLM model for long-horizon coding, agents, and complex project delivery",
		family: "glm",
		monthlyLimitGo: 20,
		monthlyLimitGoPlus: 80,
		est5hGo: 105,
		est5hGoPlus: 418,
		inputPerM: 2.8,
		outputPerM: 8.8,
		cacheReadPerM: 0.52,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "kimi-k3.1-pro-fast",
		name: "Kimi K3.1 Pro Fast",
		description:
			"Multimodal Kimi model with a 1M-token context window and always-on reasoning, for coding, 3D creation and financial research",
		family: "kimi-pro",
		monthlyLimitGo: 20,
		monthlyLimitGoPlus: 80,
		est5hGo: 117,
		est5hGoPlus: 468,
		inputPerM: 4,
		outputPerM: 20,
		cacheReadPerM: 0.4,
		cacheWritePerM: 4,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "gemini-4-argon",
		name: "Gemini 4 Argon",
		description:
			"Google's flagship reasoning model for complex software engineering, deep math and science, and long-horizon autonomous agents",
		family: "gemini",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 142,
		est5hGoPlus: 566,
		inputPerM: 4,
		outputPerM: 20,
		cacheReadPerM: 0.2,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "qwen3.8-max",
		name: "Qwen3.8 Max",
		description:
			"2.4-trillion-parameter multimodal flagship for coding, professional work, and long-horizon agentic workflows",
		family: "qwen-max",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 162,
		est5hGoPlus: 647,
		inputPerM: 2,
		outputPerM: 6,
		cacheReadPerM: 0.25,
		cacheWritePerM: 2.5,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "grok-4.7",
		name: "Grok 4.7",
		description: "xAI's frontier model for long-running agents, coding, knowledge work, and visual projects",
		family: "grok",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 169,
		est5hGoPlus: 676,
		inputPerM: 2,
		outputPerM: 6,
		cacheReadPerM: 0.5,
		cacheWritePerM: null,
		contextWindow: 500000,
		training: false,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "glm-5.4",
		name: "GLM-5.4",
		description: "Multimodal GLM flagship model for coding, agents, and complex project delivery",
		family: "glm",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 198,
		est5hGoPlus: 792,
		inputPerM: 1.4,
		outputPerM: 4.4,
		cacheReadPerM: 0.26,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "step-5",
		name: "Step 5",
		description:
			"StepFun's flagship model for agentic work, coding and professional tasks, with native text, image and video input and a 1M-token context window",
		family: "step",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 426,
		est5hGoPlus: 1700,
		inputPerM: 1,
		outputPerM: 2.7,
		cacheReadPerM: 0.1,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: true,
		multipliers: null,
	},
	{
		id: "qwen4-max",
		name: "Qwen4 Max",
		description:
			"Flagship multimodal model for coding, office productivity, frontend design, and complex agentic tasks",
		family: "qwen-max",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 463,
		est5hGoPlus: 1850,
		inputPerM: 1.5,
		outputPerM: 4.5,
		cacheReadPerM: 0.075,
		cacheWritePerM: 1.875,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "kimi-k3.1-pro",
		name: "Kimi K3.1 Pro",
		description:
			"Multimodal Kimi model with a 1M-token context window and always-on reasoning, for coding, 3D creation and financial research",
		family: "kimi-pro",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 120,
		est5hGo: 588,
		est5hGoPlus: 1180,
		inputPerM: 2,
		outputPerM: 10,
		cacheReadPerM: 0.2,
		cacheWritePerM: 2,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: true,
		multipliers: null,
	},
	{
		id: "minimax-m4",
		name: "MiniMax M4",
		description: "MiniMax flagship natively multimodal model for long-horizon coding and agentic tasks",
		family: "minimax-m",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 790,
		est5hGoPlus: 3160,
		inputPerM: 0.8,
		outputPerM: 3.1,
		cacheReadPerM: 0.05,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "deepseek-v4-pro",
		name: "DeepSeek V4 Pro",
		description: "Flagship DeepSeek model for coding, reasoning, and agentic work",
		family: "deepseek-pro",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 1040,
		est5hGoPlus: 4180,
		inputPerM: 0.66,
		outputPerM: 1.98,
		cacheReadPerM: 0.022,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: [DEEPSEEK_PEAK_RULE],
	},
	{
		id: "gpt-5.6-luna",
		name: "GPT-5.6 Luna",
		description: "Cost-efficient GPT-5.6 model for fast, high-volume workloads",
		family: "gpt-luna",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 2050,
		est5hGoPlus: 8200,
		inputPerM: 0.2,
		outputPerM: 1.2,
		cacheReadPerM: 0.02,
		cacheWritePerM: 0.25,
		contextWindow: 1050000,
		training: false,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "glm-5.3",
		name: "GLM-5.3",
		description: "Flagship GLM model for long-horizon coding, agents, and complex project delivery",
		family: "glm",
		monthlyLimitGo: 200,
		monthlyLimitGoPlus: 400,
		est5hGo: 2640,
		est5hGoPlus: 5280,
		inputPerM: 1.4,
		outputPerM: 4.4,
		cacheReadPerM: 0.26,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: true,
		multipliers: null,
	},
	{
		id: "kimi-k3.2-flash",
		name: "Kimi K3.2 Flash",
		description:
			"Smaller, faster multimodal Kimi model with a 1M-token context window and always-on reasoning for everyday coding, research, and agentic tasks",
		family: "kimi-flash",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 2650,
		est5hGoPlus: 10600,
		inputPerM: 0.3,
		outputPerM: 1.2,
		cacheReadPerM: 0.006,
		cacheWritePerM: 0.3,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: true,
		multipliers: null,
	},
	{
		id: "hy4",
		name: "Hy4",
		description:
			"A next-generation multimodal productivity model with significantly enhanced Agent and complex task execution capabilities.",
		family: "hy",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 240,
		est5hGo: 2710,
		est5hGoPlus: 10800,
		inputPerM: 0.834,
		outputPerM: 2.501,
		cacheReadPerM: 0.042,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "minimax-m3",
		name: "MiniMax-M3",
		description: "MiniMax multimodal coding model for long-context reasoning and agent tasks",
		family: "minimax-m",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 180,
		est5hGo: 3210,
		est5hGoPlus: 9620,
		inputPerM: 0.3,
		outputPerM: 1.2,
		cacheReadPerM: 0.06,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "mimo-v2.6-pro",
		name: "MiMo-V2.6-Pro",
		description: "Stronger MiMo Pro tier for multimodal reasoning and coding-agent execution",
		family: "mimo-pro",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 3260,
		est5hGoPlus: 13000,
		inputPerM: 0.435,
		outputPerM: 0.87,
		cacheReadPerM: 0.003625,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "claude-haiku-5-5",
		name: "Claude Haiku 5.5",
		description: "Fast Claude model for responsive assistance, classification, and lightweight agents",
		family: "claude-haiku",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 3850,
		est5hGoPlus: 15400,
		inputPerM: 0.1,
		outputPerM: 0.5,
		cacheReadPerM: 0.01,
		cacheWritePerM: 0.125,
		contextWindow: 1000000,
		training: false,
		zdr: false,
		featured: true,
		multipliers: null,
	},
	{
		id: "minimax-m3.1-flash",
		name: "MiniMax M3.1 Flash",
		description: "Frontier multimodal coding model with 1M context window and tunable thinking depth",
		family: "minimax-m-flash",
		monthlyLimitGo: 20,
		monthlyLimitGoPlus: 80,
		est5hGo: 3880,
		est5hGoPlus: 15500,
		inputPerM: 0.15,
		outputPerM: 0.6,
		cacheReadPerM: 0.015,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "gpt-6-luna",
		name: "GPT-6 Luna",
		description: "OpenAI's most efficient model for focused, high-volume tasks",
		family: "gpt-luna",
		monthlyLimitGo: 15,
		monthlyLimitGoPlus: 60,
		est5hGo: 4230,
		est5hGoPlus: 16900,
		inputPerM: 0.1,
		outputPerM: 0.5,
		cacheReadPerM: 0.01,
		cacheWritePerM: 0.125,
		contextWindow: 1050000,
		training: false,
		zdr: false,
		featured: true,
		multipliers: null,
	},
	{
		id: "deepseek-v4.1-flash-fast",
		name: "DeepSeek V4.1 Flash 1214 Fast",
		description:
			"December 14 update of DeepSeek V4.1 Flash with improved long-horizon agentic tasks, computer use, and project building",
		family: "deepseek-flash-fast",
		monthlyLimitGo: 20,
		monthlyLimitGoPlus: 80,
		est5hGo: 4300,
		est5hGoPlus: 17200,
		inputPerM: 0.3,
		outputPerM: 1.2,
		cacheReadPerM: 0.006,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: [DEEPSEEK_PEAK_RULE],
	},
	{
		id: "qwen3.7-plus",
		name: "Qwen3.7 Plus",
		description: "Multimodal reasoning model for visual analysis, planning, and tool use",
		family: "qwen-plus",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 180,
		est5hGo: 4310,
		est5hGoPlus: 12900,
		inputPerM: 0.4,
		outputPerM: 1.6,
		cacheReadPerM: 0.04,
		cacheWritePerM: 0.5,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "qwen3.8-flash",
		name: "Qwen3.8 Flash",
		description: "Qwen vision-language model for visual reasoning, documents, and agent tasks",
		family: "qwen-flash",
		monthlyLimitGo: 30,
		monthlyLimitGoPlus: 90,
		est5hGo: 5400,
		est5hGoPlus: 16200,
		inputPerM: 0.15,
		outputPerM: 0.47,
		cacheReadPerM: 0.016,
		cacheWritePerM: 0.2,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "glm-5.3-flash",
		name: "GLM-5.3-Flash",
		description: "Native multimodal GLM model for efficient coding and long-horizon agent tasks",
		family: "glm-flash",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 180,
		est5hGo: 6320,
		est5hGoPlus: 18900,
		inputPerM: 0.15,
		outputPerM: 0.5,
		cacheReadPerM: 0.03,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "subq-savant-1.4",
		name: "SubQ Savant 1.4",
		description:
			"Subquadratic's long-context reasoning model that reads up to 4M tokens in one request, with tool calling, structured outputs, and image and PDF input",
		family: "subq-savant",
		monthlyLimitGo: 30,
		monthlyLimitGoPlus: 120,
		est5hGo: 7020,
		est5hGoPlus: 28100,
		inputPerM: 0.1,
		outputPerM: 0.5,
		cacheReadPerM: 0.01,
		cacheWritePerM: null,
		contextWindow: 4194304,
		training: false,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "subq-savant-1.5",
		name: "SubQ Savant 1.5",
		description:
			"Subquadratic's long-context reasoning model that reads up to 4M tokens in one request, with tool calling, structured outputs, and image and PDF input",
		family: "subq-savant",
		monthlyLimitGo: 30,
		monthlyLimitGoPlus: 120,
		est5hGo: 7020,
		est5hGoPlus: 28100,
		inputPerM: 0.1,
		outputPerM: 0.5,
		cacheReadPerM: 0.01,
		cacheWritePerM: null,
		contextWindow: 4194304,
		training: false,
		zdr: false,
		featured: true,
		multipliers: null,
	},
	{
		id: "longcat-2.5",
		name: "LongCat-2.5",
		description:
			"Meituan's multimodal reasoning model for long-horizon coding and agent tasks, with visual understanding and a 1M-token context window",
		family: "longcat",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 240,
		est5hGo: 11400,
		est5hGoPlus: 45700,
		inputPerM: 0.3,
		outputPerM: 1.2,
		cacheReadPerM: 0.006,
		cacheWritePerM: 0,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "mimo-v2.6-flash",
		name: "MiMo-V2.6-Flash",
		description: "MiMo Flash model for multimodal coding agents and long-context automation",
		family: "mimo-flash",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 120,
		est5hGo: 30100,
		est5hGoPlus: 60200,
		inputPerM: 0.14,
		outputPerM: 0.28,
		cacheReadPerM: 0.0028,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: false,
		multipliers: null,
	},
	{
		id: "muse-ember-1.1",
		name: "Muse Ember 1.1",
		description:
			"Muse Ember 1.1 is Meta's efficient reasoning model for high-volume agent work: tool calls, coding subtasks, routing, extraction, and document and image understanding. It improves agentic task completion over Muse Ember 1.0.",
		family: "muse-ember",
		monthlyLimitGo: 60,
		monthlyLimitGoPlus: 240,
		est5hGo: 41200,
		est5hGoPlus: 165000,
		inputPerM: 0.07,
		outputPerM: 0.35,
		cacheReadPerM: 0.002,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "deepseek-v4.1-flash",
		name: "DeepSeek V4.1 Flash 1214",
		description:
			"December 14 update of DeepSeek V4.1 Flash with improved long-horizon agentic tasks, computer use, and project building",
		family: "deepseek-flash",
		monthlyLimitGo: 100,
		monthlyLimitGoPlus: 200,
		est5hGo: 43300,
		est5hGoPlus: 86700,
		inputPerM: 0.15,
		outputPerM: 0.6,
		cacheReadPerM: 0.003,
		cacheWritePerM: null,
		contextWindow: 1000000,
		training: false,
		zdr: true,
		featured: true,
		multipliers: [DEEPSEEK_PEAK_RULE],
	},
	{
		id: "hy4-flash",
		name: "Hy4.1 flash",
		description:
			"Tencent's lower-cost Hy4 tier for everyday agent and productivity tasks, with image understanding and a 1M-token context window.",
		family: "hy-flash",
		monthlyLimitGo: 100,
		monthlyLimitGoPlus: 200,
		est5hGo: 60700,
		est5hGoPlus: 121000,
		inputPerM: 0.07,
		outputPerM: 0.281,
		cacheReadPerM: 0.003,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: false,
		zdr: true,
		featured: true,
		multipliers: null,
	},
	{
		id: "beam-contributor",
		name: "Beam Contributor",
		description:
			"Sparse mixture-of-experts reasoning model with 23B active parameters for coding and agentic workflows",
		family: "beam",
		monthlyLimitGo: null,
		monthlyLimitGoPlus: null,
		est5hGo: 0,
		est5hGoPlus: 0,
		inputPerM: 0,
		outputPerM: 0,
		cacheReadPerM: 0,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: true,
		zdr: false,
		featured: false,
		multipliers: null,
	},
	{
		id: "iceman-contributor-free",
		name: "Iceman Contributor Free",
		description: "Stealth model, free for a limited time",
		family: "",
		monthlyLimitGo: null,
		monthlyLimitGoPlus: null,
		est5hGo: 0,
		est5hGoPlus: 0,
		inputPerM: 0,
		outputPerM: 0,
		cacheReadPerM: 0,
		cacheWritePerM: null,
		contextWindow: 1048576,
		training: true,
		zdr: false,
		featured: false,
		multipliers: null,
	},
];

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_LABELS: Record<string, string> = {
	mon: "Mon",
	tue: "Tue",
	wed: "Wed",
	thu: "Thu",
	fri: "Fri",
	sat: "Sat",
	sun: "Sun",
};

type ConditionNode = {
	utc_days?: { in?: unknown };
	utc_hours?: { gte?: unknown; lt?: unknown };
	all?: unknown;
	any?: unknown;
};

function hoursToMinutes(text: string): number | null {
	const m = /^(\d{2}):(\d{2})$/.exec(text.trim());
	if (m === null) return null;
	const h = Number(m[1]);
	const min = Number(m[2]);
	// "24:00" is a valid exclusive end-of-day bound.
	if (h === 24 && min === 0) return 1440;
	if (h < 0 || h > 23 || min < 0 || min > 59) return null;
	return h * 60 + min;
}

function matchesCondition(node: unknown, date: Date): boolean {
	if (node === null || typeof node !== "object") return true;
	const c = node as ConditionNode;
	let ok = true;
	if (Array.isArray(c.all)) ok = ok && c.all.every((child) => matchesCondition(child, date));
	if (Array.isArray(c.any)) ok = ok && c.any.some((child) => matchesCondition(child, date));
	if (c.utc_days !== undefined && Array.isArray(c.utc_days.in)) {
		const days = c.utc_days.in.filter((d): d is string => typeof d === "string");
		ok = ok && days.includes(DAY_NAMES[date.getUTCDay()] ?? "");
	}
	if (c.utc_hours !== undefined) {
		const mins = date.getUTCHours() * 60 + date.getUTCMinutes();
		if (typeof c.utc_hours.gte === "string") {
			const gte = hoursToMinutes(c.utc_hours.gte);
			if (gte !== null && mins < gte) ok = false;
		}
		if (typeof c.utc_hours.lt === "string") {
			const lt = hoursToMinutes(c.utc_hours.lt);
			if (lt !== null && mins >= lt) ok = false;
		}
	}
	return ok;
}

function extractTimeRanges(node: unknown): { gte: string; lt: string }[] {
	if (node === null || typeof node !== "object") return [];
	const c = node as ConditionNode;
	if (Array.isArray(c.any)) {
		return c.any.flatMap((child) => extractTimeRanges(child));
	}
	if (Array.isArray(c.all)) {
		// Pair utc_hours bounds that appear as siblings inside the same `all` group, e.g.
		// { all: [ { utc_hours: { gte: "01:00" } }, { utc_hours: { lt: "04:00" } } ] } -> 01:00–04:00.
		const gtes: string[] = [];
		const lts: string[] = [];
		const out: { gte: string; lt: string }[] = [];
		for (const child of c.all) {
			if (child !== null && typeof child === "object") {
				const cc = child as ConditionNode;
				if (cc.utc_hours !== undefined) {
					if (typeof cc.utc_hours.gte === "string") gtes.push(cc.utc_hours.gte);
					if (typeof cc.utc_hours.lt === "string") lts.push(cc.utc_hours.lt);
					continue;
				}
			}
			out.push(...extractTimeRanges(child));
		}
		gtes.sort();
		for (const g of gtes) {
			const idx = lts.findIndex((l) => l > g);
			const l = idx === -1 ? "24:00" : lts.splice(idx, 1)[0];
			out.push({ gte: g, lt: l });
		}
		return out;
	}
	if (c.utc_hours !== undefined) {
		const g = typeof c.utc_hours.gte === "string" ? c.utc_hours.gte : "00:00";
		const l = typeof c.utc_hours.lt === "string" ? c.utc_hours.lt : "24:00";
		return [{ gte: g, lt: l }];
	}
	return [];
}

export function peakInfoFromMultipliers(
	multipliers: unknown[] | null | undefined,
	nowMs: number,
): { peakFactor: number; maxPeakFactor: number; peakSchedule: string; peakWindows: GoPeakWindow[] } {
	if (!Array.isArray(multipliers) || multipliers.length === 0) {
		return { peakFactor: 1, maxPeakFactor: 1, peakSchedule: "", peakWindows: [] };
	}
	let peakFactor = 1;
	let maxPeakFactor = 1;
	const schedules: string[] = [];
	const windows: GoPeakWindow[] = [];
	const now = new Date(nowMs);
	for (const raw of multipliers) {
		if (raw === null || typeof raw !== "object") continue;
		const rule = raw as { when?: unknown; factor?: unknown };
		const factor =
			typeof rule.factor === "number" && Number.isFinite(rule.factor) && rule.factor > 0 ? rule.factor : 1;
		if (matchesCondition(rule.when, now)) peakFactor *= factor;
		if (factor > maxPeakFactor) maxPeakFactor = factor;
		if (factor !== 1) {
			const dayIndices = (() => {
				const c = rule.when as ConditionNode | undefined;
				const list =
					c !== undefined && Array.isArray(c.utc_days?.in)
						? c.utc_days.in.filter((d): d is string => typeof d === "string")
						: [];
				const indices = [...new Set(list.map((d) => DAY_NAMES.indexOf(d)).filter((i) => i >= 0))].sort(
					(a, b) => a - b,
				);
				return indices;
			})();
			const days = (() => {
				if (dayIndices.length === 0) return "daily";
				if (dayIndices.length === 7) return "daily";
				if (["mon", "tue", "wed", "thu", "fri"].every((d) => listIncludes(rule.when, d)) && dayIndices.length === 5)
					return "Mon–Fri";
				return dayIndices.map((i) => DAY_LABELS[DAY_NAMES[i] ?? ""] ?? "?").join(", ");
			})();
			const ranges = extractTimeRanges(rule.when);
			const rangeText = ranges.map((r) => `${r.gte}–${r.lt === "24:00" ? "24:00" : r.lt}`).join(" & ");
			schedules.push(
				`${factor}× price ${days !== "" ? `${days} ` : ""}${rangeText !== "" ? `${rangeText} ` : ""}UTC`,
			);
			for (const r of ranges) {
				const startUtcMin = hoursToMinutes(r.gte);
				const endUtcMin = hoursToMinutes(r.lt);
				if (startUtcMin === null || endUtcMin === null || endUtcMin <= startUtcMin) continue;
				windows.push({ factor, daysUtc: dayIndices, startUtcMin, endUtcMin });
			}
		}
	}
	return {
		peakFactor: Math.round(peakFactor * 100) / 100,
		maxPeakFactor: Math.round(maxPeakFactor * 100) / 100,
		peakSchedule: [...new Set(schedules)].join("; "),
		peakWindows: windows,
	};
}

function listIncludes(when: unknown, day: string): boolean {
	if (when === null || typeof when !== "object") return false;
	const c = when as ConditionNode;
	return Array.isArray(c.utc_days?.in) && c.utc_days.in.includes(day);
}

type BaseModel = Omit<
	GoModelInfo,
	| "piMonthSpendUsd"
	| "pi5hSpendUsd"
	| "piMonthRequests"
	| "pi7dSpendUsd"
	| "pi7dRequests"
	| "activeSessions"
	| "lastActivityMs"
>;

export type GoLocalModelStats = {
	monthSpendUsd: number;
	spend5hUsd: number;
	monthRequests: number;
	/** Spend in the last 7 days (for runway projections). */
	spend7dUsd: number;
	/** Requests in the last 7 days. */
	requests7d: number;
	activeSessions: number;
	lastActivityMs: number;
};

function emptyLocalStats(): GoLocalModelStats {
	return {
		monthSpendUsd: 0,
		spend5hUsd: 0,
		monthRequests: 0,
		spend7dUsd: 0,
		requests7d: 0,
		activeSessions: 0,
		lastActivityMs: 0,
	};
}

function roundMoney(n: number): number {
	return Math.round(n * 1_000_000) / 1_000_000;
}

function withLocal(m: BaseModel, stats?: GoLocalModelStats): GoModelInfo {
	const s = stats ?? emptyLocalStats();
	return {
		...m,
		piMonthSpendUsd: roundMoney(s.monthSpendUsd),
		pi5hSpendUsd: roundMoney(s.spend5hUsd),
		piMonthRequests: s.monthRequests,
		pi7dSpendUsd: roundMoney(s.spend7dUsd),
		pi7dRequests: s.requests7d,
		activeSessions: s.activeSessions,
		lastActivityMs: s.lastActivityMs,
	};
}

function estimate5hForNewModel(inputPerM: number, outputPerM: number): number {
	// Calibrated on GLM-5.3-Flash ($0.15 in / $0.5 out -> 6,320 est. requests/5h on Go).
	const blended = inputPerM * 0.8 + outputPerM * 0.2;
	if (blended <= 0) return 30_100;
	return Math.max(20, Math.min(60_000, Math.round(6320 * (0.22 / Math.max(0.03, blended)))));
}

function baseFromReference(row: ReferenceRow, nowMs: number): BaseModel {
	const peak = peakInfoFromMultipliers(row.multipliers, nowMs);
	return {
		id: row.id,
		name: row.name,
		family: row.family,
		description: row.description,
		monthlyLimitGo: row.monthlyLimitGo,
		monthlyLimitGoPlus: row.monthlyLimitGoPlus,
		unlimited: row.monthlyLimitGo === null,
		est5hGo: row.est5hGo,
		est5hGoPlus: row.est5hGoPlus,
		est5hEstimated: false,
		inputPerM: row.inputPerM,
		outputPerM: row.outputPerM,
		cacheReadPerM: row.cacheReadPerM,
		cacheWritePerM: row.cacheWritePerM,
		contextWindow: row.contextWindow,
		training: row.training,
		zdr: row.zdr,
		featured: row.featured,
		peakFactor: peak.peakFactor,
		maxPeakFactor: peak.maxPeakFactor,
		peakSchedule: peak.peakSchedule,
		peakWindows: peak.peakWindows,
	};
}

/** Built-in reference catalog used as fallback when `/models` is unreachable. */
export function referenceGoModels(nowMs: number, stats?: Map<string, GoLocalModelStats>): GoModelInfo[] {
	return GO_MODEL_REFERENCE.map((row) => withLocal(baseFromReference(row, nowMs), stats?.get(row.id)));
}

function finiteOr(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nullablePrice(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
	if (value !== null && typeof value === "object") {
		const nums = Object.values(value as Record<string, unknown>).filter(
			(v): v is number => typeof v === "number" && Number.isFinite(v),
		);
		if (nums.length > 0) return Math.min(...nums);
	}
	return null;
}

/** Parses `/zen/go/v1/models`, merging live limits/rates with the reference table's est. requests/5h. */
export function parseOpenCodeGoModels(
	payload: unknown,
	nowMs: number,
	stats?: Map<string, GoLocalModelStats>,
): GoModelInfo[] {
	const data = (payload as { data?: unknown } | null)?.data;
	if (!Array.isArray(data)) throw new Error("OpenCode Go models response did not include a data list");
	const refById = new Map(GO_MODEL_REFERENCE.map((r) => [r.id, r]));
	const out: GoModelInfo[] = [];
	for (const item of data) {
		if (item === null || typeof item !== "object") continue;
		const raw = item as Record<string, unknown>;
		if (raw.type !== "chat" || raw.go === null || typeof raw.go !== "object") continue;
		const id = typeof raw.id === "string" ? raw.id : "";
		if (id === "") continue;
		const ref = refById.get(id);
		const go = raw.go as Record<string, unknown>;
		const monthly = go.monthly_usage as { go?: unknown; "go-plus"?: unknown } | null | undefined;
		const unlimited = monthly === null || monthly === undefined;
		const monthlyLimitGo = unlimited ? null : (nullablePrice(monthly?.go) ?? ref?.monthlyLimitGo ?? null);
		const monthlyLimitGoPlus = unlimited
			? null
			: (nullablePrice(monthly?.["go-plus"]) ?? ref?.monthlyLimitGoPlus ?? null);
		const cost = (raw.cost as { text?: Record<string, unknown>; multipliers?: unknown[] } | undefined) ?? {};
		const text = cost.text ?? {};
		const inCost = (text.input as Record<string, unknown> | undefined) ?? {};
		const outCost = (text.output as Record<string, unknown> | undefined) ?? {};
		const cache = (inCost.cache as Record<string, unknown> | undefined) ?? {};
		const inputPerM = finiteOr(inCost.price, ref?.inputPerM ?? 0);
		const outputPerM = finiteOr(outCost.price, ref?.outputPerM ?? 0);
		const limit = (raw.limit as { context?: unknown } | undefined) ?? {};
		const peak = peakInfoFromMultipliers(cost.multipliers ?? ref?.multipliers ?? null, nowMs);
		const base: BaseModel = {
			id,
			name: typeof raw.name === "string" && raw.name !== "" ? raw.name : (ref?.name ?? id),
			family: typeof raw.family === "string" ? raw.family : (ref?.family ?? ""),
			description:
				typeof raw.description === "string" && raw.description !== "" ? raw.description : (ref?.description ?? ""),
			monthlyLimitGo,
			monthlyLimitGoPlus,
			unlimited: monthlyLimitGo === null && unlimited,
			est5hGo: ref !== undefined ? ref.est5hGo : unlimited ? 0 : estimate5hForNewModel(inputPerM, outputPerM),
			est5hGoPlus: ref !== undefined ? ref.est5hGoPlus : 0,
			est5hEstimated: ref === undefined,
			inputPerM,
			outputPerM,
			cacheReadPerM: cache.read !== undefined ? nullablePrice(cache.read) : (ref?.cacheReadPerM ?? null),
			cacheWritePerM: cache.write !== undefined ? nullablePrice(cache.write) : (ref?.cacheWritePerM ?? null),
			contextWindow: finiteOr(limit.context, ref?.contextWindow ?? 0),
			training: go.training === true,
			zdr: go.zdr !== false,
			featured: go.featured === true,
			peakFactor: peak.peakFactor,
			maxPeakFactor: peak.maxPeakFactor,
			peakSchedule: peak.peakSchedule,
			peakWindows: peak.peakWindows,
		};
		out.push(withLocal(base, stats?.get(id)));
	}
	// Keep the reference ordering (ascending est. 5h on Go, unlimited last), appending any unlisted models by est5h.
	const order = new Map(GO_MODEL_REFERENCE.map((r, i) => [r.id, i]));
	out.sort((a, b) => {
		const ia = order.get(a.id);
		const ib = order.get(b.id);
		if (ia !== undefined && ib !== undefined) return ia - ib;
		if (ia !== undefined) return -1;
		if (ib !== undefined) return 1;
		return (b.est5hGo || 1e9) - (a.est5hGo || 1e9);
	});
	return out;
}

/** Billing-month start inferred from the monthly meter's next reset timestamp. */
export function monthlyWindowStartMs(resetsAtIso: string): number | null {
	const resetMs = Date.parse(resetsAtIso);
	if (Number.isNaN(resetMs)) return null;
	const d = new Date(resetMs);
	d.setUTCMonth(d.getUTCMonth() - 1);
	return d.getTime();
}

export function formatUsd(amount: number, decimals?: number): string {
	if (!Number.isFinite(amount)) return "—";
	if (amount === 0) return "$0";
	const digits = decimals ?? (Math.abs(amount) < 0.01 ? 4 : Math.abs(amount) < 1 ? 3 : Math.abs(amount) < 100 ? 2 : 0);
	return `$${amount.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: digits })}`;
}

export function formatCount(n: number): string {
	return Math.round(n).toLocaleString("en-US");
}

function capText(m: GoModelInfo): string {
	return m.unlimited || m.monthlyLimitGo === null
		? "∞ monthly cap"
		: `${formatUsd(m.monthlyLimitGo)} monthly model cap`;
}

function estText(m: GoModelInfo): string {
	return m.unlimited ? "unlimited requests" : `~${formatCount(m.est5hGo)} est. req/5h`;
}

/** Preferred strong coding workhorses on Go (small tie-break bonus, never overriding a big budget win). */
const CODING_QUALITY_BONUS: Record<string, number> = {
	"glm-5.3": 2.2,
	"deepseek-v4.1-flash": 2,
	"glm-5.3-flash": 1.5,
	"hy4-flash": 1.6,
	"mimo-v2.6-flash": 1.2,
	"deepseek-v4.1-flash-fast": 0.4,
	"kimi-k3.2-flash": 0.6,
	"minimax-m3.1-flash": 0.5,
};

function alternativeScore(c: GoModelInfo, focus: "rolling" | "monthly" | "general"): number {
	let score = (CODING_QUALITY_BONUS[c.id] ?? 0) + 1 / (1 + c.outputPerM);
	if (focus === "rolling") {
		score += Math.log10(Math.max(100, c.est5hGo || 100_000)) * 2;
		score += c.unlimited || c.monthlyLimitGo === null ? 1.5 : Math.min(3, Math.log2(c.monthlyLimitGo / 15 + 1));
	} else if (focus === "monthly") {
		score += c.monthlyLimitGo === null ? (c.training ? 0 : 4) : Math.log2(Math.max(15, c.monthlyLimitGo) / 15) * 1.5;
		score += Math.log10(Math.max(100, c.est5hGo || 100_000)) * 0.8;
	} else {
		score += Math.log10(Math.max(100, c.est5hGo || 100_000)) * 1.2;
		score += c.monthlyLimitGo === null ? 1.5 : Math.min(2.5, Math.log2(Math.max(15, c.monthlyLimitGo) / 15));
	}
	// Peak multipliers make a model a worse escape hatch right while peak is active.
	if (c.peakFactor > 1) score -= 3.5;
	return score;
}

export function findAlternatives(
	from: GoModelInfo | null,
	all: readonly GoModelInfo[],
	focus: "rolling" | "monthly" | "general",
	limit = 3,
): GoModelInfo[] {
	const pool = all.filter((c) => {
		if (c.training) return false; // Never silently steer into data-training models.
		if (from === null) return true;
		if (c.id === from.id) return false;
		if (focus === "monthly") {
			// Strictly larger monthly dollar cap (or uncapped).
			if (c.unlimited) return true;
			if (from.unlimited || from.monthlyLimitGo === null) return false;
			return (c.monthlyLimitGo ?? 0) > from.monthlyLimitGo;
		}
		if (focus === "rolling") {
			// Meaningfully lighter on the 5-hour meter.
			const target = Math.max(from.est5hGo, 1);
			return c.est5hGo >= Math.max(target * 1.5, target + 300) || c.unlimited;
		}
		return true;
	});
	pool.sort((a, b) => {
		const sa = alternativeScore(a, focus);
		const sb = alternativeScore(b, focus);
		return sb !== sa ? sb - sa : a.outputPerM - b.outputPerM;
	});
	// Prefer diverse families in top picks so the user gets genuinely distinct options.
	const picked: GoModelInfo[] = [];
	for (const c of pool) {
		if (picked.length >= limit) break;
		if (picked.length > 0 && picked.length < limit && picked.filter((p) => p.family === c.family).length >= 1) {
			continue;
		}
		picked.push(c);
	}
	for (const c of pool) {
		if (picked.length >= limit) break;
		if (!picked.includes(c)) picked.push(c);
	}
	return picked;
}

function reasonFor(c: GoModelInfo, from: GoModelInfo | null, focus: "rolling" | "monthly" | "general"): string {
	const parts: string[] = [];
	if (c.unlimited) {
		parts.push("Unlimited (∞) usage");
	} else {
		parts.push(capText(c));
		parts.push(estText(c));
		if (from !== null && !from.unlimited && from.est5hGo > 0 && c.est5hGo > from.est5hGo) {
			const mult = c.est5hGo / from.est5hGo;
			parts[parts.length - 1] += ` (${mult >= 10 ? Math.round(mult) : mult.toFixed(1)}× ${from.name})`;
		}
	}
	parts.push(`${formatUsd(c.inputPerM)}/${formatUsd(c.outputPerM)} per M in/out`);
	if (c.peakFactor > 1) parts.push(`${c.peakFactor}× peak rate active now`);
	else if (focus === "rolling" || focus === "general") {
		if (c.maxPeakFactor === 1) parts.push("no peak multiplier");
	}
	return parts.join(" · ");
}

export type GoAdviceTarget = { modelId: string; name: string; reason: string };

export type GoAdvice = {
	level: "ok" | "tip" | "warn" | "urgent";
	badge: string;
	headline: string;
	detail: string;
	fromModelName: string;
	targetsLabel: string;
	targets: GoAdviceTarget[];
	stretchPicks: GoAdviceTarget[];
};

function toTargets(
	models: GoModelInfo[],
	from: GoModelInfo | null,
	focus: "rolling" | "monthly" | "general",
): GoAdviceTarget[] {
	return models.map((m) => ({ modelId: m.id, name: m.name, reason: reasonFor(m, from, focus) }));
}

/** Models best at stretching the shared 5-hour meter (non-training, generous caps, not in peak penalty). */
export function bestStretchModels(all: readonly GoModelInfo[], limit = 3): GoModelInfo[] {
	return all
		.filter((m) => !m.training && !m.unlimited)
		.sort((a, b) => alternativeScore(b, "rolling") - alternativeScore(a, "rolling"))
		.slice(0, limit);
}

function resetInText(resetsAt: string, nowMs: number): string {
	const ms = Date.parse(resetsAt);
	if (Number.isNaN(ms)) return "";
	const sec = Math.max(0, Math.floor((ms - nowMs) / 1000));
	const h = Math.floor(sec / 3600);
	const m = Math.floor((sec % 3600) / 60);
	return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * Decides when the user should switch OpenCode Go models and which specific models to move to, from the shared
 * meters, active per-model monthly caps, peak multipliers and which models their Pi conversations are on.
 */
export function computeGoAdvice(go: OpenCodeGoInfo, nowMs: number): GoAdvice {
	const all = go.models;
	const stretch = bestStretchModels(all, 3);
	const stretchPicks = toTargets(stretch, null, "rolling");
	if (all.length === 0 || !go.configured) {
		return {
			level: "ok",
			badge: "NO DATA",
			headline: "Model limits will appear once OpenCode Go is configured",
			detail: "Configure the opencode-go provider in Pi Roam, then press Refresh.",
			fromModelName: "",
			targetsLabel: "Best budget-stretching models",
			targets: stretchPicks,
			stretchPicks,
		};
	}

	const active = all
		.filter((m) => m.activeSessions > 0 || m.pi5hSpendUsd > 0)
		.sort(
			(a, b) =>
				b.pi5hSpendUsd - a.pi5hSpendUsd ||
				b.activeSessions - a.activeSessions ||
				b.lastActivityMs - a.lastActivityMs,
		);
	const current = active[0] ?? null;
	const currentLabel = current !== null ? current.name : "";

	const capPressure = active
		.filter((m) => !m.unlimited && m.monthlyLimitGo !== null && m.monthlyLimitGo > 0)
		.map((m) => ({ m, ratio: m.piMonthSpendUsd / (m.monthlyLimitGo ?? 1) }))
		.filter((x) => x.ratio >= 0.5)
		.sort((a, b) => b.ratio - a.ratio);

	const limitedWindows = [
		{ label: "5-hour", win: go.rolling },
		{ label: "weekly", win: go.weekly },
		{ label: "monthly", win: go.monthly },
	].filter((w) => w.win.status === "rate-limited");

	const peakFrom = current !== null && current.peakFactor > 1 ? current : null;

	// 1. Monthly meter exhausted / rate-limited: monthly model caps and cheap token rates matter most.
	if (go.monthly.status === "rate-limited" || limitedWindows.some((w) => w.win === go.monthly)) {
		const targets = findAlternatives(current, all, "monthly", 3);
		const monthlyReset = resetInText(go.monthly.resetsAt, nowMs);
		return {
			level: "urgent",
			badge: "SWITCH NOW",
			headline: "Monthly Go meter is exhausted — move to high-cap models or wait for reset",
			detail: `Monthly allowance resets${monthlyReset !== "" ? ` in ${monthlyReset}` : " soon"}. Heavy flagship models will not stretch the remaining monthly budget; prefer models with high monthly model caps and low per-token rates. (Contributor models are unlimited but train on your prompts — use only if you accept that.)`,
			fromModelName: currentLabel,
			targetsLabel: "Move to these high-cap models",
			targets: toTargets(targets, current, "monthly"),
			stretchPicks,
		};
	}

	// 2. 5-hour or weekly meter exhausted / nearly exhausted.
	const fiveHourUrgent = go.rolling.status === "rate-limited" || go.rolling.percent >= 90;
	const weeklyUrgent = go.weekly.status === "rate-limited" || go.weekly.percent >= 90;
	if (limitedWindows.length > 0 || fiveHourUrgent || weeklyUrgent) {
		const meterLabel =
			limitedWindows.length > 0
				? limitedWindows.map((w) => w.label).join(" & ")
				: fiveHourUrgent
					? "5-hour"
					: "weekly";
		const pct = fiveHourUrgent || go.rolling.status === "rate-limited" ? go.rolling.percent : go.weekly.percent;
		const resetsAt =
			fiveHourUrgent || go.rolling.status === "rate-limited" ? go.rolling.resetsAt : go.weekly.resetsAt;
		const left = Math.max(0, Math.round(100 - pct));
		const targets = findAlternatives(current, all, "rolling", 3);
		return {
			level: "urgent",
			badge: "SWITCH NOW",
			headline: `${meterLabel === "5-hour" ? "5-hour" : meterLabel} allowance is ${go.rolling.status === "rate-limited" || limitedWindows.length > 0 ? "rate-limited" : `at ${pct}%`} — switch to high-throughput models now`,
			detail: `Only ~${left}% of that shared meter remains (resets in ${resetInText(resetsAt, nowMs) || "soon"}). Every model draws on the same meters, so moving to a model with far more estimated requests per 5 hours stretches what's left${current !== null ? ` instead of continuing on ${current.name}` : ""}.`,
			fromModelName: currentLabel,
			targetsLabel: "Move to these budget-stretching models",
			targets: toTargets(targets, current, "rolling"),
			stretchPicks,
		};
	}

	// 3. An active model's own monthly dollar cap is nearly used up.
	if (capPressure.length > 0 && capPressure[0].ratio >= 0.85) {
		const { m, ratio } = capPressure[0];
		const targets = findAlternatives(m, all, "monthly", 3);
		return {
			level: "urgent",
			badge: "SWITCH NOW",
			headline: `${m.name} has used ~${Math.round(ratio * 100)}% of its ${formatUsd(m.monthlyLimitGo ?? 0)} monthly model limit`,
			detail: `Pi Roam sessions alone spent ~${formatUsd(m.piMonthSpendUsd)} on ${m.name} this billing cycle (usage outside Pi Roam isn't counted locally, so the real figure may be higher). Switch off ${m.name} to a model with a larger monthly dollar cap so you don't hit its per-model ceiling.`,
			fromModelName: m.name,
			targetsLabel: `Higher-cap replacements for ${m.name}`,
			targets: toTargets(targets, m, "monthly"),
			stretchPicks,
		};
	}

	// 4. Shared meters getting warm — start easing onto lighter models.
	if (go.rolling.percent >= 75 || go.weekly.percent >= 80 || go.monthly.percent >= 80) {
		const meterLabel =
			go.rolling.percent >= 75
				? `5-hour (${go.rolling.percent}%)`
				: go.weekly.percent >= 80
					? `weekly (${go.weekly.percent}%)`
					: `monthly (${go.monthly.percent}%)`;
		const resetsAt =
			go.rolling.percent >= 75
				? go.rolling.resetsAt
				: go.weekly.percent >= 80
					? go.weekly.resetsAt
					: go.monthly.resetsAt;
		const targets = findAlternatives(current, all, "rolling", 3);
		return {
			level: "warn",
			badge: "SWITCH SOON",
			headline: `${meterLabel} meter is climbing — start moving work to lighter models`,
			detail: `Shared ${meterLabel.split(" ")[0]} meter resets in ${resetInText(resetsAt, nowMs) || "soon"}. You don't have to stop work, but switching${current !== null ? ` from ${current.name}` : ""} to one of these now avoids hitting a hard rate limit later.`,
			fromModelName: currentLabel,
			targetsLabel: "Move to these lighter models",
			targets: toTargets(targets, current, "rolling"),
			stretchPicks,
		};
	}

	// 5. Active model monthly cap half-used (e.g. $15 caps burn fast).
	if (capPressure.length > 0) {
		const { m, ratio } = capPressure[0];
		const targets = findAlternatives(m, all, "monthly", 3);
		return {
			level: "warn",
			badge: "WATCH CAP",
			headline: `${m.name}'s own monthly cap is ~${Math.round(ratio * 100)}% used in Pi Roam`,
			detail: `${formatUsd(m.piMonthSpendUsd)} of ${m.name}'s ${formatUsd(m.monthlyLimitGo ?? 0)}/mo per-model limit has been spent by local Pi sessions this cycle (shared meters are still fine at ${go.rolling.percent}% rolling). Keep ${m.name} for hard tasks and shift routine work to a higher-cap model.`,
			fromModelName: m.name,
			targetsLabel: "Use these for routine work instead",
			targets: toTargets(targets, m, "monthly"),
			stretchPicks,
		};
	}

	// 6. Active model is in peak multiplier pricing right now (e.g. DeepSeek 2× Mon–Fri UTC windows).
	if (peakFrom !== null) {
		const targets = findAlternatives(peakFrom, all, "rolling", 3)
			.filter((m) => m.peakFactor === 1)
			.slice(0, 3);
		const fallback = targets.length > 0 ? targets : findAlternatives(peakFrom, all, "general", 3);
		return {
			level: "tip",
			badge: "PEAK RATE",
			headline: `${peakFrom.name} is at ${peakFrom.peakFactor}× pricing right now`,
			detail: `${peakFrom.peakSchedule || "Peak multiplier active"} — requests on ${peakFrom.name} consume your shared meters twice as fast until peak ends. Switch routine tasks to a non-peak model below, or stay on ${peakFrom.name} for hard tasks if meters stay comfortable.`,
			fromModelName: peakFrom.name,
			targetsLabel: "Flat-rate alternatives (no peak multiplier right now)",
			targets: toTargets(fallback, peakFrom, "general"),
			stretchPicks,
		};
	}

	// 7. Active model is a heavy 5-hour burner (small monthly cap / few requests per 5h).
	if (current !== null && !current.unlimited && current.est5hGo > 0 && current.est5hGo < 1500) {
		const targets = findAlternatives(current, all, "rolling", 3);
		return {
			level: "tip",
			badge: "EFFICIENCY TIP",
			headline: `${current.name} is fine while meters are low, but burns the 5-hour meter quickly`,
			detail: `${current.name} gives only ~${formatCount(current.est5hGo)} est. requests per 5 hours (${capText(current)}). Keep using it while your 5-hour meter is at ${go.rolling.percent}%; if rolling usage passes 75%, move to one of these instead of pushing into a rate limit.`,
			fromModelName: current.name,
			targetsLabel: `Lighter alternatives to ${current.name} when the 5-hour meter rises`,
			targets: toTargets(targets, current, "rolling"),
			stretchPicks,
		};
	}

	return {
		level: "ok",
		badge: "NO SWITCH NEEDED",
		headline: "Stay on your current models — shared meters have comfortable headroom",
		detail:
			current !== null
				? `You're mainly using ${active
						.slice(0, 3)
						.map((m) => m.name)
						.join(
							", ",
						)}. Switch only if the 5-hour meter approaches 75–80%, a model's own monthly dollar cap fills up, or a peak multiplier applies.`
				: "Shared meters are healthy. Use the table below to pick higher-cap or lighter models for your next session.",
		fromModelName: currentLabel,
		targetsLabel: "Best budget-stretchers if a meter gets tight",
		targets: stretchPicks,
		stretchPicks,
	};
}

/** Short per-model guidance shown in the limits table. */
export function modelRowAdvice(
	m: GoModelInfo,
	all: readonly GoModelInfo[],
): { text: string; tone: "good" | "warn" | "neutral" } {
	if (m.unlimited) {
		return {
			text: m.training
				? "Unlimited (∞) requests — but prompts are used for training (non-ZDR). Only for non-sensitive code."
				: "Unlimited (∞) requests — no monthly dollar cap.",
			tone: "neutral",
		};
	}
	const capUsed =
		m.monthlyLimitGo !== null && m.monthlyLimitGo > 0 && m.piMonthSpendUsd > 0
			? m.piMonthSpendUsd / m.monthlyLimitGo
			: 0;
	const inUse = m.activeSessions > 0 || m.pi5hSpendUsd > 0;

	if (inUse && capUsed >= 0.5) {
		const cap = m.monthlyLimitGo ?? 0;
		const alt = findAlternatives(m, all, "monthly", 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			text: `In use · ~${Math.round(capUsed * 100)}% of its ${formatUsd(cap)} model cap spent in Pi — move routine work to ${alt || "a higher-cap model"}`,
			tone: "warn",
		};
	}
	if (inUse && m.peakFactor > 1) {
		const alt = findAlternatives(m, all, "rolling", 3)
			.filter((x) => x.peakFactor === 1)
			.slice(0, 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			text: `In use · ${m.peakFactor}× peak rate active now — consider ${alt || "a flat-rate model"} during peak hours`,
			tone: "warn",
		};
	}
	if (m.est5hGo < 250) {
		const alt = findAlternatives(m, all, "rolling", 2)
			.map((x) => x.name)
			.join(" / ");
		return {
			text: `${inUse ? "In use · " : ""}Heavy 5h draw (~${formatCount(m.est5hGo)} req/5h) & low $${m.monthlyLimitGo} cap. When rolling >75%, move to ${alt}.`,
			tone: "warn",
		};
	}
	if (m.est5hGo >= 20_000) {
		return {
			text: `${inUse ? "In use · " : ""}Excellent budget-stretcher (~${formatCount(m.est5hGo)} req/5h, $${m.monthlyLimitGo} cap) — top target when meters get tight.`,
			tone: "good",
		};
	}
	if (m.monthlyLimitGo !== null && m.monthlyLimitGo >= 100) {
		return {
			text: `${inUse ? "In use · " : ""}High $${m.monthlyLimitGo} monthly model cap — good fallback when $15–$60 cap models run out.`,
			tone: "good",
		};
	}
	if (m.est5hGo < 1500) {
		const alt = findAlternatives(m, all, "rolling", 2)
			.map((x) => x.name)
			.join(" or ");
		return {
			text: `${inUse ? "In use · " : ""}Mid-heavy draw (~${formatCount(m.est5hGo)} req/5h, $${m.monthlyLimitGo} cap). Lighter swap if rolling rises: ${alt}.`,
			tone: "neutral",
		};
	}
	return {
		text: `${inUse ? "In use · " : ""}Balanced everyday option (~${formatCount(m.est5hGo)} req/5h, $${m.monthlyLimitGo} cap).`,
		tone: "neutral",
	};
}
