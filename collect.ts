// Server-only read-only collector: reads `/home/pi_agent/pi-update.log`, OpenCode Go's usage/model APIs (using the
// `opencode-go` provider's key) and Synthetic's quota/model APIs (using the Synthetic provider's key from Pi's
// models.json or auth.json), and samples host health (CPU, memory, disks, network, top apps, agents) from /proc and
// Pi's read-only store. Runs no commands, never uses sudo and never writes anything.

import { createDecipheriv, createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { open, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
	DashboardSnapshot,
	GoModelInfo,
	GoUsageWindow,
	LogInfo,
	OpenCodeGoInfo,
	RecentUsage,
	SyntheticInfo,
	SyntheticModelInfo,
} from "./contract.ts";
import { type GoLocalModelStats, monthlyWindowStartMs, parseOpenCodeGoModels, referenceGoModels } from "./go-models.ts";
import { collectHost, emptyHostInfo, type HostCollectOptions } from "./host.ts";
import { parseOpenCodeGoUsage, parseUpdateRuns } from "./parse.ts";
import {
	parseSyntheticModels,
	parseSyntheticQuotas,
	referenceSyntheticModels,
	type SyntheticLocalModelStats,
	syntheticModelIds,
} from "./synthetic-models.ts";

export const UPDATE_LOG_PATH = "/home/pi_agent/pi-update.log";
export const PI_AGENT_HOME = "/home/pi_agent";

const MAX_LOG_BYTES = 512 * 1024;

const DAY_MS = 24 * 3600 * 1000;
const RECENT_DAYS = 7;

type UsageBucket = { usd: number; requests: number; tokens: number };

function roundUsd(n: number): number {
	return Math.round(n * 1_000_000) / 1_000_000;
}

/** Start (UTC midnight) of the oldest of the last 7 UTC days counted as "recent". */
function recentWindowStartMs(nowMs: number): number {
	return Math.floor(nowMs / DAY_MS) * DAY_MS - (RECENT_DAYS - 1) * DAY_MS;
}

/** Empty recent usage (no days); used when a provider is unconfigured or its fetch failed. */
export function emptyRecentUsage(): RecentUsage {
	return {
		days: [],
		usd7d: 0,
		requests7d: 0,
		tokens7d: 0,
		usd24h: 0,
		requests24h: 0,
		tokens24h: 0,
	};
}

/**
 * Collects last-7-UTC-days local usage day by day plus rolling 24-hour totals, so recommendations can show how
 * much was used recently and project burn rates.
 */
class RecentUsageTracker {
	private readonly dayBuckets = new Map<string, UsageBucket>();
	private readonly last24h: UsageBucket = { usd: 0, requests: 0, tokens: 0 };
	private readonly startMs: number;
	private readonly floor24hMs: number;
	private readonly nowMs: number;

	constructor(nowMs: number) {
		this.nowMs = nowMs;
		this.startMs = recentWindowStartMs(nowMs);
		this.floor24hMs = nowMs - DAY_MS;
	}

	add(ts: number, usd: number, tokens: number): void {
		if (ts >= this.startMs) {
			const date = new Date(ts).toISOString().slice(0, 10);
			let b = this.dayBuckets.get(date);
			if (b === undefined) {
				b = { usd: 0, requests: 0, tokens: 0 };
				this.dayBuckets.set(date, b);
			}
			b.usd += usd;
			b.requests += 1;
			b.tokens += tokens;
		}
		if (ts >= this.floor24hMs) {
			this.last24h.usd += usd;
			this.last24h.requests += 1;
			this.last24h.tokens += tokens;
		}
	}

	finish(): RecentUsage {
		const base = Math.floor(this.nowMs / DAY_MS) * DAY_MS;
		const days = [];
		let usd7d = 0;
		let requests7d = 0;
		let tokens7d = 0;
		for (let i = RECENT_DAYS - 1; i >= 0; i--) {
			const date = new Date(base - i * DAY_MS).toISOString().slice(0, 10);
			const b = this.dayBuckets.get(date);
			const usd = roundUsd(b?.usd ?? 0);
			const requests = b?.requests ?? 0;
			const tokens = Math.round(b?.tokens ?? 0);
			days.push({ date, usd, requests, tokens });
			usd7d += usd;
			requests7d += requests;
			tokens7d += tokens;
		}
		return {
			days,
			usd7d: roundUsd(usd7d),
			requests7d,
			tokens7d,
			usd24h: roundUsd(this.last24h.usd),
			requests24h: this.last24h.requests,
			tokens24h: Math.round(this.last24h.tokens),
		};
	}
}

/** Token count of one assistant response's usage block (totalTokens or input + output + cache). */
function usageTokens(usage: unknown): number {
	if (usage === null || typeof usage !== "object") return 0;
	const u = usage as {
		input?: unknown;
		output?: unknown;
		cacheRead?: unknown;
		cacheWrite?: unknown;
		totalTokens?: unknown;
	};
	if (typeof u.totalTokens === "number" && Number.isFinite(u.totalTokens) && u.totalTokens > 0) {
		return u.totalTokens;
	}
	const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
	return count(u.input) + count(u.output) + count(u.cacheRead) + count(u.cacheWrite);
}

async function collectLog(logPath: string = UPDATE_LOG_PATH): Promise<LogInfo> {
	const emptyParsed = { runs: [], lineCount: 0 };
	try {
		const info = await stat(logPath);
		const size = info.size;
		let raw: string;
		let truncated = false;
		if (size > MAX_LOG_BYTES) {
			const handle = await open(logPath, "r");
			try {
				const buffer = Buffer.alloc(MAX_LOG_BYTES);
				const { bytesRead } = await handle.read(buffer, 0, MAX_LOG_BYTES, size - MAX_LOG_BYTES);
				const text = buffer.toString("utf8", 0, bytesRead);
				const firstNewline = text.indexOf("\n");
				raw = firstNewline === -1 ? text : text.slice(firstNewline + 1);
				truncated = true;
			} finally {
				await handle.close();
			}
		} else {
			raw = await readFile(logPath, "utf8");
		}
		const parsed = parseUpdateRuns(raw);
		return {
			path: logPath,
			exists: true,
			mtimeIso: info.mtime.toISOString(),
			mtimeMs: info.mtimeMs,
			sizeBytes: size,
			lineCount: parsed.lineCount,
			raw,
			truncated,
			runs: parsed.runs,
			note: truncated ? "Showing the last 512 KiB of a larger log file." : "",
		};
	} catch (err) {
		const code = (err as { code?: string }).code;
		return {
			path: logPath,
			exists: false,
			mtimeIso: "",
			mtimeMs: null,
			sizeBytes: null,
			lineCount: emptyParsed.lineCount,
			raw: "",
			truncated: false,
			runs: [],
			note:
				code === "ENOENT"
					? "Log file does not exist yet — it will appear after the first update run writes to it."
					: `Could not read log: ${err instanceof Error ? err.message : String(err)}`,
		};
	}
}

export const OPENCODE_GO_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
export const OPENCODE_GO_MODELS_URL = "https://opencode.ai/zen/go/v1/models";
const OPENCODE_GO_TIMEOUT_MS = 10_000;

export type OpenCodeGoCollectOptions = {
	/** Opens a Pi Roam secret by its owner thing id and opaque token (defaults to read-only local vault decryption). */
	readSecret?: (thing: string, token: string) => Promise<Uint8Array> | Uint8Array;
	fetchImpl?: typeof fetch;
	env?: NodeJS.ProcessEnv;
	/** Explicit `store.sqlite` paths to search (defaults to this machine's Pi data directories). */
	storePaths?: string[];
	/** Explicit worker `store.sqlite` paths for local per-model spend estimates (defaults to local Pi workers). */
	workerStorePaths?: string[];
};

/** Sums read-only Pi session transcripts and conversation settings for per-model spend and active-model counts. */
export function collectGoLocalModelStats(args: {
	providerId: string;
	conversationStorePaths: string[];
	workerStorePaths: string[];
	monthlyStartMs: number | null;
	nowMs: number;
}): { stats: Map<string, GoLocalModelStats>; recent: RecentUsage; warning: string } {
	const { providerId, monthlyStartMs, nowMs } = args;
	const fiveHoursAgo = nowMs - 5 * 3600 * 1000;
	const monthFloor = monthlyStartMs ?? nowMs - 30 * 24 * 3600 * 1000;
	const sevenDayFloor = recentWindowStartMs(nowMs);
	const tracker = new RecentUsageTracker(nowMs);
	const stats = new Map<string, GoLocalModelStats>();
	const entryOf = (id: string): GoLocalModelStats => {
		let s = stats.get(id);
		if (s === undefined) {
			s = {
				monthSpendUsd: 0,
				spend5hUsd: 0,
				monthRequests: 0,
				spend7dUsd: 0,
				requests7d: 0,
				activeSessions: 0,
				lastActivityMs: 0,
			};
			stats.set(id, s);
		}
		return s;
	};
	const isGoProvider = (p: unknown): boolean =>
		typeof p === "string" && (p === "opencode-go" || (providerId !== "" && p === providerId));

	let failedWorkerDbs = 0;
	for (const file of args.workerStorePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const rows = db
				.prepare(
					`SELECT "record" FROM "pi.harness.durable:entries" WHERE "record" LIKE '%"kind":"pi.assistant"%' AND "record" LIKE '%"usage"%'`,
				)
				.all() as { record: unknown }[];
			for (const row of rows) {
				let parsed: unknown;
				try {
					parsed = JSON.parse(String(row.record));
				} catch {
					continue;
				}
				const list = (parsed as { model?: unknown })?.model;
				const msgs = Array.isArray(list) ? list : [list];
				for (const raw of msgs) {
					if (raw === null || typeof raw !== "object") continue;
					const m = raw as {
						provider?: unknown;
						model?: unknown;
						timestamp?: unknown;
						usage?: { cost?: { total?: unknown } };
					};
					if (!isGoProvider(m.provider) || typeof m.model !== "string" || m.model === "") continue;
					const ts = typeof m.timestamp === "number" && Number.isFinite(m.timestamp) ? m.timestamp : 0;
					if (ts <= 0 || ts < monthFloor) continue;
					const cost = m.usage?.cost?.total;
					const usd = typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : 0;
					const tokens = usageTokens(m.usage);
					const s = entryOf(m.model);
					s.monthSpendUsd += usd;
					s.monthRequests += 1;
					if (ts >= fiveHoursAgo) s.spend5hUsd += usd;
					if (ts >= sevenDayFloor) {
						s.spend7dUsd += usd;
						s.requests7d += 1;
					}
					tracker.add(ts, usd, tokens);
				}
			}
		} catch {
			failedWorkerDbs += 1;
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}

	for (const file of args.conversationStorePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const rows = db
				.prepare(
					`SELECT "model", "lastActivityAt" FROM "pi.sessions.store:pi.sessions.conversations" WHERE "archived" = 0`,
				)
				.all() as { model: unknown; lastActivityAt: unknown }[];
			for (const row of rows) {
				try {
					const m = JSON.parse(String(row.model)) as { provider?: unknown; model?: unknown } | null;
					if (m === null || !isGoProvider(m.provider) || typeof m.model !== "string" || m.model === "") continue;
					const s = entryOf(m.model);
					s.activeSessions += 1;
					const act =
						typeof row.lastActivityAt === "number" && Number.isFinite(row.lastActivityAt)
							? row.lastActivityAt
							: 0;
					if (act > s.lastActivityMs) s.lastActivityMs = act;
				} catch {
					// Non-JSON model cell.
				}
			}
		} catch {
			// Conversations table absent on synthetic test DBs.
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}

	return {
		stats,
		recent: tracker.finish(),
		warning:
			failedWorkerDbs > 0
				? `${failedWorkerDbs} Pi worker database(s) could not be read for local spend estimates.`
				: "",
	};
}

function candidateWorkerStorePaths(options: OpenCodeGoCollectOptions, env: NodeJS.ProcessEnv): string[] {
	if (options.workerStorePaths !== undefined) return options.workerStorePaths;
	// Explicit test storePaths never implicitly scan real worker folders.
	if (options.storePaths !== undefined) return [];
	const pisRoot = path.join(PI_AGENT_HOME, ".local", "share", "pi", "pis");
	const roots: string[] = [];
	if (env.PI_ROAM_DATA_DIR) roots.push(path.dirname(env.PI_ROAM_DATA_DIR));
	roots.push(pisRoot);
	const out = new Set<string>();
	for (const root of roots) {
		try {
			for (const entry of readdirSync(root, { withFileTypes: true })) {
				if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
				const workersDir = path.join(root, entry.name, "workers");
				try {
					for (const w of readdirSync(workersDir, { withFileTypes: true })) {
						if (!w.isDirectory()) continue;
						const f = path.join(workersDir, w.name, "store.sqlite");
						if (existsSync(f)) out.add(f);
					}
				} catch {
					// Pi has no workers folder.
				}
			}
		} catch {
			// Root not readable.
		}
	}
	return [...out];
}

type ProviderKeyRow = { provider: string; token: string; keyFrom: string; keyValue: string; storeFile: string };

const PROVIDER_TABLE = "pi.providers.model-providers:pi.providers.model-providers";
const SECRETS_TABLE = "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values";
const KEY_FILE_HEADER = Buffer.from([0x50, 0x34, 0x53, 0x4b, 0x01]); // P4SK, version 1

/**
 * Read-only decryption of one Pi Roam at-rest secret from the same `store.sqlite` it came from, using Pi Roam's file
 * vault key file (`<parent>/.<dataDir>.secrets-key-<sha256(vault)>/key`). Nothing is ever written or sent anywhere but
 * the provider's own usage endpoint.
 */
function defaultReadSecret(storeFile: string) {
	return (thing: string, token: string): Uint8Array => {
		const dataDir = path.dirname(path.dirname(storeFile));
		const db = new DatabaseSync(storeFile, { readOnly: true });
		let row: Record<string, unknown> | undefined;
		try {
			row = db
				.prepare(
					`SELECT "token", "thing", "vault", "nonce", "ciphertext", "tag" FROM "${SECRETS_TABLE}" WHERE "token" = ?`,
				)
				.get(token) as Record<string, unknown> | undefined;
		} finally {
			db.close();
		}
		if (row === undefined || row.thing !== thing || typeof row.vault !== "string") {
			throw new Error("OpenCode Go credential secret row was not found");
		}
		const scope = createHash("sha256").update(row.vault).digest("hex");
		const keyPath = path.join(path.dirname(dataDir), `.${path.basename(dataDir)}.secrets-key-${scope}`, "key");
		const keyFile = readFileSync(keyPath);
		let key: Buffer | undefined;
		try {
			if (
				keyFile.length !== KEY_FILE_HEADER.length + 32 ||
				!keyFile.subarray(0, KEY_FILE_HEADER.length).equals(KEY_FILE_HEADER)
			) {
				throw new Error("Vault key file has an unexpected format");
			}
			key = keyFile.subarray(KEY_FILE_HEADER.length);
			const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(String(row.nonce), "base64"), {
				authTagLength: 16,
			});
			const aad = Buffer.from(JSON.stringify(["pi.secrets.v1", row.token, row.thing, row.vault]), "utf8");
			decipher.setAAD(aad);
			decipher.setAuthTag(Buffer.from(String(row.tag), "base64"));
			return Buffer.concat([decipher.update(Buffer.from(String(row.ciphertext), "base64")), decipher.final()]);
		} finally {
			keyFile.fill(0);
			key?.fill(0);
		}
	};
}

