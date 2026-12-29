// AI subscription monitor: the two subscriptions' plan tiers, what each tier provides and which level to move to
// next. Pure data/logic (no Node I/O) so the page facet and tests share the exact same rules; live quota meters,
// model rates and local usage come from the snapshot.

import type { OpenCodeGoInfo, SyntheticInfo, SyntheticModelInfo } from "./contract.ts";
import { formatUsd } from "./go-models.ts";
import { formatUptime } from "./parse.ts";
import { formatTokens } from "./synthetic-models.ts";

export type SubscriptionPlan = {
	id: string;
	label: string;
	/** Monthly price in USD (from the provider's pricing page). */
	usdPerMonth: number;
	/** Multiplier on the Synthetic Go reference per-model monthly token allowance (Go = 1). */
	allowanceMultiplier: number;
};

/** OpenCode Go's plans: Go ($10) and Go Plus ($40, every model's monthly dollar cap raised). */
export const OPENCODE_GO_PLANS: readonly SubscriptionPlan[] = [
	{ id: "go", label: "Go", usdPerMonth: 10, allowanceMultiplier: 1 },
	{ id: "go-plus", label: "Go Plus", usdPerMonth: 40, allowanceMultiplier: 1 },
];

/** Synthetic's plans: Go ($9), Standard ($30, 3.33× the Go allowance) and Big ($90, 10× the Go allowance). */
export const SYNTHETIC_PLANS: readonly SubscriptionPlan[] = [
	{ id: "go", label: "Go", usdPerMonth: 9, allowanceMultiplier: 1 },
	{ id: "standard", label: "Standard", usdPerMonth: 30, allowanceMultiplier: 10 / 3 },
	{ id: "big", label: "Big", usdPerMonth: 90, allowanceMultiplier: 10 },
];

/** The plans these two accounts are on now — change these two ids when you change plan. */
export const CURRENT_PLANS = { opencodeGo: "go", synthetic: "standard" } as const;

/** Looks a plan up by id, falling back to the first (cheapest) plan. */
export function findPlan(plans: readonly SubscriptionPlan[], id: string): SubscriptionPlan {
	return plans.find((plan) => plan.id === id) ?? plans[0];
}

/** The tier above `id`, or null when already on the top tier. */
export function nextPlan(plans: readonly SubscriptionPlan[], id: string): SubscriptionPlan | null {
	const at = plans.findIndex((plan) => plan.id === id);
	return at >= 0 && at + 1 < plans.length ? plans[at + 1] : null;
}

/** The Synthetic plan these accounts are on right now. */
export function currentSyntheticPlan(): SubscriptionPlan {
	return findPlan(SYNTHETIC_PLANS, CURRENT_PLANS.synthetic);
}

/** The OpenCode Go plan these accounts are on right now. */
export function currentOpenCodeGoPlan(): SubscriptionPlan {
	return findPlan(OPENCODE_GO_PLANS, CURRENT_PLANS.opencodeGo);
}

export type SubscriptionProviderId = "opencode-go" | "synthetic";

/** One subscription's plan, live quota position and 7-day local Pi usage. */
export type SubscriptionProviderSummary = {
	id: SubscriptionProviderId;
	/** Display name: "OpenCode Go" or "Synthetic". */
	name: string;
	configured: boolean;
	ok: boolean;
	plan: SubscriptionPlan;
	/** The tier above `plan`, or null on the top tier. */
	next: SubscriptionPlan | null;
	/** What the current tier provides, in plain words. */
	provides: string;
	/** Highest used percent across the provider's live windows (0–100). */
	worstPercent: number;
	/** Label of the window that sits at `worstPercent`. */
	worstLabel: string;
	/** ISO time that window resets ("" when unknown). */
	worstResetsAt: string;
	/** True when a window is exhausted or the provider reports it limited. */
	limited: boolean;
	/** Local Pi usage value (USD) of the last 7 days. */
	usd7d: number;
	/** Local Pi usage value (USD) of the last 24 hours. */
	usd24h: number;
	tokens7d: number;
	requests7d: number;
	/** 7-day usage value projected to 30 days. */
	projectedMonthlyUsd: number;
};

