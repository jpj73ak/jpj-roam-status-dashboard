// Server-only read-only host collector for the Status Dashboard's Host tab: CPU, memory, disks, network, top
// processes and Pi Roam agents. Everything comes from /proc, statfs and Pi's own server store.sqlite opened
// read-only. No commands are run, nothing is written, no network requests are made.

import { existsSync, readdirSync } from "node:fs";
import { readdir, readFile, readlink, statfs } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
	HostAgent,
	HostAgentCounts,
	HostCpu,
	HostDisk,
	HostHistoryPoint,
	HostInfo,
	HostInterface,
	HostMemory,
	HostNetwork,
	HostProcess,
	HostProcesses,
} from "./contract.ts";

/** The Pi agent user's home, where Pi data lives (same constant collect.ts uses). */
const PI_AGENT_HOME = "/home/pi_agent";

/** User-space clock ticks per second for /proc/<pid>/stat times (Linux USER_HZ). */
const USER_HZ = 100;
/** Memory page size used for /proc/<pid>/stat rss on x86_64/arm64 Linux. */
const PAGE_SIZE = 4096;
const TOP_PROCESSES = 10;
const DEFAULT_HISTORY_LIMIT = 60;
const DEFAULT_WARMUP_MS = 150;

/** Real block-backed filesystems shown in the Disk card (pseudo filesystems like tmpfs/proc are skipped). */
const REAL_FS = new Set([
	"ext2",
	"ext3",
	"ext4",
	"xfs",
	"btrfs",
	"zfs",
	"f2fs",
	"jfs",
	"reiserfs",
	"vfat",
	"exfat",
	"ntfs",
	"ntfs3",
	"hfsplus",
	"apfs",
	"udf",
	"iso9660",
]);

type CpuTimes = { total: number; idle: number; user: number; system: number; iowait: number };
export type CpuStat = { aggregate: CpuTimes; cores: CpuTimes[]; procsRunning: number; procsBlocked: number };
export type NetCounters = { rxBytes: number; txBytes: number; rxPackets: number; txPackets: number };
export type ProcStatLine = {
	pid: number;
	name: string;
	state: string;
	ticks: number;
	startTime: number;
	rssPages: number;
};

function round1(value: number): number {
	return Math.round(value * 10) / 10;
}

function clampPercent(value: number): number {
	return Math.max(0, Math.min(100, value));
}

function toCpuTimes(fields: readonly number[]): CpuTimes {
	const user = (fields[0] ?? 0) + (fields[1] ?? 0); // user + nice
	const system = (fields[2] ?? 0) + (fields[5] ?? 0) + (fields[6] ?? 0); // system + irq + softirq
	const idle = fields[3] ?? 0;
	const iowait = fields[4] ?? 0;
	const steal = fields[7] ?? 0;
	return { total: user + system + idle + iowait + steal, idle: idle + iowait, user, system, iowait };
}

/** Parses /proc/stat into aggregate and per-core CPU times plus the run queue. */
export function parseProcStat(text: string): CpuStat {
	let aggregate: CpuTimes | null = null;
	const cores: CpuTimes[] = [];
	let procsRunning = 0;
	let procsBlocked = 0;
	for (const line of text.split("\n")) {
		const parts = line.trim().split(/\s+/);
		const key = parts[0];
		if (key === undefined || key === "") continue;
		if (key === "cpu") {
			aggregate = toCpuTimes(parts.slice(1).map(Number));
		} else if (/^cpu\d+$/.test(key)) {
			cores.push(toCpuTimes(parts.slice(1).map(Number)));
		} else if (key === "procs_running") {
			procsRunning = Number(parts[1] ?? 0) || 0;
		} else if (key === "procs_blocked") {
			procsBlocked = Number(parts[1] ?? 0) || 0;
		}
	}
	return { aggregate: aggregate ?? toCpuTimes([]), cores, procsRunning, procsBlocked };
}

function cpuDelta(prev: CpuTimes, cur: CpuTimes): { percent: number; user: number; system: number; iowait: number } {
	const dTotal = cur.total - prev.total;
	if (dTotal <= 0) return { percent: 0, user: 0, system: 0, iowait: 0 };
	return {
		percent: round1(clampPercent(100 * (1 - (cur.idle - prev.idle) / dTotal))),
		user: round1(clampPercent((100 * (cur.user - prev.user)) / dTotal)),
		system: round1(clampPercent((100 * (cur.system - prev.system)) / dTotal)),
		iowait: round1(clampPercent((100 * (cur.iowait - prev.iowait)) / dTotal)),
	};
}