function candidateStorePaths(explicit: string[] | undefined, env: NodeJS.ProcessEnv): string[] {
	if (explicit !== undefined) return explicit;
	const found: string[] = [];
	if (env.PI_ROAM_DATA_DIR) found.push(path.join(env.PI_ROAM_DATA_DIR, "server", "store.sqlite"));
	const pisDir = path.join(PI_AGENT_HOME, ".local", "share", "pi", "pis");
	try {
		for (const entry of readdirSync(pisDir, { withFileTypes: true })) {
			if (entry.isDirectory() && !entry.name.startsWith(".")) {
				found.push(path.join(pisDir, entry.name, "server", "store.sqlite"));
			}
		}
	} catch {
		// No pis directory: fall through to the default Pi name below.
	}
	found.push(path.join(pisDir, "default", "server", "store.sqlite"));
	return [...new Set(found)].filter((file) => existsSync(file));
}

function findOpenCodeGoRow(storePaths: string[]): ProviderKeyRow | undefined {
	for (const file of storePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const row = db
				.prepare(
					`SELECT "provider", "token", "keyFrom", "keyValue" FROM "${PROVIDER_TABLE}" WHERE "providerType" = 'opencode-go' LIMIT 1`,
				)
				.get() as Record<string, unknown> | undefined;
			if (row !== undefined && typeof row.provider === "string") {
				return {
					provider: row.provider,
					token: typeof row.token === "string" ? row.token : "",
					keyFrom: typeof row.keyFrom === "string" ? row.keyFrom : "secret",
					keyValue: typeof row.keyValue === "string" ? row.keyValue : "",
					storeFile: file,
				};
			}
		} catch {
			// Another Pi's database or schema not migrated yet: try the next candidate.
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}
	return undefined;
}

