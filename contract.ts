// Shared contract of `ops.update-dashboard`: the read-only dashboard snapshot's schema, the remote status object
// (`ops.update-dashboard.status`) the page holds and refreshes, and the app's id. Data only: safe on every host.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	method,
	nullable,
	num,
	obj,
	PersonId,
	Server,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { updateDashboardPlugin } from "./plugin.ts";

/** One parsed update run from pi-update.log. */
export const UpdateRunSchema = obj({
	/** 1-based position in the log, oldest run first. */
	number: int(),
	startedAt: str(),
	startedMs: nullable(num()),
	finishedAt: str(),
	finishedMs: nullable(num()),
	durationMs: nullable(num()),
	/** "pass" (green) or "fail" (red). */
	status: str(),
	completed: bool(),
	cliStep: str(),
	roamStep: str(),
	summary: str(),
	failures: arr(str()),
	/** Verbatim log block of this run (tail kept if very long). */
	block: str(),
});

export const LogInfoSchema = obj({
	path: str(),
	exists: bool(),
	mtimeIso: str(),
	mtimeMs: nullable(num()),
	sizeBytes: nullable(num()),
	lineCount: int(),
	raw: str(),
	truncated: bool(),
	runs: arr(UpdateRunSchema),
	note: str(),
});

export const GoUsageWindowSchema = obj({
	/** "ok" or "rate-limited". */
	status: str(),
	/** Percent of the window's allowance used (0–100). */
	percent: num(),
	/** ISO timestamp when this allowance window resets. */
	resetsAt: str(),
});

/** One scheduled peak-pricing window: a cost multiplier active on certain UTC weekdays between two UTC minute marks. */
export const GoPeakWindowSchema = obj({
	/** Cost multiplier in effect during the window (e.g. 2 for 2× price). */
	factor: num(),
	/** UTC weekday indices the window is active on, 0 = Sunday … 6 = Saturday. Empty means every day. */
	daysUtc: arr(int()),
	/** Window start in UTC minutes of day, inclusive. */
	startUtcMin: int(),
	/** Window end in UTC minutes of day, exclusive (1440 = midnight). */
	endUtcMin: int(),
});
export type GoPeakWindow = Static<typeof GoPeakWindowSchema>;

/** One UTC day of local Pi usage for a provider (from Pi transcripts; Pi-only estimates). */
export const UsageDaySchema = obj({
	/** UTC date, YYYY-MM-DD. */
	date: str(),
	/** Usage-based USD value of the day's assistant responses. */
	usd: num(),
	requests: int(),
	tokens: num(),
});
export type UsageDay = Static<typeof UsageDaySchema>;

/** Recent local Pi usage for one provider: the last 7 UTC days by day, with 7-day and 24-hour totals. */
export const RecentUsageSchema = obj({
	/** Up to the last 7 UTC days, oldest first, zero days filled in. */
	days: arr(UsageDaySchema),
	usd7d: num(),
	requests7d: int(),
	tokens7d: num(),
	usd24h: num(),
	requests24h: int(),
	tokens24h: num(),
});
export type RecentUsage = Static<typeof RecentUsageSchema>;