/** Parses /proc/meminfo into byte counts and used percent (used = total − available). */
export function parseMeminfo(text: string): HostMemory {
	const values = new Map<string, number>();
	for (const line of text.split("\n")) {
		const match = /^([A-Za-z0-9_()]+):\s+(\d+)/.exec(line.trim());
		if (match === null) continue;
		values.set(match[1] ?? "", Number(match[2]));
	}
	const kb = (key: string): number => (values.get(key) ?? 0) * 1024;
	const totalBytes = kb("MemTotal");
	const freeBytes = kb("MemFree");
	const buffersBytes = kb("Buffers");
	const cachedBytes = kb("Cached") + kb("SReclaimable");
	const availableBytes =
		values.get("MemAvailable") !== undefined ? kb("MemAvailable") : freeBytes + buffersBytes + cachedBytes;
	const usedBytes = Math.max(0, totalBytes - availableBytes);
	return {
		totalBytes,
		usedBytes,
		availableBytes,
		freeBytes,
		buffersBytes,
		cachedBytes,
		swapTotalBytes: kb("SwapTotal"),
		swapFreeBytes: kb("SwapFree"),
		usedPercent: totalBytes > 0 ? round1(clampPercent((100 * usedBytes) / totalBytes)) : 0,
	};
}

/** Parses /proc/net/dev into per-interface counters (loopback excluded). */
export function parseNetDev(text: string): Map<string, NetCounters> {
	const out = new Map<string, NetCounters>();
	for (const line of text.split("\n").slice(2)) {
		const colon = line.indexOf(":");
		if (colon === -1) continue;
		const name = line.slice(0, colon).trim();
		if (name === "" || name === "lo") continue;
		const nums = line
			.slice(colon + 1)
			.trim()
			.split(/\s+/)
			.map(Number);
		out.set(name, {
			rxBytes: nums[0] ?? 0,
			rxPackets: nums[1] ?? 0,
			txBytes: nums[8] ?? 0,
			txPackets: nums[9] ?? 0,
		});
	}
	return out;
}

/** Parses one /proc/<pid>/stat line (comm may contain spaces and parentheses). */
export function parseProcStatLine(text: string): ProcStatLine | null {
	const open = text.indexOf("(");
	const close = text.lastIndexOf(")");
	if (open === -1 || close === -1 || close < open) return null;
	const pid = Number(text.slice(0, open).trim());
	const name = text.slice(open + 1, close);
	const rest = text
		.slice(close + 1)
		.trim()
		.split(/\s+/);
	// rest[0] is field 3 (state); field N of /proc/pid/stat is rest[N - 3].
	const num = (index: number): number => Number(rest[index] ?? 0) || 0;
	if (!Number.isFinite(pid)) return null;
	return {
		pid,
		name,
		state: rest[0] ?? "",
		ticks: num(11) + num(12), // utime + stime
		startTime: num(19),
		rssPages: num(21),
	};
}

const SECRET_FLAG =
	/^--?(token|password|passwd|secret|api[-_]?key|apikey|auth|authorization|bearer|credential|key)(=|$)/i;
const SECRET_ASSIGNMENT =
	/^([A-Za-z0-9_.-]*(?:token|secret|password|passwd|api[-_]?key|apikey|credential)[A-Za-z0-9_.-]*)=(.*)$/i;

/** Masks token-like command-line arguments so a process list never leaks credentials. */
export function redactArgv(argv: readonly string[]): string[] {
	const out: string[] = [];
	let maskNext = false;
	for (const arg of argv) {
		if (maskNext) {
			out.push("…");
			maskNext = false;
			continue;
		}
		if (SECRET_FLAG.test(arg)) {
			if (arg.includes("=")) out.push(`${arg.slice(0, arg.indexOf("="))}=…`);
			else {
				out.push(arg);
				maskNext = true;
			}
			continue;
		}
		const assignment = SECRET_ASSIGNMENT.exec(arg);
		if (assignment !== null) {
			out.push(`${assignment[1] ?? ""}=…`);
			continue;
		}
		out.push(arg);
	}
	return out;
}

const VALUE_FLAGS = new Set([
	"--require",
	"-r",
	"--import",
	"--loader",
	"--experimental-loader",
	"--conditions",
	"-C",
	"--env-file",
	"--title",
	"--max-old-space-size",
]);

function firstPositional(args: readonly string[]): string {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i] ?? "";
		if (arg === "") continue;
		if (VALUE_FLAGS.has(arg)) {
			i++;
			continue;
		}
		if (arg.startsWith("-")) continue;
		return arg;
	}
	return "";
}