/** Resolves a plain key value template (`$NAME`, `${NAME}`, `$$`) against `env`; `!command` returns "" here. */
export function resolveKeyTemplate(text: string, env: NodeJS.ProcessEnv): string {
	if (text.startsWith("!")) return "";
	return text.replace(/\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_m, braced, plain) => {
		if (braced !== undefined) return env[braced] ?? "";
		if (plain !== undefined) return env[plain] ?? "";
		return "$";
	});
}

function blankGoWindow(): GoUsageWindow {
	return { status: "unknown", percent: 0, resetsAt: "" };
}

function redactSecrets(text: string, secrets: readonly string[]): string {
	let out = text;
	for (const s of secrets) {
		if (s !== "") out = out.split(s).join("<redacted>");
	}
	return out;
}

/**
 * Reads OpenCode Go allowance usage (`/zen/go/v1/usage`) using the `opencode-go` model provider's key held by
 * Pi Roam's Secrets store (or `OPENCODE_API_KEY` / a `$VAR` key value). The key is never written to the snapshot.
 */
export async function collectOpenCodeGo(options: OpenCodeGoCollectOptions = {}): Promise<OpenCodeGoInfo> {
	const started = Date.now();
	const env = options.env ?? process.env;
	const fetchImpl = options.fetchImpl ?? fetch;
	let configured = false;
	let apiKey = "";
	let providerId = "";
	let storePathsUsed: string[] = [];
	const localSnapshotBits = (monthlyStartMs: number | null, nowMs: number) => {
		const local = collectGoLocalModelStats({
			providerId,
			conversationStorePaths: storePathsUsed,
			workerStorePaths: candidateWorkerStorePaths(options, env),
			monthlyStartMs,
			nowMs,
		});
		return local;
	};
	const fail = (error: string): OpenCodeGoInfo => {
		const nowMs = Date.now();
		const local = configured
			? localSnapshotBits(null, nowMs)
			: { stats: undefined, recent: emptyRecentUsage(), warning: "" };
		return {
			configured,
			ok: false,
			rolling: blankGoWindow(),
			weekly: blankGoWindow(),
			monthly: blankGoWindow(),
			monthlyStartMs: null,
			models: referenceGoModels(nowMs, local.stats),
			recent: local.recent,
			modelsLive: false,
			limitsNote: local.warning,
			checkedAt: new Date().toISOString(),
			durationMs: Date.now() - started,
			error: redactSecrets(error, [apiKey]),
		};
	};

	let orgId = "";
	try {
		const paths = candidateStorePaths(options.storePaths, env);
		storePathsUsed = paths;
		const row = findOpenCodeGoRow(paths);
		if (row !== undefined) {
			providerId = row.provider;
			if (row.keyFrom === "secret" && row.token !== "") {
				const readSecret = options.readSecret ?? defaultReadSecret(row.storeFile);
				const bytes = await readSecret(row.provider, row.token);
				try {
					const credential = JSON.parse(Buffer.from(bytes).toString("utf8")) as {
						key?: unknown;
						access?: unknown;
						metadata?: { orgID?: unknown };
					};
					if (typeof credential.key === "string" && credential.key !== "") apiKey = credential.key;
					else if (typeof credential.access === "string") apiKey = credential.access;
					if (typeof credential.metadata?.orgID === "string") orgId = credential.metadata.orgID;
				} finally {
					bytes.fill(0);
				}
			} else if (row.keyFrom === "config-value" && row.keyValue !== "") {
				apiKey = resolveKeyTemplate(row.keyValue, env).trim();
			}
		}
		if (apiKey === "" && typeof env.OPENCODE_API_KEY === "string") {
			apiKey = env.OPENCODE_API_KEY.trim();
		}
		if (apiKey === "") {
			configured = false;
			return {
				configured: false,
				ok: false,
				rolling: blankGoWindow(),
				weekly: blankGoWindow(),
				monthly: blankGoWindow(),
				monthlyStartMs: null,
				models: referenceGoModels(Date.now()),
				recent: emptyRecentUsage(),
				modelsLive: false,
				limitsNote: "",
				checkedAt: new Date().toISOString(),
				durationMs: Date.now() - started,
				error: "",
			};
		}
		configured = true;

		const headers: Record<string, string> = {
			Authorization: `Bearer ${apiKey}`,
			Accept: "application/json",
		};
		if (orgId !== "") headers["x-opencode-org-id"] = orgId;
		const signal = AbortSignal.timeout(OPENCODE_GO_TIMEOUT_MS);
		const [response, modelsResponse] = await Promise.all([
			fetchImpl(OPENCODE_GO_USAGE_URL, { headers, signal }),
			fetchImpl(OPENCODE_GO_MODELS_URL, { headers, signal }).catch(() => null),
		]);
		const bodyText = await response.text();
		if (!response.ok) {
			let detail = "";
			try {
				const parsed = JSON.parse(bodyText) as {
					message?: unknown;
					error?: { message?: unknown } | string;
				};
				if (typeof parsed.error === "object" && typeof parsed.error?.message === "string") {
					detail = parsed.error.message;
				} else if (typeof parsed.error === "string") {
					detail = parsed.error;
				} else if (typeof parsed.message === "string") {
					detail = parsed.message;
				}
			} catch {
				// Non-JSON error body: report the HTTP status only.
			}
			detail = detail.slice(0, 200).trim();
			return fail(`OpenCode Go usage request failed (HTTP ${response.status})${detail !== "" ? `: ${detail}` : ""}`);
		}
		const windows = parseOpenCodeGoUsage(JSON.parse(bodyText));
		const nowMs = Date.now();
		const monthStartMs = monthlyWindowStartMs(windows.monthly.resetsAt);
		const local = localSnapshotBits(monthStartMs, nowMs);
		let models: GoModelInfo[];
		let modelsLive = false;
		let limitsNote = local.warning;
		try {
			if (modelsResponse === null || !modelsResponse.ok) {
				throw new Error(`HTTP ${modelsResponse?.status ?? 0}`);
			}
			models = parseOpenCodeGoModels(await modelsResponse.json(), nowMs, local.stats);
			if (models.length === 0) throw new Error("empty chat model list");
			modelsLive = true;
		} catch {
			models = referenceGoModels(nowMs, local.stats);
			limitsNote =
				(limitsNote !== "" ? `${limitsNote} ` : "") +
				"Showing built-in reference limits/rates because the live OpenCode model catalog could not be loaded.";
		}
		return {
			configured: true,
			ok: true,
			...windows,
			monthlyStartMs: monthStartMs,
			models,
			recent: local.recent,
			modelsLive,
			limitsNote,
			checkedAt: new Date().toISOString(),
			durationMs: Date.now() - started,
			error: "",
		};
	} catch (err) {
		const reason =
			err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
				? "Timed out fetching OpenCode Go usage"
				: err instanceof Error
					? err.message
					: String(err);
		return fail(reason);
	}
}