type WindowRow = { label: string; percent: number; resetsAt: string; limited: boolean };

function worstWindow(windows: readonly WindowRow[]): { worst: WindowRow; limited: boolean } {
	let worst = windows[0];
	let limited = false;
	for (const w of windows) {
		if (w.percent > worst.percent) worst = w;
		if (w.limited || w.percent >= 100) limited = true;
	}
	return { worst, limited };
}

const EMPTY_WINDOW: WindowRow = { label: "quota", percent: 0, resetsAt: "", limited: false };

/** OpenCode Go's live meters and usage as one subscription summary. */
export function goProviderSummary(go: OpenCodeGoInfo): SubscriptionProviderSummary {
	const plan = currentOpenCodeGoPlan();
	const { worst, limited } = worstWindow([
		{
			label: "5-hour rolling window",
			percent: go.rolling.percent,
			resetsAt: go.rolling.resetsAt,
			limited: go.rolling.status === "rate-limited",
		},
		{
			label: "weekly window",
			percent: go.weekly.percent,
			resetsAt: go.weekly.resetsAt,
			limited: go.weekly.status === "rate-limited",
		},
		{
			label: "monthly window",
			percent: go.monthly.percent,
			resetsAt: go.monthly.resetsAt,
			limited: go.monthly.status === "rate-limited",
		},
	]);
	return {
		id: "opencode-go",
		name: "OpenCode Go",
		configured: go.configured,
		ok: go.ok,
		plan,
		next: nextPlan(OPENCODE_GO_PLANS, plan.id),
		provides: `${go.models.length} models · per-model monthly dollar caps · 5-hour, weekly and monthly windows`,
		worstPercent: go.ok ? worst.percent : 0,
		worstLabel: worst.label,
		worstResetsAt: worst.resetsAt,
		limited: go.ok && limited,
		usd7d: go.recent.usd7d,
		usd24h: go.recent.usd24h,
		tokens7d: go.recent.tokens7d,
		requests7d: go.recent.requests7d,
		projectedMonthlyUsd: (go.recent.usd7d * 30) / 7,
	};
}

/** Synthetic's live quota windows and usage as one subscription summary. */
export function syntheticProviderSummary(synth: SyntheticInfo): SubscriptionProviderSummary {
	const plan = currentSyntheticPlan();
	const windows: WindowRow[] = synth.windows.map((w) => ({
		label: w.label,
		percent: w.usedPercent,
		resetsAt: w.resetsAt,
		limited: w.limited,
	}));
	const { worst, limited } = windows.length > 0 ? worstWindow(windows) : { worst: EMPTY_WINDOW, limited: false };
	return {
		id: "synthetic",
		name: "Synthetic",
		configured: synth.configured,
		ok: synth.ok,
		plan,
		next: nextPlan(SYNTHETIC_PLANS, plan.id),
		provides: `${synth.models.length} models · shared weekly credit pool · per-model monthly token allowances`,
		worstPercent: synth.ok ? worst.percent : 0,
		worstLabel: worst.label,
		worstResetsAt: worst.resetsAt,
		limited: synth.ok && limited,
		usd7d: synth.recent.usd7d,
		usd24h: synth.recent.usd24h,
		tokens7d: synth.recent.tokens7d,
		requests7d: synth.recent.requests7d,
		projectedMonthlyUsd: (synth.recent.usd7d * 30) / 7,
	};
}

export type SubscriptionMonitorLevel = "ok" | "tip" | "warn" | "urgent";