/** Per-model monthly dollar cap, estimated 5-hour throughput, token rates and local Pi usage for one Go model. */
export const GoModelInfoSchema = obj({
	id: str(),
	name: str(),
	family: str(),
	/** Provider one-line description (live from /zen/go/v1/models, or ""), used as research for the recommendation. */
	description: str(),
	/** USD monthly model cap on the Go plan, or null when unlimited. */
	monthlyLimitGo: nullable(num()),
	/** USD monthly model cap on Go Plus, or null when unlimited. */
	monthlyLimitGoPlus: nullable(num()),
	unlimited: bool(),
	/** OpenCode's estimated requests per 5 hours on Go (0 when unlimited). */
	est5hGo: num(),
	est5hGoPlus: num(),
	/** True when est. requests were extrapolated for a model not in the reference table. */
	est5hEstimated: bool(),
	/** USD per 1M tokens (base rates before any peak multiplier). */
	inputPerM: num(),
	outputPerM: num(),
	cacheReadPerM: nullable(num()),
	cacheWritePerM: nullable(num()),
	contextWindow: num(),
	/** Provider may train on prompts (Contributor models). */
	training: bool(),
	zdr: bool(),
	featured: bool(),
	/** Cost multiplier in effect right now (1 = normal rate). */
	peakFactor: num(),
	/** Highest scheduled cost multiplier (1 = no peak pricing). */
	maxPeakFactor: num(),
	/** Human-readable peak pricing schedule (UTC), or "" when none. */
	peakSchedule: str(),
	/** Structured peak windows so the page can show them in the viewer's own timezone. */
	peakWindows: arr(GoPeakWindowSchema),
	/** Local Pi-estimated USD spent on this model in the current billing month. */
	piMonthSpendUsd: num(),
	/** Local Pi-estimated USD spent on this model in the last 5 hours. */
	pi5hSpendUsd: num(),
	/** Local Pi assistant responses on this model this billing month. */
	piMonthRequests: int(),
	/** Local Pi spend on this model in the last 7 days. */
	pi7dSpendUsd: num(),
	/** Local Pi assistant responses on this model in the last 7 days. */
	pi7dRequests: int(),
	/** Non-archived Pi conversations currently set to this model. */
	activeSessions: int(),
	/** Last activity timestamp (epoch ms) among Pi conversations using it, or 0. */
	lastActivityMs: num(),
});

export const OpenCodeGoInfoSchema = obj({
	/** Whether an OpenCode Go provider or API key was found on this machine. */
	configured: bool(),
	/** Whether the latest usage fetch succeeded. */
	ok: bool(),
	rolling: GoUsageWindowSchema,
	weekly: GoUsageWindowSchema,
	monthly: GoUsageWindowSchema,
	/** Epoch ms the current monthly billing window started, or null when unknown. */
	monthlyStartMs: nullable(num()),
	/** Per-model limits/rates (live from /models merged with reference data, or reference fallback). */
	models: arr(GoModelInfoSchema),
	/** Recent local Pi usage on OpenCode Go (last 7 days by day + 7d/24h totals). */
	recent: RecentUsageSchema,
	/** True when per-model limits/rates came from live /models rather than the built-in reference. */
	modelsLive: bool(),
	/** Non-fatal note when per-model data or local usage estimates were degraded. */
	limitsNote: str(),
	checkedAt: str(),
	durationMs: num(),
	error: str(),
});

export type GoUsageWindow = Static<typeof GoUsageWindowSchema>;

export type GoModelInfo = Static<typeof GoModelInfoSchema>;
export type OpenCodeGoInfo = Static<typeof OpenCodeGoInfoSchema>;

/** One metered Synthetic quota window (plan weekly percentage, subscription requests, hourly search, …). */
export const SyntheticWindowSchema = obj({
	/** Stable window id: "planWeekly", "subscription", "rollingFiveHour", "weeklyToken", "searchHourly", "freeToolCalls". */
	id: str(),
	/** Human label, e.g. "Plan / week" or "Subscription requests". */
	label: str(),
	/** Percentage of the window used (0–100). */
	usedPercent: num(),
	/** Used amount: requests for "requests" windows, percent points for "percent" windows. */
	used: num(),
	/** Limit: requests for "requests" windows, 100 for "percent" windows. */
	limit: num(),
	/** "percent" or "requests". */
	unit: str(),
	/** ISO time the window renews, regenerates or ticks. */
	resetsAt: str(),
	/** Extra note about the renewal, e.g. "+2% next regen". */
	resetNote: str(),
	/** True when the provider reports the window as limited (or it is fully used). */
	limited: bool(),
});
export type SyntheticWindow = Static<typeof SyntheticWindowSchema>;