export const SYNTHETIC_QUOTAS_URL = "https://api.synthetic.new/v2/quotas";
export const SYNTHETIC_MODELS_URL = "https://api.synthetic.new/openai/v1/models";
const SYNTHETIC_TIMEOUT_MS = 10_000;
const THIRTY_DAYS_MS = 30 * 24 * 3600 * 1000;

export type SyntheticCollectOptions = {
	fetchImpl?: typeof fetch;
	env?: NodeJS.ProcessEnv;
	/** Explicit JSONC models.json files to look in for a Synthetic key (defaults to this machine's Pi config). */
	modelsJsonPaths?: string[];
	/** Explicit Pi CLI auth.json files to look in for a Synthetic key. */
	authJsonPaths?: string[];
	/** Explicit `store.sqlite` paths to search for provider things (defaults to this machine's Pi data dirs). */
	storePaths?: string[];
	/** Explicit worker `store.sqlite` paths for local usage estimates. */
	workerStorePaths?: string[];
};

/** Strips `//`, `/* … *​/` comments and trailing commas from a JSONC file (Pi reads models.json with comments). */
export function parseJsonc(text: string): unknown {
	let out = "";
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i] as string;
		if (inString) {
			out += ch;
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === '"') inString = false;
			continue;
		}
		if (ch === '"') {
			inString = true;
			out += ch;
			continue;
		}
		if (ch === "/" && text[i + 1] === "/") {
			while (i < text.length && text[i] !== "\n") i++;
			out += "\n";
			continue;
		}
		if (ch === "/" && text[i + 1] === "*") {
			i += 2;
			while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
			i++;
			continue;
		}
		out += ch;
	}
	// Trailing commas before a closing brace or bracket.
	const noTrailing = out.replace(/,(\s*[}\]])/g, "$1");
	try {
		return JSON.parse(noTrailing);
	} catch {
		return undefined;
	}
}