function shorten(text: string, max: number): string {
	return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function baseName(file: string): string {
	return path.posix.basename(file.replace(/\\/g, "/"));
}

/** A short, friendly label for a process row from its comm and argv. */
export function processLabel(comm: string, argv: readonly string[]): string {
	const first = argv[0] ?? comm;
	const base = baseName(first) || comm;
	const rest = argv.slice(1);
	if (/^(node|nodejs|bun|deno)$/i.test(base) || /^node/i.test(comm)) {
		const script = firstPositional(rest);
		return script === "" ? "node" : `node ${shorten(baseName(script), 40)}`;
	}
	if (/^python/i.test(base)) {
		const m = rest.indexOf("-m");
		if (m !== -1 && rest[m + 1] !== undefined) return `python -m ${shorten(rest[m + 1] ?? "", 40)}`;
		const script = firstPositional(rest);
		if (script !== "") return `python ${shorten(baseName(script), 40)}`;
		return rest.some((a) => a.startsWith("-c"))
			? `python -c ${shorten(rest[rest.indexOf("-c") + 1] ?? "", 50)}`
			: "python";
	}
	if (base === "bash" || base === "sh" || base === "dash" || base === "zsh") {
		const c = rest.indexOf("-c");
		if (c !== -1 && rest[c + 1] !== undefined) return `${base} -c ${shorten(rest[c + 1] ?? "", 50)}`;
		const script = firstPositional(rest);
		return script === "" ? base : `${base} ${shorten(baseName(script), 40)}`;
	}
	if (base === "npm" || base === "npx") {
		const positional = firstPositional(rest);
		return positional === "" ? base : `${base} ${shorten(positional, 40)}`;
	}
	return shorten(base || comm, 60);
}

/** Classifies a process as the Pi Roam server, a Pi session worker, or any other app. */
export function classifyProcess(argv: readonly string[]): "pi-server" | "pi-worker" | "app" {
	if (argv.some((arg) => arg.endsWith("/dist/worker.js"))) return "pi-worker";
	if (argv.some((arg) => arg.endsWith("/dist/pi-roam.js")) && argv.includes("server")) return "pi-server";
	return "app";
}

type RawProc = {
	pid: number;
	name: string;
	state: string;
	ticks: number;
	startTime: number;
	rssBytes: number;
	command: string;
	label: string;
	kind: "pi-server" | "pi-worker" | "app";
};

type RawSnapshot = {
	atMs: number;
	cpu: CpuStat;
	memory: HostMemory;
	load: [number, number, number];
	uptimeSec: number;
	procs: Map<number, RawProc>;
	net: Map<string, NetCounters>;
	disks: HostDisk[];
	cpuModel: string;
	osName: string;
	workerPids: number[];
	serverPid: number | null;
};

async function readText(file: string): Promise<string | null> {
	try {
		return await readFile(file, "utf8");
	} catch {
		return null;
	}
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
	const out: R[] = new Array(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		for (;;) {
			const index = next++;
			if (index >= items.length) return;
			out[index] = await fn(items[index] as T);
		}
	});
	await Promise.all(workers);
	return out;
}

async function readCpuModel(procRoot: string): Promise<string> {
	const text = await readText(path.join(procRoot, "cpuinfo"));
	if (text === null) return "";
	for (const line of text.split("\n")) {
		const match = /^(?:model name|Hardware|Processor)\s*:\s*(.+)$/.exec(line.trim());
		if (match !== null) return (match[1] ?? "").trim();
	}
	return "";
}

async function readOsName(): Promise<string> {
	const text = await readText("/etc/os-release");
	if (text !== null) {
		const match = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(text);
		if (match !== null) return (match[1] ?? "").trim();
	}
	return `${os.type()} ${os.release()}`;
}

function decodeMountField(value: string): string {
	return value.replace(/\\([0-7]{3})/g, (_all, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)));
}

/** Real filesystems from /proc/mounts with live usage from statfs (deduplicated by device, root first). */
async function readDisks(procRoot: string): Promise<HostDisk[]> {
	const text = await readText(path.join(procRoot, "mounts"));
	if (text === null) return [];
	const seenDevices = new Set<string>();
	const seenMounts = new Set<string>();
	const entries: { device: string; mount: string; fsType: string }[] = [];
	for (const line of text.split("\n")) {
		const parts = line.trim().split(/\s+/);
		const device = decodeMountField(parts[0] ?? "");
		const mount = decodeMountField(parts[1] ?? "");
		const fsType = parts[2] ?? "";
		if (device === "" || mount === "" || !REAL_FS.has(fsType)) continue;
		if (!device.startsWith("/")) continue;
		if (seenDevices.has(device) || seenMounts.has(mount)) continue;
		seenDevices.add(device);
		seenMounts.add(mount);
		entries.push({ device, mount, fsType });
	}
	const disks = await mapLimit(entries, 8, async (entry): Promise<HostDisk | null> => {
		try {
			const stats = await statfs(entry.mount);
			const blockSize = Number(stats.bsize);
			const totalBytes = Number(stats.blocks) * blockSize;
			const usedBytes = (Number(stats.blocks) - Number(stats.bfree)) * blockSize;
			const availableBytes = Number(stats.bavail) * blockSize;
			const denominator = usedBytes + availableBytes;
			return {
				...entry,
				totalBytes,
				usedBytes,
				availableBytes,
				usedPercent: denominator > 0 ? round1(clampPercent((100 * usedBytes) / denominator)) : 0,
			};
		} catch {
			return null;
		}
	});
	return disks
		.filter((disk): disk is HostDisk => disk !== null)
		.sort((a, b) => {
			if (a.mount === "/") return -1;
			if (b.mount === "/") return 1;
			return a.mount.localeCompare(b.mount);
		});
}

async function readProc(procRoot: string, pid: number): Promise<RawProc | null> {
	const dir = path.join(procRoot, String(pid));
	const statText = await readText(path.join(dir, "stat"));
	if (statText === null) return null;
	const parsed = parseProcStatLine(statText);
	if (parsed === null) return null;
	const cmdline = await readText(path.join(dir, "cmdline"));
	const argv = (cmdline ?? "").split("\0").filter((arg) => arg !== "");
	// Kernel threads have an empty cmdline; they are not apps.
	if (argv.length === 0) return null;
	const kind = classifyProcess(argv);
	const redacted = redactArgv(argv);
	const command = shorten(redacted.join(" "), 240);
	const baseLabel = processLabel(parsed.name, redacted);
	const label = kind === "pi-server" ? "Pi Roam server" : kind === "pi-worker" ? "Pi worker" : baseLabel;
	return {
		pid,
		name: parsed.name,
		state: parsed.state,
		ticks: parsed.ticks,
		startTime: parsed.startTime,
		rssBytes: parsed.rssPages * PAGE_SIZE,
		command,
		label,
		kind,
	};
}