/** Both subscriptions side by side: plan cost, 7-day value and the level advice. */
export type SubscriptionMonitor = {
	providers: SubscriptionProviderSummary[];
	/** What the two plans cost together each month. */
	monthlyPlanUsd: number;
	usd7d: number;
	tokens7d: number;
	requests7d: number;
	projectedMonthlyUsd: number;
	/** 30-day usage value ÷ the monthly plan cost (1× = the plans pay for themselves). */
	valueMultiple: number;
	level: SubscriptionMonitorLevel;
	badge: string;
	headline: string;
	detail: string;
	/** One line per provider with a tier above the current plan: what the next level gives for its price. */
	upgrades: string[];
};

function resetCountdown(iso: string, nowMs: number): string {
	const ms = iso !== "" ? Date.parse(iso) : Number.NaN;
	if (Number.isNaN(ms)) return "";
	return formatUptime(Math.max(0, (ms - nowMs) / 1000));
}

/** The Synthetic model with the largest monthly Go-reference allowance (used as the tier example). */
export function topAllowanceModel(synth: SyntheticInfo): SyntheticModelInfo | null {
	let best: SyntheticModelInfo | null = null;
	for (const m of synth.models) {
		if (m.goTokensPerMonth === null) continue;
		if (best === null || m.goTokensPerMonth > (best.goTokensPerMonth ?? 0)) best = m;
	}
	return best;
}

/** One line per provider with a tier above the current plan: what the next level gives for its price. */
export function upgradeLines(go: OpenCodeGoInfo, synth: SyntheticInfo): string[] {
	const lines: string[] = [];

	const goPlan = currentOpenCodeGoPlan();
	const goNext = nextPlan(OPENCODE_GO_PLANS, goPlan.id);
	if (goNext !== null) {
		const capped = go.models.filter(
			(m) => m.monthlyLimitGo !== null && m.monthlyLimitGoPlus !== null && m.monthlyLimitGo > 0,
		);
		const ratios = capped
			.map((m) => (m.monthlyLimitGoPlus as number) / (m.monthlyLimitGo as number))
			.sort((a, b) => a - b);
		const typical = ratios.length > 0 ? Math.round(ratios[Math.floor(ratios.length / 2)] * 10) / 10 : 0;
		const top = [...capped].sort((a, b) => (b.monthlyLimitGo as number) - (a.monthlyLimitGo as number))[0];
		const example = top
			? ` (e.g. ${top.name}: ${formatUsd(top.monthlyLimitGo as number)} → ${formatUsd(top.monthlyLimitGoPlus as number)} a month)`
			: "";
		lines.push(
			`${goNext.label} ${formatUsd(goNext.usdPerMonth)}/mo raises the per-model monthly caps${typical > 0 ? ` — mostly ${typical}×` : ""}${example}. Move up when the cap on the model you use most, or the weekly window, keeps running out.`,
		);
	}

	const synthPlan = currentSyntheticPlan();
	const synthNext = nextPlan(SYNTHETIC_PLANS, synthPlan.id);
	if (synthNext !== null) {
		const top = topAllowanceModel(synth);
		const base = top?.goTokensPerMonth ?? null;
		const example =
			top !== null && base !== null
				? ` (e.g. ${top.name}: ${formatTokens(base * synthPlan.allowanceMultiplier)} → ${formatTokens(base * synthNext.allowanceMultiplier)} tokens/mo)`
				: "";
		const times = (synthNext.allowanceMultiplier / synthPlan.allowanceMultiplier).toFixed(1).replace(/\.0$/, "");
		lines.push(
			`${synthNext.label} ${formatUsd(synthNext.usdPerMonth)}/mo raises every model's monthly token allowance ${times}×${example}. Move up when the shared weekly credit pool keeps hitting its limit.`,
		);
	}

	return lines;
}