function candidateModelsJsonPaths(explicit: string[] | undefined, env: NodeJS.ProcessEnv): string[] {
	if (explicit !== undefined) return explicit;
	const found: string[] = [];
	const configRoot = env.PI_CONFIG_DIR ?? path.join(PI_AGENT_HOME, ".config", "pi");
	try {
		for (const entry of readdirSync(path.join(configRoot, "server"), { withFileTypes: true })) {
			if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
			const file = path.join(configRoot, "server", entry.name, "models.json");
			if (existsSync(file)) found.push(file);
		}
	} catch {
		// No Pi server config folder.
	}
	return found;
}

function candidateAuthJsonPaths(explicit: string[] | undefined, env: NodeJS.ProcessEnv): string[] {
	if (explicit !== undefined) return explicit;
	if (env.PI_CODING_AGENT_DIR) return [path.join(env.PI_CODING_AGENT_DIR, "auth.json")];
	return [path.join(PI_AGENT_HOME, ".pi", "agent", "auth.json")];
}

/**
 * Looks for a Synthetic API key, read-only: Pi Roam's models.json `providers` entry for Synthetic (`apiKey`, plain
 * or `$VAR`), then Pi's auth.json `synthetic.key`, then `SYNTHETIC_API_KEY`. Never logged or put in the snapshot.
 */