async function readRaw(procRoot: string, clock: () => number, cachedOs: { name: string | null }): Promise<RawSnapshot> {
	const [statText, memText, loadText, uptimeText, netText, disks, cpuModel] = await Promise.all([
		readText(path.join(procRoot, "stat")),
		readText(path.join(procRoot, "meminfo")),
		readText(path.join(procRoot, "loadavg")),
		readText(path.join(procRoot, "uptime")),
		readText(path.join(procRoot, "net", "dev")),
		readDisks(procRoot),
		readCpuModel(procRoot),
	]);
	if (statText === null) throw new Error(`Cannot read ${path.join(procRoot, "stat")} (this host has no /proc?)`);
	if (cachedOs.name === null) cachedOs.name = await readOsName();
	const cpu = parseProcStat(statText);
	const memory = parseMeminfo(memText ?? "");
	const loadParts = (loadText ?? "0 0 0").trim().split(/\s+/).map(Number);
	const load: [number, number, number] = [loadParts[0] ?? 0, loadParts[1] ?? 0, loadParts[2] ?? 0];
	const uptimeSec = Math.round(Number((uptimeText ?? "0").trim().split(/\s+/)[0] ?? 0)) || 0;
	const net = parseNetDev(netText ?? "");
	const pids: number[] = [];
	try {
		for (const entry of await readdir(procRoot)) {
			if (/^\d+$/.test(entry)) pids.push(Number(entry));
		}
	} catch {
		// Leave the list empty.
	}
	const procList = await mapLimit(pids, 48, async (pid) => {
		try {
			return await readProc(procRoot, pid);
		} catch {
			return null;
		}
	});
	const procs = new Map<number, RawProc>();
	const workerPids: number[] = [];
	let serverPid: number | null = null;
	for (const proc of procList) {
		if (proc === null) continue;
		procs.set(proc.pid, proc);
		if (proc.kind === "pi-worker") workerPids.push(proc.pid);
		if (proc.kind === "pi-server" && serverPid === null) serverPid = proc.pid;
	}
	return {
		atMs: clock(),
		cpu,
		memory,
		load,
		uptimeSec,
		procs,
		net,
		disks,
		cpuModel,
		osName: cachedOs.name,
		workerPids,
		serverPid,
	};
}

/** Reads which session a worker process serves from its open store file (`workers/<session>/store.sqlite`). */
async function findWorkerSession(procRoot: string, pid: number): Promise<string> {
	const fdDir = path.join(procRoot, String(pid), "fd");
	try {
		for (const fd of await readdir(fdDir)) {
			try {
				const target = await readlink(path.join(fdDir, fd));
				const match = /\/workers\/([0-9a-zA-Z-]+)\/store\.sqlite$/.exec(target);
				if (match !== null) return match[1] ?? "";
			} catch {
				// The fd may have closed while reading.
			}
		}
	} catch {
		// Not our process or already gone.
	}
	return "";
}

type SessionStoreData = {
	agents: {
		agentThing: string;
		session: string;
		model: string;
		location: string;
		run: string;
		pending: number;
		lastMessageAt: number;
	}[];
	conversations: {
		agentThing: string;
		conversation: string;
		run: string;
		lastActivityAt: number;
		archived: number;
		subagent: number;
	}[];
	workspaces: Map<string, { kind: string; name: string; parent: string; archived: boolean }>;
	providers: Map<string, string>;
	archivedAgents: Set<string>;
};

const AGENTS_TABLE = "pi.sessions.store:pi.sessions.agents";
const CONVERSATIONS_TABLE = "pi.sessions.store:pi.sessions.conversations";
const WORKSPACES_TABLE = "pi.things.store:pi.things.workspaces";
const THINGS_TABLE = "pi.things.store:pi.things.things";

function emptyStoreData(): SessionStoreData {
	return {
		agents: [],
		conversations: [],
		workspaces: new Map(),
		providers: new Map(),
		archivedAgents: new Set(),
	};
}