/** Both subscriptions together: plan cost, 7-day value and the level advice (upgrade, stay or drop). */
export function computeSubscriptionMonitor(
	go: OpenCodeGoInfo,
	synth: SyntheticInfo,
	nowMs: number,
): SubscriptionMonitor {
	const providers = [goProviderSummary(go), syntheticProviderSummary(synth)];
	const monthlyPlanUsd = providers.reduce((sum, p) => sum + p.plan.usdPerMonth, 0);
	const usd7d = providers.reduce((sum, p) => sum + p.usd7d, 0);
	const tokens7d = providers.reduce((sum, p) => sum + p.tokens7d, 0);
	const requests7d = providers.reduce((sum, p) => sum + p.requests7d, 0);
	const projectedMonthlyUsd = (usd7d * 30) / 7;
	const valueMultiple = monthlyPlanUsd > 0 ? projectedMonthlyUsd / monthlyPlanUsd : 0;

	const usable = providers.filter((p) => p.ok);
	const limited = usable.filter((p) => p.limited);
	const hottest = usable.reduce<SubscriptionProviderSummary | null>(
		(best, p) => (best === null || p.worstPercent > best.worstPercent ? p : best),
		null,
	);
	const resetLine = (p: SubscriptionProviderSummary): string => {
		const left = resetCountdown(p.worstResetsAt, nowMs);
		return `${p.name} ${p.worstLabel.toLowerCase()} ${Math.round(p.worstPercent)}% used${left !== "" ? ` (resets in ${left})` : ""}`;
	};

	let level: SubscriptionMonitorLevel = "ok";
	let badge = "ROOM TO WORK";
	let headline = "";
	let detail = "";

	if (usable.length === 0) {
		level = "warn";
		badge = "NO USAGE DATA";
		headline = "Neither subscription reported usage right now.";
		detail = "Check the OpenCode Go Usage and Synthetic Go Usage tabs for the connection error.";
	} else if (limited.length === usable.length) {
		level = "urgent";
		badge = "BOTH AT LIMIT";
		headline = "Both subscriptions are at a limit — pause until one resets, or move one tier up.";
		detail = `${limited.map(resetLine).join(" · ")}.`;
	} else if (limited.length > 0) {
		const hit = limited[0];
		const other = usable.find((p) => p.id !== hit.id);
		level = "warn";
		badge = "ONE AT LIMIT";
		headline = other
			? `${hit.name} is at its limit — run on ${other.name} until it resets.`
			: `${hit.name} is at its limit.`;
		detail = `${resetLine(hit)}.${other ? ` ${other.name} is ${Math.round(other.worstPercent)}% through its ${other.worstLabel.toLowerCase()} (${other.plan.label} ${formatUsd(other.plan.usdPerMonth)}/mo).` : ""}`;
	} else if (hottest !== null && hottest.worstPercent >= 75) {
		level = "warn";
		badge = "WATCH";
		headline = `${hottest.name} is ${Math.round(hottest.worstPercent)}% through its ${hottest.worstLabel.toLowerCase()}.`;
		detail = `${resetLine(hottest)}. Move heavy work to the other subscription or the cheapest models on the plan if it keeps climbing.`;
	} else if (usd7d > 0 && valueMultiple < 1) {
		level = "tip";
		badge = "BELOW PLAN COST";
		headline = `Your last 7 days were worth ${formatUsd(usd7d)} — about ${valueMultiple.toFixed(1)}× the ${formatUsd(monthlyPlanUsd)}/mo plans.`;
		detail = "At this pace the plans cost more than pay-as-you-go would; a smaller tier could be cheaper.";
	} else if (usd7d > 0) {
		level = "ok";
		badge = "ROOM TO WORK";
		headline = `Both subscriptions have room — ${formatUsd(monthlyPlanUsd)}/mo for about ${valueMultiple.toFixed(1)}× that in 30-day usage value.`;
		detail = `At the last 7 days' pace (${formatUsd(usd7d)}), that is about ${formatUsd(projectedMonthlyUsd)} a month of API value.`;
	} else {
		level = "ok";
		badge = "ROOM TO WORK";
		headline = `Both subscriptions have room (${formatUsd(monthlyPlanUsd)}/mo).`;
		detail = "No Pi usage was recorded in the last 7 days.";
	}

	return {
		providers,
		monthlyPlanUsd,
		usd7d,
		tokens7d,
		requests7d,
		projectedMonthlyUsd,
		valueMultiple,
		level,
		badge,
		headline,
		detail,
		upgrades: upgradeLines(go, synth),
	};
}