export function findSyntheticApiKey(
	options: { modelsJsonPaths?: string[]; authJsonPaths?: string[]; env?: NodeJS.ProcessEnv } = {},
): string {
	const env = options.env ?? process.env;
	for (const file of candidateModelsJsonPaths(options.modelsJsonPaths, env)) {
		try {
			const parsed = parseJsonc(readFileSync(file, "utf8")) as
				| { providers?: Record<string, { baseUrl?: unknown; apiKey?: unknown }> }
				| undefined;
			const providers = parsed?.providers ?? {};
			for (const [name, entry] of Object.entries(providers)) {
				const isSynthetic =
					name.toLowerCase() === "synthetic" ||
					(typeof entry?.baseUrl === "string" && entry.baseUrl.toLowerCase().includes("synthetic.new"));
				if (!isSynthetic) continue;
				if (typeof entry?.apiKey !== "string" || entry.apiKey === "") continue;
				const key = resolveKeyTemplate(entry.apiKey, env).trim();
				if (key !== "" && !entry.apiKey.startsWith("!")) return key;
			}
		} catch {
			// Unreadable or malformed file: try the next source.
		}
	}
	for (const file of candidateAuthJsonPaths(options.authJsonPaths, env)) {
		try {
			const parsed = JSON.parse(readFileSync(file, "utf8")) as { synthetic?: { key?: unknown } };
			if (typeof parsed.synthetic?.key === "string" && parsed.synthetic.key !== "") {
				return resolveKeyTemplate(parsed.synthetic.key, env).trim();
			}
		} catch {
			// Not there: try the next source.
		}
	}
	if (typeof env.SYNTHETIC_API_KEY === "string" && env.SYNTHETIC_API_KEY !== "") return env.SYNTHETIC_API_KEY.trim();
	return "";
}

/**
 * Which provider strings identify Synthetic in Pi Roam's stores: transcripts mark the native provider `synthetic`
 * and Pi Roam's compatible endpoints `compatible`; conversations store the provider thing's id for compatible
 * endpoints. Reads the store read-only to find compatible provider things named `synthetic`.
 */
export function findSyntheticProviderIds(storePaths: string[]): { conversationIds: string[]; modelIdScoped: string[] } {
	const ids = new Set<string>();
	for (const file of storePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const things = db
				.prepare(
					`SELECT "thing", "name" FROM "pi.things.store:pi.things.things" WHERE "kind" = 'pi.providers.compatible' AND lower("name") = 'synthetic' AND ("archivedAt" = 0 OR "archivedAt" IS NULL)`,
				)
				.all() as { thing?: unknown; name?: unknown }[];
			for (const row of things) if (typeof row.thing === "string" && row.thing !== "") ids.add(row.thing);
			const providers = db
				.prepare(`SELECT "provider" FROM "${PROVIDER_TABLE}" WHERE "providerType" = 'synthetic'`)
				.all() as { provider?: unknown }[];
			for (const row of providers)
				if (typeof row.provider === "string" && row.provider !== "") ids.add(row.provider);
		} catch {
			// Another Pi's database or schema not migrated yet: try the next candidate.
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}
	return { conversationIds: ["synthetic", ...ids], modelIdScoped: ["compatible", ...ids] };
}

/**
 * Sums read-only Pi session transcripts and conversation settings for local Synthetic usage: tokens billed, requests,
 * usage-based USD value (last 30 days) and active-model counts. Only message metadata is read, never transcript text.
 */