/** Reads Pi's server store.sqlite read-only for sessions, conversations, workspaces and provider names. */
export function readSessionStore(storePath: string | null): SessionStoreData {
	const data = emptyStoreData();
	if (storePath === null || storePath === "" || !existsSync(storePath)) return data;
	let db: DatabaseSync | undefined;
	try {
		db = new DatabaseSync(storePath, { readOnly: true });
		const query = (sql: string): Record<string, unknown>[] => {
			try {
				return db?.prepare(sql).all() as Record<string, unknown>[];
			} catch {
				return [];
			}
		};
		for (const row of query(
			`SELECT "agentThing","session","model","location","run","pending","lastMessageAt" FROM "${AGENTS_TABLE}"`,
		)) {
			data.agents.push({
				agentThing: String(row.agentThing ?? ""),
				session: String(row.session ?? ""),
				model: String(row.model ?? ""),
				location: String(row.location ?? ""),
				run: String(row.run ?? ""),
				pending: Number(row.pending ?? 0) || 0,
				lastMessageAt: Number(row.lastMessageAt ?? 0) || 0,
			});
		}
		for (const row of query(
			`SELECT "agentThing","conversation","run","lastActivityAt","archived","subagent" FROM "${CONVERSATIONS_TABLE}"`,
		)) {
			data.conversations.push({
				agentThing: String(row.agentThing ?? ""),
				conversation: String(row.conversation ?? ""),
				run: String(row.run ?? ""),
				lastActivityAt: Number(row.lastActivityAt ?? 0) || 0,
				archived: Number(row.archived ?? 0) || 0,
				subagent: Number(row.subagent ?? 0) || 0,
			});
		}
		for (const row of query(`SELECT "workspace","kind","name","parent","archived" FROM "${WORKSPACES_TABLE}"`)) {
			const id = String(row.workspace ?? "");
			if (id === "") continue;
			data.workspaces.set(id, {
				kind: String(row.kind ?? ""),
				name: String(row.name ?? ""),
				parent: String(row.parent ?? ""),
				archived: Number(row.archived ?? 0) !== 0 || Number(row.archivedAt ?? 0) !== 0,
			});
		}
		for (const row of query(
			`SELECT "thing","kind","name" FROM "${THINGS_TABLE}" WHERE "kind" LIKE 'pi.providers.%'`,
		)) {
			data.providers.set(String(row.thing ?? ""), String(row.name ?? ""));
		}
		for (const row of query(
			`SELECT "thing","archivedAt" FROM "${THINGS_TABLE}" WHERE "kind" = 'pi.sessions.agent'`,
		)) {
			if (Number(row.archivedAt ?? 0) !== 0) data.archivedAgents.add(String(row.thing ?? ""));
		}
	} catch {
		// An unreadable or locked store simply yields no sessions this round.
	} finally {
		db?.close();
	}
	return data;
}

export type ParsedRun = { kind: string; activity: string; rounds: number; startedAtMs: number };

/** Parses a session `run` JSON value into a status kind and a short activity line. */
export function parseAgentRun(runJson: string): ParsedRun {
	try {
		const run = JSON.parse(runJson) as {
			kind?: unknown;
			reason?: unknown;
			detail?: unknown;
			work?: { rounds?: unknown; startedAt?: unknown; step?: { kind?: unknown; names?: unknown } };
		};
		const kind = typeof run.kind === "string" ? run.kind : "idle";
		if (kind === "busy") {
			const step = run.work?.step ?? {};
			const stepKind = typeof step.kind === "string" ? step.kind : "";
			const names = Array.isArray(step.names) ? step.names.map(String) : [];
			const activity =
				stepKind === "tools" && names.length > 0
					? `tools: ${names.join(", ")}`
					: stepKind === "text"
						? "writing"
						: stepKind;
			return {
				kind,
				activity,
				rounds: Number(run.work?.rounds ?? 0) || 0,
				startedAtMs: Number(run.work?.startedAt ?? 0) || 0,
			};
		}
		if (kind === "failed") {
			const reason = typeof run.reason === "string" ? run.reason : "";
			const detail = typeof run.detail === "string" ? run.detail : "";
			return {
				kind,
				activity: `failed${reason !== "" ? `: ${reason}` : ""}${detail !== "" ? ` — ${detail}` : ""}`,
				rounds: 0,
				startedAtMs: 0,
			};
		}
		if (kind === "stopped") {
			const reason = typeof run.reason === "string" ? run.reason : "";
			return { kind, activity: `stopped${reason !== "" ? `: ${reason}` : ""}`, rounds: 0, startedAtMs: 0 };
		}
		return { kind, activity: "", rounds: 0, startedAtMs: 0 };
	} catch {
		return { kind: "idle", activity: "", rounds: 0, startedAtMs: 0 };
	}
}

function parseModelField(json: string): { provider: string; model: string } {
	try {
		const parsed = JSON.parse(json) as { provider?: unknown; model?: unknown };
		return {
			provider: typeof parsed.provider === "string" ? parsed.provider : "",
			model: typeof parsed.model === "string" ? parsed.model : "",
		};
	} catch {
		return { provider: "", model: "" };
	}
}

function parseFolderField(json: string): string {
	try {
		const parsed = JSON.parse(json) as { folder?: unknown };
		return typeof parsed.folder === "string" ? parsed.folder : "";
	} catch {
		return "";
	}
}