/** Per-model Go plan allowance, token rates and local Pi usage for one Synthetic model. */
export const SyntheticModelInfoSchema = obj({
	/** Canonical live model id on Synthetic (e.g. "hf:zai-org/GLM-5.3"). */
	id: str(),
	/** Display name (e.g. "GLM 5.3"). */
	name: str(),
	/** Hugging Face slug of the model (e.g. "zai-org/GLM-5.3"). */
	slug: str(),
	/** Slug's organization part (e.g. "zai-org"), or "". */
	family: str(),
	/** Provider one-line description (live from /openai/v1/models, or ""), used as research for the recommendation. */
	description: str(),
	/** Beta model on Synthetic's pricing page. */
	beta: bool(),
	/** Other ids that route to this same model (e.g. "syn:large:text"). */
	aliases: arr(str()),
	contextWindow: num(),
	maxOutput: num(),
	/** Go plan monthly token allowance (tokens), or null when the model is not in the Go reference. */
	goTokensPerMonth: nullable(num()),
	/** Go plan API-dollar value of that allowance (USD/month), or null. */
	goApiUsdPerMonth: nullable(num()),
	/** Usage-based USD per 1M tokens (live from /openai/v1/models). */
	inputPerM: num(),
	outputPerM: num(),
	cacheReadPerM: nullable(num()),
	cacheWritePerM: nullable(num()),
	/** Subscription-discounted USD per 1M tokens (the plan is deducted at this rate), or null when unknown. */
	subInputPerM: nullable(num()),
	subOutputPerM: nullable(num()),
	subCacheReadPerM: nullable(num()),
	/** Local Pi usage in the last 30 days: tokens billed and assistant responses. */
	piMonthTokens: num(),
	piMonthRequests: int(),
	/** Local Pi usage-based USD value in the last 30 days. */
	piMonthUsd: num(),
	/** Local Pi assistant responses on this model in the last 5 hours. */
	pi5hRequests: int(),
	/** Local Pi tokens billed on this model in the last 7 days. */
	pi7dTokens: num(),
	/** Local Pi usage-based USD value on this model in the last 7 days. */
	pi7dUsd: num(),
	/** Local Pi assistant responses on this model in the last 7 days. */
	pi7dRequests: int(),
	/** Non-archived Pi conversations currently set to this model (or an alias). */
	activeSessions: int(),
	/** Last activity timestamp (epoch ms) among Pi conversations using it, or 0. */
	lastActivityMs: num(),
});
export type SyntheticModelInfo = Static<typeof SyntheticModelInfoSchema>;

export const SyntheticInfoSchema = obj({
	/** Whether a Synthetic API key was found on this machine (models.json / auth.json / SYNTHETIC_API_KEY). */
	configured: bool(),
	/** Whether the latest quotas fetch succeeded. */
	ok: bool(),
	/** Plan label inferred from the quota response ("Go subscription", "Subscription", "Pay-as-you-go"). */
	plan: str(),
	/** Live quota windows from api.synthetic.new/v2/quotas. */
	windows: arr(SyntheticWindowSchema),
	/** Per-model Go plan allowance, rates and local Pi usage. */
	models: arr(SyntheticModelInfoSchema),
	/** Recent local Pi usage on Synthetic (last 7 days by day + 7d/24h totals). */
	recent: RecentUsageSchema,
	/** True when the model list came live from /openai/v1/models rather than the built-in reference. */
	modelsLive: bool(),
	/** Non-fatal note when per-model data or local usage estimates were degraded. */
	limitsNote: str(),
	checkedAt: str(),
	durationMs: num(),
	error: str(),
});
export type SyntheticInfo = Static<typeof SyntheticInfoSchema>;