export function collectSyntheticLocalModelStats(args: {
	/** Provider strings accepted in transcripts (e.g. "synthetic", "compatible", provider thing ids). */
	transcriptProviders: string[];
	/** Model ids accepted when the transcript provider is the generic "compatible" endpoint. */
	compatibleModelIds: string[];
	/** Provider strings accepted in conversation model settings (e.g. "synthetic", provider thing ids). */
	conversationProviders: string[];
	conversationStorePaths: string[];
	workerStorePaths: string[];
	nowMs: number;
}): { stats: Map<string, SyntheticLocalModelStats>; recent: RecentUsage; warning: string } {
	const monthFloor = args.nowMs - THIRTY_DAYS_MS;
	const fiveHoursAgo = args.nowMs - 5 * 3600 * 1000;
	const sevenDayFloor = recentWindowStartMs(args.nowMs);
	const tracker = new RecentUsageTracker(args.nowMs);
	const transcriptProviders = new Set(args.transcriptProviders);
	const compatibleModelIds = new Set(args.compatibleModelIds);
	const conversationProviders = new Set(args.conversationProviders);
	const stats = new Map<string, SyntheticLocalModelStats>();
	const entryOf = (id: string): SyntheticLocalModelStats => {
		let s = stats.get(id);
		if (s === undefined) {
			s = {
				monthTokens: 0,
				monthRequests: 0,
				monthUsd: 0,
				requests5h: 0,
				tokens7d: 0,
				usd7d: 0,
				requests7d: 0,
				activeSessions: 0,
				lastActivityMs: 0,
			};
			stats.set(id, s);
		}
		return s;
	};
	const isSyntheticModel = (provider: unknown, modelId: string): boolean => {
		if (typeof provider !== "string" || provider === "" || modelId === "") return false;
		if (provider === "synthetic") return true;
		if (provider === "compatible" || transcriptProviders.has(provider)) return compatibleModelIds.has(modelId);
		return false;
	};

	let failedWorkerDbs = 0;
	for (const file of args.workerStorePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const rows = db
				.prepare(
					`SELECT "record" FROM "pi.harness.durable:entries" WHERE "record" LIKE '%"kind":"pi.assistant"%' AND "record" LIKE '%"usage"%'`,
				)
				.all() as { record: unknown }[];
			for (const row of rows) {
				let parsed: unknown;
				try {
					parsed = JSON.parse(String(row.record));
				} catch {
					continue;
				}
				const list = (parsed as { model?: unknown })?.model;
				const msgs = Array.isArray(list) ? list : [list];
				for (const raw of msgs) {
					if (raw === null || typeof raw !== "object") continue;
					const m = raw as {
						provider?: unknown;
						model?: unknown;
						timestamp?: unknown;
						usage?: {
							input?: unknown;
							output?: unknown;
							cacheRead?: unknown;
							cacheWrite?: unknown;
							totalTokens?: unknown;
							cost?: { total?: unknown };
						};
					};
					if (typeof m.model !== "string" || !isSyntheticModel(m.provider, m.model)) continue;
					const ts = typeof m.timestamp === "number" && Number.isFinite(m.timestamp) ? m.timestamp : 0;
					if (ts <= 0 || ts < monthFloor) continue;
					const tokens = usageTokens(m.usage);
					const cost = m.usage?.cost?.total;
					const usd = typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : 0;
					const s = entryOf(m.model);
					s.monthTokens += tokens;
					s.monthRequests += 1;
					s.monthUsd += usd;
					if (ts >= fiveHoursAgo) s.requests5h += 1;
					if (ts >= sevenDayFloor) {
						s.tokens7d += tokens;
						s.usd7d += usd;
						s.requests7d += 1;
					}
					tracker.add(ts, usd, tokens);
				}
			}
		} catch {
			failedWorkerDbs += 1;
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}

	for (const file of args.conversationStorePaths) {
		let db: DatabaseSync | undefined;
		try {
			db = new DatabaseSync(file, { readOnly: true });
			const rows = db
				.prepare(
					`SELECT "model", "lastActivityAt" FROM "pi.sessions.store:pi.sessions.conversations" WHERE "archived" = 0`,
				)
				.all() as { model: unknown; lastActivityAt: unknown }[];
			for (const row of rows) {
				try {
					const m = JSON.parse(String(row.model)) as { provider?: unknown; model?: unknown } | null;
					if (
						m === null ||
						typeof m.provider !== "string" ||
						typeof m.model !== "string" ||
						!conversationProviders.has(m.provider)
					)
						continue;
					const s = entryOf(m.model);
					s.activeSessions += 1;
					const act =
						typeof row.lastActivityAt === "number" && Number.isFinite(row.lastActivityAt)
							? row.lastActivityAt
							: 0;
					if (act > s.lastActivityMs) s.lastActivityMs = act;
				} catch {
					// Non-JSON model cell.
				}
			}
		} catch {
			// Conversations table absent on synthetic test DBs.
		} finally {
			try {
				db?.close();
			} catch {
				// Already closed.
			}
		}
	}

	return {
		stats,
		recent: tracker.finish(),
		warning:
			failedWorkerDbs > 0
				? `${failedWorkerDbs} Pi worker database(s) could not be read for local usage estimates.`
				: "",
	};
}

/**
 * Reads Synthetic's live quotas (`/v2/quotas`) and model catalog (`/openai/v1/models`) with the Synthetic API key
 * found on this machine, merged with the Go plan reference and local Pi usage estimates. The key never enters the
 * snapshot or any error text.
 */