/** Finds this machine's Pi server store.sqlite (PI_ROAM_DATA_DIR, else the first pis/<name>/server path). */
export function findServerStore(env: NodeJS.ProcessEnv = process.env): string | null {
	if (env.PI_ROAM_DATA_DIR) {
		const direct = path.join(env.PI_ROAM_DATA_DIR, "server", "store.sqlite");
		if (existsSync(direct)) return direct;
	}
	const pisDir = path.join(PI_AGENT_HOME, ".local", "share", "pi", "pis");
	const candidates: string[] = [];
	try {
		for (const entry of readdirSync(pisDir, { withFileTypes: true })) {
			if (entry.isDirectory() && !entry.name.startsWith(".")) {
				candidates.push(path.join(pisDir, entry.name, "server", "store.sqlite"));
			}
		}
	} catch {
		// No pis directory.
	}
	candidates.push(path.join(pisDir, "default", "server", "store.sqlite"));
	return candidates.find((file) => existsSync(file)) ?? null;
}

type WorkerInfo = { pid: number; memBytes: number; cpuPercent: number; session: string };

/** Joins store sessions with live worker processes into the agents list and its summary counts. */
export function buildAgents(
	store: SessionStoreData,
	workers: readonly WorkerInfo[],
	nowMs: number,
): { agents: HostAgent[]; counts: HostAgentCounts } {
	const workerBySession = new Map<string, WorkerInfo>();
	for (const worker of workers) {
		if (worker.session !== "") workerBySession.set(worker.session, worker);
	}
	const convByAgent = new Map<string, SessionStoreData["conversations"]>();
	for (const conv of store.conversations) {
		const list = convByAgent.get(conv.agentThing) ?? [];
		list.push(conv);
		convByAgent.set(conv.agentThing, list);
	}
	const counts: HostAgentCounts = { busy: 0, idle: 0, offline: 0, failed: 0, archived: 0 };
	const agents: HostAgent[] = [];
	const seenSessions = new Set<string>();
	for (const row of store.agents) {
		const workspace = store.workspaces.get(row.session);
		const taskThing = row.agentThing;
		if (store.archivedAgents.has(taskThing) || workspace?.archived === true) {
			counts.archived += 1;
			continue;
		}
		const convs = (convByAgent.get(row.agentThing) ?? []).filter((conv) => conv.archived === 0);
		let busyConversations = 0;
		let subagents = 0;
		let lastActivityMs = row.lastMessageAt;
		let busyRun: ParsedRun | null = null;
		for (const conv of convs) {
			const run = parseAgentRun(conv.run);
			if (conv.subagent !== 0) subagents += 1;
			if (run.kind === "busy") {
				busyConversations += 1;
				if (busyRun === null || run.startedAtMs < busyRun.startedAtMs) busyRun = run;
			}
			if (conv.lastActivityAt > lastActivityMs) lastActivityMs = conv.lastActivityAt;
		}
		const mainRun = parseAgentRun(row.run);
		const worker = workerBySession.get(row.session);
		const running = worker !== undefined;
		let status: HostAgent["status"];
		let activity = "";
		let rounds = 0;
		let busySinceMs = 0;
		if (mainRun.kind === "busy" || busyConversations > 0) {
			status = "busy";
			const shown = busyRun ?? mainRun;
			activity = shown.activity;
			rounds = shown.rounds;
			busySinceMs = shown.startedAtMs;
		} else if (mainRun.kind === "failed") {
			status = "failed";
			activity = mainRun.activity;
			counts.failed += 1;
			counts.offline += 1;
		} else if (mainRun.kind === "stopped") {
			status = "stopped";
			activity = mainRun.activity;
			counts.offline += 1;
		} else if (running) {
			status = "idle";
			counts.idle += 1;
		} else {
			status = "offline";
			counts.offline += 1;
		}
		if (status === "busy") counts.busy += 1;
		const model = parseModelField(row.model);
		const providerName = store.providers.get(model.provider) ?? "";
		const parent = workspace?.parent ?? "";
		const project = parent !== "" ? (store.workspaces.get(parent)?.name ?? "") : "";
		const title =
			workspace?.name !== undefined && workspace.name !== "" ? workspace.name : `Session ${row.session.slice(0, 8)}`;
		agents.push({
			agentThing: row.agentThing,
			session: row.session,
			title,
			project,
			folder: parseFolderField(row.location),
			provider: providerName,
			model: model.model,
			status,
			activity,
			rounds,
			busySinceMs,
			pending: row.pending,
			subagents,
			busyConversations,
			lastActivityMs,
			running,
			workerPid: worker?.pid ?? null,
			workerMemBytes: worker?.memBytes ?? null,
			workerCpuPercent: worker?.cpuPercent ?? null,
		});
		seenSessions.add(row.session);
	}
	// A worker process with no non-archived agent row is still worth showing.
	for (const worker of workers) {
		if (worker.session !== "" && seenSessions.has(worker.session)) continue;
		agents.push({
			agentThing: "",
			session: worker.session,
			title: worker.session !== "" ? `Worker ${worker.session.slice(0, 8)}` : `Pi worker (pid ${worker.pid})`,
			project: "",
			folder: "",
			provider: "",
			model: "",
			status: "idle",
			activity: "",
			rounds: 0,
			busySinceMs: 0,
			pending: 0,
			subagents: 0,
			busyConversations: 0,
			lastActivityMs: nowMs,
			running: true,
			workerPid: worker.pid,
			workerMemBytes: worker.memBytes,
			workerCpuPercent: worker.cpuPercent,
		});
		counts.idle += 1;
	}
	const order: Record<string, number> = { busy: 0, idle: 1, failed: 2, stopped: 3, offline: 4 };
	agents.sort((a, b) => {
		const byStatus = (order[a.status] ?? 9) - (order[b.status] ?? 9);
		if (byStatus !== 0) return byStatus;
		return b.lastActivityMs - a.lastActivityMs;
	});
	return { agents, counts };
}