/** CPU load, per-core split and run queue from /proc/stat, /proc/loadavg and /proc/cpuinfo. */
export const HostCpuSchema = obj({
	model: str(),
	cores: int(),
	/** Overall CPU busy percent since the previous sample (0–100). */
	usagePercent: num(),
	userPercent: num(),
	systemPercent: num(),
	iowaitPercent: num(),
	/** Busy percent per core since the previous sample. */
	perCore: arr(num()),
	load1: num(),
	load5: num(),
	load15: num(),
	/** Runnable processes and total user processes at sample time. */
	procsRunning: int(),
	procsTotal: int(),
	uptimeSec: num(),
});

/** Memory and swap from /proc/meminfo. */
export const HostMemorySchema = obj({
	totalBytes: num(),
	/** Total minus available (the amount actually in use). */
	usedBytes: num(),
	availableBytes: num(),
	freeBytes: num(),
	buffersBytes: num(),
	cachedBytes: num(),
	swapTotalBytes: num(),
	swapFreeBytes: num(),
	usedPercent: num(),
});

/** One real filesystem from /proc/mounts with usage from statfs. */
export const HostDiskSchema = obj({
	mount: str(),
	device: str(),
	fsType: str(),
	totalBytes: num(),
	usedBytes: num(),
	availableBytes: num(),
	usedPercent: num(),
});

/** One network interface from /proc/net/dev: totals and the rate since the previous sample. */
export const HostInterfaceSchema = obj({
	name: str(),
	rxBytes: num(),
	txBytes: num(),
	rxPackets: num(),
	txPackets: num(),
	rxRateBps: num(),
	txRateBps: num(),
});

export const HostNetworkSchema = obj({
	/** Every interface except loopback, busiest first. */
	interfaces: arr(HostInterfaceSchema),
	rxRateBps: num(),
	txRateBps: num(),
	rxBytes: num(),
	txBytes: num(),
});

/** One process (top CPU / top memory), read from /proc/<pid>. */
export const HostProcessSchema = obj({
	pid: int(),
	/** Kernel process name (comm). */
	name: str(),
	/** Friendly label, e.g. "Pi Roam server", "Pi worker · <session title>", "python3 server.py". */
	label: str(),
	/** Redacted command line (secrets masked). */
	command: str(),
	cpuPercent: num(),
	memBytes: num(),
	memPercent: num(),
	/** "pi-server", "pi-worker" or "app". */
	kind: str(),
});

export const HostProcessesSchema = obj({
	topCpu: arr(HostProcessSchema),
	topMem: arr(HostProcessSchema),
	/** User processes seen (kernel threads excluded). */
	total: int(),
});

/** One Pi Roam session agent (from the server store, joined with its live worker process). */
export const HostAgentSchema = obj({
	agentThing: str(),
	session: str(),
	/** Session title (the conversation's opening message, as named in the workspace list). */
	title: str(),
	/** Project the session works in (parent workspace name), or "". */
	project: str(),
	folder: str(),
	provider: str(),
	model: str(),
	/** "busy", "idle" (worker loaded, waiting), "failed", "stopped" or "offline". */
	status: str(),
	/** What a busy agent is doing now: "thinking", "tools: codemode", "failed: …", or "". */
	activity: str(),
	/** Rounds in the current turn (busy agents). */
	rounds: int(),
	/** Epoch ms the current busy turn started, or 0. */
	busySinceMs: num(),
	/** Messages queued for the agent. */
	pending: int(),
	/** Loaded subagent conversations and how many are busy now. */
	subagents: int(),
	busyConversations: int(),
	lastActivityMs: num(),
	/** True when a worker process is loaded for this session. */
	running: bool(),
	workerPid: nullable(int()),
	workerMemBytes: nullable(num()),
	workerCpuPercent: nullable(num()),
});

export const HostAgentCountsSchema = obj({
	busy: int(),
	idle: int(),
	offline: int(),
	failed: int(),
	archived: int(),
});

/** One point of the in-memory history kept by the server (one per refresh, newest last). */
export const HostHistoryPointSchema = obj({
	atMs: num(),
	cpuPercent: num(),
	memPercent: num(),
	rxBps: num(),
	txBps: num(),
});