export async function collectSynthetic(options: SyntheticCollectOptions = {}): Promise<SyntheticInfo> {
	const started = Date.now();
	const env = options.env ?? process.env;
	const fetchImpl = options.fetchImpl ?? fetch;
	let apiKey = "";
	const fail = (
		error: string,
		models: SyntheticModelInfo[] = referenceSyntheticModels(),
		note = "",
	): SyntheticInfo => ({
		configured: apiKey !== "",
		ok: false,
		plan: "",
		windows: [],
		models,
		recent: emptyRecentUsage(),
		modelsLive: false,
		limitsNote: note,
		checkedAt: new Date().toISOString(),
		durationMs: Date.now() - started,
		error: redactSecrets(error, [apiKey]),
	});
	try {
		apiKey = findSyntheticApiKey({
			modelsJsonPaths: options.modelsJsonPaths,
			authJsonPaths: options.authJsonPaths,
			env,
		});
		if (apiKey === "") {
			return {
				configured: false,
				ok: false,
				plan: "",
				windows: [],
				models: referenceSyntheticModels(),
				recent: emptyRecentUsage(),
				modelsLive: false,
				limitsNote: "",
				checkedAt: new Date().toISOString(),
				durationMs: Date.now() - started,
				error: "",
			};
		}

		const headers: Record<string, string> = {
			Authorization: `Bearer ${apiKey}`,
			Accept: "application/json",
		};
		const signal = AbortSignal.timeout(SYNTHETIC_TIMEOUT_MS);
		const [quotasResponse, modelsResponse] = await Promise.all([
			fetchImpl(SYNTHETIC_QUOTAS_URL, { headers, signal }),
			fetchImpl(SYNTHETIC_MODELS_URL, { headers, signal }).catch(() => null),
		]);
		const bodyText = await quotasResponse.text();
		if (!quotasResponse.ok) {
			let detail = "";
			try {
				const parsed = JSON.parse(bodyText) as { error?: unknown; message?: unknown };
				if (typeof parsed.error === "string") detail = parsed.error;
				else if (typeof parsed.message === "string") detail = parsed.message;
			} catch {
				// Non-JSON error body: report the HTTP status only.
			}
			detail = detail.slice(0, 200).trim();
			return fail(
				`Synthetic quotas request failed (HTTP ${quotasResponse.status})${detail !== "" ? `: ${detail}` : ""}`,
			);
		}
		const quota = parseSyntheticQuotas(JSON.parse(bodyText));

		let livePayload: unknown = null;
		let modelsLive = false;
		if (modelsResponse?.ok) {
			try {
				const payload: unknown = await modelsResponse.json();
				if (parseSyntheticModels(payload).length > 0) {
					livePayload = payload;
					modelsLive = true;
				}
			} catch {
				livePayload = null;
			}
		}

		// Local Pi usage: attribute transcripts to Synthetic ids (compatible endpoints are matched by model id).
		const nowMs = Date.now();
		const storePaths = candidateStorePaths(options.storePaths, env);
		const providerIds = findSyntheticProviderIds(storePaths);
		const modelIds = syntheticModelIds(modelsLive ? parseSyntheticModels(livePayload) : referenceSyntheticModels());
		const local = collectSyntheticLocalModelStats({
			transcriptProviders: ["synthetic", ...providerIds.modelIdScoped],
			compatibleModelIds: modelIds,
			conversationProviders: providerIds.conversationIds,
			conversationStorePaths: storePaths,
			workerStorePaths: candidateWorkerStorePaths(options, env),
			nowMs,
		});
		const models = modelsLive
			? parseSyntheticModels(livePayload, local.stats)
			: referenceSyntheticModels(local.stats);
		const limitsNote =
			livePayload === null
				? [
						local.warning,
						"Showing built-in reference limits/rates because the live Synthetic model catalog could not be loaded.",
					]
						.filter((s) => s !== "")
						.join(" ")
				: local.warning;
		return {
			configured: true,
			ok: true,
			plan: quota.plan,
			windows: quota.windows,
			models,
			recent: local.recent,
			modelsLive,
			limitsNote,
			checkedAt: new Date().toISOString(),
			durationMs: Date.now() - started,
			error: "",
		};
	} catch (err) {
		const reason =
			err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
				? "Timed out fetching Synthetic usage"
				: err instanceof Error
					? err.message
					: String(err);
		return fail(reason);
	}
}

/** Collects one read-only snapshot of everything the dashboard shows. */
export async function collectSnapshot(
	logPath: string = UPDATE_LOG_PATH,
	opencodeOptions: OpenCodeGoCollectOptions = {},
	syntheticOptions: SyntheticCollectOptions = {},
	hostOptions: HostCollectOptions = {},
): Promise<DashboardSnapshot> {
	const [log, openCodeGo, synthetic, hostInfo] = await Promise.all([
		collectLog(logPath),
		collectOpenCodeGo(opencodeOptions),
		collectSynthetic(syntheticOptions),
		collectHost(hostOptions),
	]);
	const now = Date.now();
	return {
		loaded: true,
		fetchedAt: new Date(now).toISOString(),
		fetchedMs: now,
		host: os.hostname(),
		log,
		openCodeGo,
		synthetic,
		hostInfo,
	};
}

/** Placeholder snapshot shown for the split second before the first collection finishes. */
export function emptySnapshot(): DashboardSnapshot {
	const now = Date.now();
	return {
		loaded: false,
		fetchedAt: new Date(now).toISOString(),
		fetchedMs: now,
		host: os.hostname(),
		hostInfo: emptyHostInfo(),
		log: {
			path: UPDATE_LOG_PATH,
			exists: false,
			mtimeIso: "",
			mtimeMs: null,
			sizeBytes: null,
			lineCount: 0,
			raw: "",
			truncated: false,
			runs: [],
			note: "",
		},
		openCodeGo: {
			configured: false,
			ok: false,
			rolling: blankGoWindow(),
			weekly: blankGoWindow(),
			monthly: blankGoWindow(),
			monthlyStartMs: null,
			models: [],
			recent: emptyRecentUsage(),
			modelsLive: false,
			limitsNote: "",
			checkedAt: "",
			durationMs: 0,
			error: "",
		},
		synthetic: {
			configured: false,
			ok: false,
			plan: "",
			windows: [],
			models: [],
			recent: emptyRecentUsage(),
			modelsLive: false,
			limitsNote: "",
			checkedAt: new Date(now).toISOString(),
			durationMs: 0,
			error: "",
		},
	};
}