export type HostCollectOptions = {
	/** Directory holding the proc files (default "/proc"). */
	procRoot?: string;
	/** Pi server store.sqlite to read sessions from; `null` skips agents (undefined = discover). */
	storePath?: string | null;
	env?: NodeJS.ProcessEnv;
	now?: () => number;
	warmupMs?: number;
	historyLimit?: number;
};

/** Placeholder host info (before the first sample, or when /proc cannot be read). */
export function emptyHostInfo(hostname: string = os.hostname(), error = ""): HostInfo {
	const nowMs = Date.now();
	return {
		ok: false,
		error,
		hostname,
		osName: "",
		kernel: "",
		arch: process.arch,
		uptimeSec: 0,
		bootedAtMs: 0,
		cpu: {
			model: "",
			cores: 0,
			usagePercent: 0,
			userPercent: 0,
			systemPercent: 0,
			iowaitPercent: 0,
			perCore: [],
			load1: 0,
			load5: 0,
			load15: 0,
			procsRunning: 0,
			procsTotal: 0,
			uptimeSec: 0,
		},
		memory: {
			totalBytes: 0,
			usedBytes: 0,
			availableBytes: 0,
			freeBytes: 0,
			buffersBytes: 0,
			cachedBytes: 0,
			swapTotalBytes: 0,
			swapFreeBytes: 0,
			usedPercent: 0,
		},
		disks: [],
		network: { interfaces: [], rxRateBps: 0, txRateBps: 0, rxBytes: 0, txBytes: 0 },
		processes: { topCpu: [], topMem: [], total: 0 },
		agents: [],
		agentCounts: { busy: 0, idle: 0, offline: 0, failed: 0, archived: 0 },
		history: [],
		historyWindowMs: 0,
		sampledAt: new Date(nowMs).toISOString(),
	};
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Keeps the little state a host sample needs between refreshes: the previous CPU/network/process counters (for
 * deltas and rates) and a short in-memory history of CPU/memory/network for the graphs.
 */
export class HostSampler {
	private prev: RawSnapshot | null = null;
	private prevAtMs = 0;
	private lastResult: HostInfo | null = null;
	private history: HostHistoryPoint[] = [];
	private historyLimit: number;
	private cachedOs: { name: string | null } = { name: null };

	constructor(options: { historyLimit?: number } = {}) {
		this.historyLimit = options.historyLimit ?? DEFAULT_HISTORY_LIMIT;
	}

	async collect(options: HostCollectOptions = {}): Promise<HostInfo> {
		const procRoot = options.procRoot ?? "/proc";
		const clock = options.now ?? Date.now;
		const warmupMs = options.warmupMs ?? DEFAULT_WARMUP_MS;
		const env = options.env ?? process.env;
		try {
			const t0 = clock();
			let raw = await readRaw(procRoot, clock, this.cachedOs);
			let t1 = clock();
			if (this.prev === null && warmupMs > 0) {
				await sleep(warmupMs);
				this.prev = raw;
				this.prevAtMs = t0;
				raw = await readRaw(procRoot, clock, this.cachedOs);
				t1 = clock();
			}
			const prev = this.prev;
			const prevAtMs = this.prevAtMs;
			const dtMs = prev === null ? 0 : t1 - prevAtMs;
			if (prev !== null && dtMs < 500 && this.lastResult !== null) {
				// Two refreshes in quick succession: reuse the last result rather than divide by ~0.
				return { ...this.lastResult, sampledAt: new Date(t1).toISOString() };
			}
			const dtSec = dtMs > 0 ? dtMs / 1000 : 0;

			const cpuAgg =
				prev === null
					? { percent: 0, user: 0, system: 0, iowait: 0 }
					: cpuDelta(prev.cpu.aggregate, raw.cpu.aggregate);
			const perCore: number[] = raw.cpu.cores.map((core, index) => {
				const before = prev?.cpu.cores[index];
				return before === undefined ? 0 : cpuDelta(before, core).percent;
			});

			const interfaces: HostInterface[] = [];
			let rxRateTotal = 0;
			let txRateTotal = 0;
			let rxBytesTotal = 0;
			let txBytesTotal = 0;
			for (const [name, counters] of raw.net) {
				const before = prev?.net.get(name);
				const rxRateBps =
					before !== undefined && dtSec > 0
						? Math.max(0, Math.round((counters.rxBytes - before.rxBytes) / dtSec))
						: 0;
				const txRateBps =
					before !== undefined && dtSec > 0
						? Math.max(0, Math.round((counters.txBytes - before.txBytes) / dtSec))
						: 0;
				interfaces.push({
					name,
					rxBytes: counters.rxBytes,
					txBytes: counters.txBytes,
					rxPackets: counters.rxPackets,
					txPackets: counters.txPackets,
					rxRateBps,
					txRateBps,
				});
				rxRateTotal += rxRateBps;
				txRateTotal += txRateBps;
				rxBytesTotal += counters.rxBytes;
				txBytesTotal += counters.txBytes;
			}
			interfaces.sort(
				(a, b) => b.rxRateBps + b.txRateBps - (a.rxRateBps + a.txRateBps) || a.name.localeCompare(b.name),
			);
			const network: HostNetwork = {
				interfaces,
				rxRateBps: rxRateTotal,
				txRateBps: txRateTotal,
				rxBytes: rxBytesTotal,
				txBytes: txBytesTotal,
			};

			const procs: HostProcess[] = [];
			const cpuByPid = new Map<number, number>();
			for (const proc of raw.procs.values()) {
				const before = prev?.procs.get(proc.pid);
				let cpuPercent = 0;
				if (before !== undefined && before.startTime === proc.startTime && dtSec > 0) {
					cpuPercent = Math.max(0, round1((100 * (proc.ticks - before.ticks)) / USER_HZ / dtSec));
				}
				cpuByPid.set(proc.pid, cpuPercent);
				procs.push({
					pid: proc.pid,
					name: proc.name,
					label: proc.label,
					command: proc.command,
					cpuPercent,
					memBytes: proc.rssBytes,
					memPercent:
						raw.memory.totalBytes > 0 ? round1(clampPercent((100 * proc.rssBytes) / raw.memory.totalBytes)) : 0,
					kind: proc.kind,
				});
			}

			// Join live worker processes to the sessions they serve.
			const workers: WorkerInfo[] = [];
			for (const pid of raw.workerPids) {
				const proc = raw.procs.get(pid);
				if (proc === undefined) continue;
				workers.push({
					pid,
					memBytes: proc.rssBytes,
					cpuPercent: cpuByPid.get(pid) ?? 0,
					session: await findWorkerSession(procRoot, pid),
				});
			}
			const storePath = options.storePath === undefined ? findServerStore(env) : options.storePath;
			const store = readSessionStore(storePath);
			const { agents, counts } = buildAgents(store, workers, t1);

			// Give worker processes a readable label with their session title.
			const titleByPid = new Map<number, string>();
			for (const agent of agents) {
				if (agent.workerPid !== null) titleByPid.set(agent.workerPid, agent.title);
			}
			for (const proc of procs) {
				const title = titleByPid.get(proc.pid);
				if (title !== undefined) proc.label = `Pi worker · ${shorten(title, 48)}`;
			}

			const topCpu = [...procs]
				.sort((a, b) => b.cpuPercent - a.cpuPercent || b.memBytes - a.memBytes || a.pid - b.pid)
				.slice(0, TOP_PROCESSES);
			const topMem = [...procs]
				.sort((a, b) => b.memBytes - a.memBytes || b.cpuPercent - a.cpuPercent || a.pid - b.pid)
				.slice(0, TOP_PROCESSES);
			const processes: HostProcesses = { topCpu, topMem, total: procs.length };

			const memory = raw.memory;
			const cpu: HostCpu = {
				model: raw.cpuModel,
				cores: raw.cpu.cores.length,
				usagePercent: cpuAgg.percent,
				userPercent: cpuAgg.user,
				systemPercent: cpuAgg.system,
				iowaitPercent: cpuAgg.iowait,
				perCore,
				load1: round1(raw.load[0]),
				load5: round1(raw.load[1]),
				load15: round1(raw.load[2]),
				procsRunning: raw.cpu.procsRunning,
				procsTotal: procs.length,
				uptimeSec: raw.uptimeSec,
			};

			this.history.push({
				atMs: t1,
				cpuPercent: cpu.usagePercent,
				memPercent: memory.usedPercent,
				rxBps: network.rxRateBps,
				txBps: network.txRateBps,
			});
			if (this.history.length > this.historyLimit) this.history.splice(0, this.history.length - this.historyLimit);
			const first = this.history[0];
			const last = this.history[this.history.length - 1];
			const historyWindowMs = first !== undefined && last !== undefined ? Math.max(0, last.atMs - first.atMs) : 0;

			const result: HostInfo = {
				ok: true,
				error: "",
				hostname: os.hostname(),
				osName: raw.osName,
				kernel: os.release(),
				arch: process.arch,
				uptimeSec: raw.uptimeSec,
				bootedAtMs: t1 - raw.uptimeSec * 1000,
				cpu,
				memory,
				disks: raw.disks,
				network,
				processes,
				agents,
				agentCounts: counts,
				history: [...this.history],
				historyWindowMs,
				sampledAt: new Date(t1).toISOString(),
			};
			this.prev = raw;
			this.prevAtMs = t1;
			this.lastResult = result;
			return result;
		} catch (err) {
			return emptyHostInfo(os.hostname(), err instanceof Error ? err.message : String(err));
		}
	}
}

/** The server-wide sampler: its history and counters live as long as the server facet does. */
export const defaultHostSampler = new HostSampler();

/** Collects one host sample from the server-wide sampler. */
export function collectHost(options: HostCollectOptions = {}): Promise<HostInfo> {
	return defaultHostSampler.collect(options);
}