/** Live host health: CPU, memory, disks, network, top apps and Pi Roam agents, all read-only from /proc. */
export const HostInfoSchema = obj({
	/** False when the host could not be read (e.g. no /proc). */
	ok: bool(),
	error: str(),
	hostname: str(),
	osName: str(),
	kernel: str(),
	arch: str(),
	uptimeSec: num(),
	bootedAtMs: num(),
	cpu: HostCpuSchema,
	memory: HostMemorySchema,
	disks: arr(HostDiskSchema),
	network: HostNetworkSchema,
	processes: HostProcessesSchema,
	agents: arr(HostAgentSchema),
	agentCounts: HostAgentCountsSchema,
	history: arr(HostHistoryPointSchema),
	/** Time span covered by `history` (ms). */
	historyWindowMs: num(),
	sampledAt: str(),
});

export type HostCpu = Static<typeof HostCpuSchema>;
export type HostMemory = Static<typeof HostMemorySchema>;
export type HostDisk = Static<typeof HostDiskSchema>;
export type HostInterface = Static<typeof HostInterfaceSchema>;
export type HostNetwork = Static<typeof HostNetworkSchema>;
export type HostProcess = Static<typeof HostProcessSchema>;
export type HostProcesses = Static<typeof HostProcessesSchema>;
export type HostAgent = Static<typeof HostAgentSchema>;
export type HostAgentCounts = Static<typeof HostAgentCountsSchema>;
export type HostHistoryPoint = Static<typeof HostHistoryPointSchema>;
export type HostInfo = Static<typeof HostInfoSchema>;

export const DashboardSnapshotSchema = obj({
	loaded: bool(),
	fetchedAt: str(),
	fetchedMs: num(),
	host: str(),
	log: LogInfoSchema,
	openCodeGo: OpenCodeGoInfoSchema,
	synthetic: SyntheticInfoSchema,
	hostInfo: HostInfoSchema,
});

export type UpdateRun = Static<typeof UpdateRunSchema>;
export type LogInfo = Static<typeof LogInfoSchema>;
export type DashboardSnapshot = Static<typeof DashboardSnapshotSchema>;

/** The live read-only dashboard object; owners hold it and call `refresh` to re-read now. */
export const UpdateDashboard = updateDashboardPlugin.remote("status", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	// Any signed-in person holds the read-only dashboard snapshot; server.ts admits `person` principals only.
	admission: obj({}),
	state: { snapshot: DashboardSnapshotSchema },
	methods: {
		/** Re-reads the update log and both providers' usage/model APIs, read-only. */
		refresh: method(obj({}), DashboardSnapshotSchema),
	},
});

/** App id of the dashboard (`ops.update-dashboard.dashboard`), opened at `/?app=ops.update-dashboard.dashboard`. */
export const DashboardApp = updateDashboardPlugin.app("dashboard");

/**
 * A content item people can put in a project (it shows in the left panel's things list and opens the same live
 * dashboard view). Holds no state of its own: its view reads the shared `UpdateDashboard` remote above.
 */
export const DashboardItemKind = updateDashboardPlugin.thing("monitor", {
	version: 1,
	make: { atLeast: editor },
	input: obj({}),
	ticks: {
		read: { label: messages.message("tickRead"), gives: [], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read"], atLeast: editor },
	},
});

/** View id of a `DashboardItemKind` item's dashboard view. */
export const DashboardItemView = updateDashboardPlugin.view("monitor");

export type MonitorId = IdOf<typeof DashboardItemKind>;
export const MonitorId = str<MonitorId>();

/** Owner-only viewer allowlist tools (`admit: admitOwner` on the server). */
export const OwnerTools = updateDashboardPlugin.remote("owner-tools", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { viewers: arr(PersonId) },
	methods: {
		setViewer: method(obj({ person: PersonId, allowed: bool() }), obj({})),
		listPeople: method(obj({}), arr(obj({ person: PersonId, name: str(), allowed: bool() }))),
	},
});