/** One Synthetic model's allowance and value on `plan` (the reference row is the Go plan's allowance). */
export type SyntheticModelValue = {
	model: SyntheticModelInfo;
	/** Monthly token allowance on `plan`. */
	allowanceTokens: number;
	/** API-dollar value of that allowance on `plan`. */
	apiUsd: number;
	/** Allowance value per 1M tokens (USD) — lower is more tokens per dollar. */
	usdPer1M: number;
	/** Percent of the allowance already used in Pi this month (Pi-only estimate). */
	usedPercent: number;
};

/** Every Synthetic model with an allowance, scaled to `plan`, cheapest per 1M tokens first. */
export function syntheticModelValues(
	synth: SyntheticInfo,
	plan: SubscriptionPlan = currentSyntheticPlan(),
): SyntheticModelValue[] {
	const out: SyntheticModelValue[] = [];
	for (const m of synth.models) {
		if (m.goTokensPerMonth === null || m.goApiUsdPerMonth === null) continue;
		const allowanceTokens = m.goTokensPerMonth * plan.allowanceMultiplier;
		const apiUsd = m.goApiUsdPerMonth * plan.allowanceMultiplier;
		out.push({
			model: m,
			allowanceTokens,
			apiUsd,
			usdPer1M: allowanceTokens > 0 ? (apiUsd / allowanceTokens) * 1e6 : 0,
			usedPercent: allowanceTokens > 0 ? Math.min(100, (m.piMonthTokens / allowanceTokens) * 100) : 0,
		});
	}
	return out.sort((a, b) => a.usdPer1M - b.usdPer1M);
}

/** One rung of the plan ladder: a tier of one provider, what it provides, and whether it is the current plan. */
export type PlanLadderRow = {
	provider: SubscriptionProviderId;
	providerName: string;
	plan: SubscriptionPlan;
	current: boolean;
	provides: string;
};

/** Both providers' tiers, cheapest first within each provider, with a concrete example of what each gives. */
export function planLadder(go: OpenCodeGoInfo, synth: SyntheticInfo): PlanLadderRow[] {
	const rows: PlanLadderRow[] = [];
	const goPlan = currentOpenCodeGoPlan();
	const goCapped = go.models.filter((m) => m.monthlyLimitGo !== null && m.monthlyLimitGoPlus !== null);
	const goTop = [...goCapped].sort((a, b) => (b.monthlyLimitGo as number) - (a.monthlyLimitGo as number))[0];
	for (const plan of OPENCODE_GO_PLANS) {
		const cap =
			goTop !== undefined ? (plan.id === "go-plus" ? goTop.monthlyLimitGoPlus : goTop.monthlyLimitGo) : null;
		rows.push({
			provider: "opencode-go",
			providerName: "OpenCode Go",
			plan,
			current: plan.id === goPlan.id,
			provides: `${go.models.length} models · per-model monthly caps${goTop !== undefined && cap !== null ? ` (e.g. ${goTop.name} ${formatUsd(cap)}/mo)` : ""}`,
		});
	}
	const synthPlan = currentSyntheticPlan();
	const synthTop = topAllowanceModel(synth);
	for (const plan of SYNTHETIC_PLANS) {
		rows.push({
			provider: "synthetic",
			providerName: "Synthetic",
			plan,
			current: plan.id === synthPlan.id,
			provides: `${synth.models.length} models · shared weekly credit pool${synthTop !== null && synthTop.goTokensPerMonth !== null ? ` (e.g. ${synthTop.name} ${formatTokens(synthTop.goTokensPerMonth * plan.allowanceMultiplier)} tokens/mo)` : ""}`,
		});
	}
	return rows;
}
