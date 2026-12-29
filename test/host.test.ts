// Tests for the read-only host collector: /proc parsing, the sampler's deltas and history, process labels and
// secret redaction, and the agent list joined from a fixture server store.sqlite.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import {
	buildAgents,
	classifyProcess,
	HostSampler,
	parseAgentRun,
	parseMeminfo,
	parseNetDev,
	parseProcStat,
	parseProcStatLine,
	processLabel,
	readSessionStore,
	redactArgv,
} from "../host.ts";

const STAT_1 = [
	"cpu  100 0 50 800 50 0 0 0 0 0",
	"cpu0 50 0 25 400 25 0 0 0 0 0",
	"cpu1 50 0 25 400 25 0 0 0 0 0",
	"intr 1 2 3",
	"procs_running 2",
	"procs_blocked 0",
].join("\n");

const STAT_2 = [
	"cpu  200 0 100 1500 100 0 0 0 0 0",
	"cpu0 100 0 50 750 50 0 0 0 0 0",
	"cpu1 100 0 50 750 50 0 0 0 0 0",
	"intr 1 2 3",
	"procs_running 3",
	"procs_blocked 1",
].join("\n");

const MEMINFO = [
	"MemTotal:       16000000 kB",
	"MemFree:         4000000 kB",
	"MemAvailable:   10000000 kB",
	"Buffers:          500000 kB",
	"Cached:          3000000 kB",
	"SReclaimable:     200000 kB",
	"SwapTotal:       2000000 kB",
	"SwapFree:        1500000 kB",
].join("\n");

const NET_1 = [
	"Inter-|   Receive                                                |  Transmit",
	" face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
	"    lo: 999999 100 0 0 0 0 0 0 999999 100 0 0 0 0 0 0",
	"  eth0: 1000 10 0 0 0 0 0 0 500 5 0 0 0 0 0 0",
	"    lo: 999999 100 0 0 0 0 0 0 999999 100 0 0 0 0 0 0",
].join("\n");

const NET_2 = [
	"Inter-|   Receive                                                |  Transmit",
	" face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed",
	"  eth0: 3000 30 0 0 0 0 0 0 1500 15 0 0 0 0 0 0",
	"  wt0: 100 1 0 0 0 0 0 0 200 2 0 0 0 0 0 0",
].join("\n");

function cmdline(...args: string[]): string {
	return args.map((arg) => `${arg}\x00`).join("");
}

/** Builds a /proc/<pid>/stat line with the fields the collector reads (ticks = utime+stime at fields 14/15). */
function makeStat(
	pid: number,
	comm: string,
	opts: { utime: number; stime: number; starttime: number; rss: number },
): string {
	const rest = new Array(22).fill("0");
	rest[0] = "S"; // field 3: state
	rest[1] = "1"; // field 4: ppid
	rest[11] = String(opts.utime); // field 14
	rest[12] = String(opts.stime); // field 15
	rest[19] = String(opts.starttime); // field 22: starttime
	rest[21] = String(opts.rss); // field 24: rss pages
	return `${pid} (${comm}) ${rest.join(" ")}`;
}

it("parses /proc/stat into aggregate and per-core times with the run queue", () => {
	const stat = parseProcStat(STAT_1);
	assert.equal(stat.aggregate.total, 1000);
	assert.equal(stat.aggregate.idle, 850);
	assert.equal(stat.aggregate.user, 100);
	assert.equal(stat.aggregate.system, 50);
	assert.equal(stat.cores.length, 2);
	assert.equal(stat.procsRunning, 2);
	assert.equal(stat.procsBlocked, 0);
});

it("parses /proc/meminfo, /proc/net/dev and /proc/<pid>/stat lines", () => {
	const mem = parseMeminfo(MEMINFO);
	assert.equal(mem.totalBytes, 16_000_000 * 1024);
	assert.equal(mem.usedBytes, 6_000_000 * 1024);
	assert.equal(mem.usedPercent, 37.5);
	assert.equal(mem.swapTotalBytes, 2_000_000 * 1024);
	assert.equal(mem.swapFreeBytes, 1_500_000 * 1024);
	assert.equal(mem.cachedBytes, 3_200_000 * 1024);

	const net = parseNetDev(NET_1);
	assert.equal(net.has("lo"), false, "loopback is skipped");
	assert.deepEqual(net.get("eth0"), { rxBytes: 1000, txBytes: 500, rxPackets: 10, txPackets: 5 });

	const proc = parseProcStatLine(makeStat(4242, "Web Content", { utime: 120, stime: 30, starttime: 99, rss: 256 }));
	assert.ok(proc !== null);
	assert.equal(proc.pid, 4242);
	assert.equal(proc.name, "Web Content");
	assert.equal(proc.ticks, 150);
	assert.equal(proc.startTime, 99);
	assert.equal(proc.rssPages, 256);
});

it("masks secrets in command lines and labels processes readably", () => {
	const redacted = redactArgv([
		"/usr/bin/pi-env",
		"serve",
		"--token",
		"7b9c9825e27d806067e",
		"--port=3000",
		"API_KEY=abcdef",
		"--name",
		"ok",
	]);
	assert.deepEqual(redacted, ["/usr/bin/pi-env", "serve", "--token", "…", "--port=3000", "API_KEY=…", "--name", "ok"]);
	assert.equal(redactArgv(["x", "--secret=hunter2"]).join(" "), "x --secret=…");

	assert.equal(
		processLabel("node-MainThread", [
			"/home/pi_agent/.nvm/bin/node",
			"--require",
			"/tmp/x.cjs",
			"/srv/app/server.js",
		]),
		"node server.js",
	);
	assert.equal(processLabel("python3", ["python3", "-m", "unittest", "tests.test_sim"]), "python -m unittest");
	assert.equal(processLabel("python3", ["python3", "server.py", "--port", "8771"]), "python server.py");
	assert.equal(processLabel("tailscaled", ["/usr/sbin/tailscaled"]), "tailscaled");
	assert.equal(classifyProcess(["/x/node", ".../pi-roam/dist/worker.js"]), "pi-worker");
	assert.equal(classifyProcess(["/x/node", ".../pi-roam/dist/pi-roam.js", "server", "--port", "3000"]), "pi-server");
	assert.equal(classifyProcess(["/usr/bin/python3", "server.py"]), "app");
});

it("parses agent run states into activity lines", () => {
	const busy = parseAgentRun(
		JSON.stringify({
			kind: "busy",
			work: { startedAt: 1234, rounds: 7, step: { kind: "tools", names: ["codemode"] } },
		}),
	);
	assert.deepEqual(busy, { kind: "busy", activity: "tools: codemode", rounds: 7, startedAtMs: 1234 });
	assert.equal(parseAgentRun(JSON.stringify({ kind: "idle" })).kind, "idle");
	assert.match(
		parseAgentRun(JSON.stringify({ kind: "failed", reason: "model_error", detail: "429" })).activity,
		/429/,
	);
	assert.equal(parseAgentRun("not json").kind, "idle");
});

type Fixture = { procRoot: string; storePath: string; dir: string };

async function writeProc(procRoot: string, files: Record<string, string>): Promise<void> {
	for (const [rel, content] of Object.entries(files)) {
		const file = path.join(procRoot, rel);
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, content, "utf8");
	}
}

async function makeFixture(): Promise<Fixture> {
	const dir = await mkdtemp(path.join(os.tmpdir(), "ops-dash-host-"));
	const procRoot = path.join(dir, "proc");
	const dataDir = path.join(dir, "data");
	await mkdir(dataDir, { recursive: true });
	await writeProc(procRoot, {
		stat: STAT_1,
		meminfo: MEMINFO,
		loadavg: "0.50 0.40 0.30 2/100 1234\n",
		uptime: "12345.67 99999.00\n",
		"net/dev": NET_1,
		mounts: `devtmpfs /dev devtmpfs rw 0 0\n/dev/fake0 ${dataDir} ext4 rw 0 0\ntmpfs /tmp tmpfs rw 0 0\n`,
		cpuinfo: "processor\t: 0\nmodel name\t: Fixture CPU 9000\n",
		"100/stat": makeStat(100, "node", { utime: 100, stime: 50, starttime: 10, rss: 1000 }),
		"100/cmdline": cmdline("/usr/bin/node", "/app/server.js"),
		"200/stat": makeStat(200, "tool", { utime: 0, stime: 0, starttime: 20, rss: 200 }),
		"200/cmdline": cmdline("/opt/tool", "--token", "supersecretvalue", "--port", "8080"),
		"300/stat": makeStat(300, "node-MainThread", { utime: 5, stime: 5, starttime: 30, rss: 3000 }),
		"300/cmdline": cmdline("/usr/bin/node", "/home/x/pi-roam/dist/worker.js"),
	});
	await mkdir(path.join(procRoot, "300", "fd"), { recursive: true });
	await symlink(
		"/home/pi_agent/.local/share/pi/pis/default/workers/sess-b/store.sqlite",
		path.join(procRoot, "300", "fd", "23"),
	);

	const storePath = path.join(dir, "store.sqlite");
	const db = new DatabaseSync(storePath);
	try {
		db.exec(
			`CREATE TABLE "pi.sessions.store:pi.sessions.agents" ("agentThing" TEXT, "session" TEXT, "model" TEXT, "location" TEXT, "run" TEXT, "pending" INTEGER, "lastMessageAt" INTEGER)`,
		);
		db.exec(
			`CREATE TABLE "pi.sessions.store:pi.sessions.conversations" ("agentThing" TEXT, "conversation" TEXT, "run" TEXT, "lastActivityAt" INTEGER, "archived" INTEGER, "subagent" INTEGER)`,
		);
		db.exec(
			`CREATE TABLE "pi.things.store:pi.things.workspaces" ("workspace" TEXT, "kind" TEXT, "name" TEXT, "parent" TEXT, "archived" INTEGER)`,
		);
		db.exec(
			`CREATE TABLE "pi.things.store:pi.things.things" ("thing" TEXT, "kind" TEXT, "name" TEXT, "archivedAt" INTEGER)`,
		);
		const insertAgent = db.prepare(`INSERT INTO "pi.sessions.store:pi.sessions.agents" VALUES (?, ?, ?, ?, ?, ?, ?)`);
		insertAgent.run(
			"agent-a",
			"sess-a",
			JSON.stringify({ provider: "prov-a", model: "m-1", thinking: "medium" }),
			JSON.stringify({ folder: "/tmp/proj-a" }),
			JSON.stringify({
				kind: "busy",
				work: { startedAt: 1000, rounds: 3, step: { kind: "tools", names: ["codemode"] } },
			}),
			1,
			5000,
		);
		insertAgent.run(
			"agent-b",
			"sess-b",
			JSON.stringify({ provider: "prov-b", model: "m-2" }),
			JSON.stringify({ folder: "/tmp/proj-b" }),
			JSON.stringify({ kind: "idle" }),
			0,
			4000,
		);
		insertAgent.run("agent-c", "sess-c", "{}", "{}", JSON.stringify({ kind: "idle" }), 0, 3000);
		const insertConv = db.prepare(
			`INSERT INTO "pi.sessions.store:pi.sessions.conversations" VALUES (?, ?, ?, ?, ?, ?)`,
		);
		insertConv.run(
			"agent-a",
			"1",
			JSON.stringify({
				kind: "busy",
				work: { startedAt: 1000, rounds: 3, step: { kind: "tools", names: ["codemode"] } },
			}),
			5000,
			0,
			0,
		);
		insertConv.run("agent-a", "2", JSON.stringify({ kind: "idle" }), 4500, 0, 1);
		insertConv.run("agent-b", "1", JSON.stringify({ kind: "idle" }), 4000, 0, 0);
		insertConv.run("agent-c", "1", JSON.stringify({ kind: "idle" }), 3000, 0, 0);
		const insertWs = db.prepare(`INSERT INTO "pi.things.store:pi.things.workspaces" VALUES (?, ?, ?, ?, ?)`);
		insertWs.run("sess-a", "pi.sessions.session", "Build feature X", "proj-1", 0);
		insertWs.run("sess-b", "pi.sessions.session", "Chat", "proj-1", 0);
		insertWs.run("sess-c", "pi.sessions.session", "Old", "proj-1", 1);
		insertWs.run("proj-1", "pi.coding.project", "My Project", "", 0);
		const insertThing = db.prepare(`INSERT INTO "pi.things.store:pi.things.things" VALUES (?, ?, ?, ?)`);
		insertThing.run("prov-a", "pi.providers.compatible", "synthetic", 0);
		insertThing.run("prov-b", "pi.providers.opencode-go", "OpenCode Go", 0);
		insertThing.run("agent-a", "pi.sessions.agent", "Agent", 0);
		insertThing.run("agent-b", "pi.sessions.agent", "Agent", 0);
		insertThing.run("agent-c", "pi.sessions.agent", "Agent", 1234);
	} finally {
		db.close();
	}
	return { procRoot, storePath, dir };
}

it("samples host health across two reads: CPU deltas, network rates, process CPU, history", async (t) => {
	const fixture = await makeFixture();
	t.after(() => rm(fixture.dir, { recursive: true, force: true }));
	let clockMs = 1_700_000_000_000;
	const sampler = new HostSampler();
	const first = await sampler.collect({
		procRoot: fixture.procRoot,
		storePath: fixture.storePath,
		now: () => clockMs,
		warmupMs: 0,
	});
	assert.equal(first.ok, true, first.error);
	assert.equal(first.cpu.cores, 2);
	assert.equal(first.cpu.usagePercent, 0, "first sample has no previous counters yet");
	assert.equal(first.cpu.model, "Fixture CPU 9000");
	assert.equal(first.cpu.load1, 0.5);
	assert.equal(first.cpu.procsTotal, 3, "three processes with a command line");
	assert.equal(first.memory.usedPercent, 37.5);
	assert.equal(first.disks.length, 1);
	assert.equal(first.disks[0]?.mount, path.join(fixture.dir, "data"));
	assert.equal(first.disks[0]?.fsType, "ext4");
	assert.ok((first.disks[0]?.totalBytes ?? 0) > 0);
	assert.equal(first.network.interfaces.length, 1);
	assert.equal(first.network.interfaces[0]?.name, "eth0");
	assert.equal(first.network.rxRateBps, 0);
	assert.equal(first.history.length, 1);
	assert.equal(first.historyWindowMs, 0);
	assert.equal(first.uptimeSec, 12346);

	// A process list never carries the raw token from the command line.
	assert.equal(JSON.stringify(first.processes).includes("supersecretvalue"), false);
	const tool = first.processes.topMem.find((p) => p.pid === 200);
	assert.ok(tool !== undefined);
	assert.match(tool.command, /--token …/);

	// The worker (pid 300) is joined to session sess-b with its title label.
	assert.ok(
		first.processes.topMem.some((p) => p.pid === 300 && p.label === "Pi worker · Chat" && p.kind === "pi-worker"),
	);

	// Agents: busy A, loaded-idle B, archived C hidden and counted.
	assert.equal(first.agents.length, 2);
	assert.equal(first.agentCounts.busy, 1);
	assert.equal(first.agentCounts.idle, 1);
	assert.equal(first.agentCounts.archived, 1);
	const agentA = first.agents.find((a) => a.session === "sess-a");
	assert.ok(agentA !== undefined);
	assert.equal(agentA.status, "busy");
	assert.equal(agentA.title, "Build feature X");
	assert.equal(agentA.project, "My Project");
	assert.equal(agentA.folder, "/tmp/proj-a");
	assert.equal(agentA.provider, "synthetic");
	assert.equal(agentA.model, "m-1");
	assert.equal(agentA.activity, "tools: codemode");
	assert.equal(agentA.rounds, 3);
	assert.equal(agentA.busySinceMs, 1000);
	assert.equal(agentA.pending, 1);
	assert.equal(agentA.subagents, 1);
	assert.equal(agentA.running, false);
	const agentB = first.agents.find((a) => a.session === "sess-b");
	assert.ok(agentB !== undefined);
	assert.equal(agentB.status, "idle");
	assert.equal(agentB.provider, "OpenCode Go");
	assert.equal(agentB.running, true);
	assert.equal(agentB.workerPid, 300);
	assert.equal(agentB.workerMemBytes, 3000 * 4096);

	// Advance the fixture two seconds and sample again: deltas become percents and rates.
	clockMs += 2000;
	await writeProc(fixture.procRoot, {
		stat: STAT_2,
		"net/dev": NET_2,
		"100/stat": makeStat(100, "node", { utime: 250, stime: 100, starttime: 10, rss: 1000 }),
	});
	const second = await sampler.collect({
		procRoot: fixture.procRoot,
		storePath: fixture.storePath,
		now: () => clockMs,
		warmupMs: 0,
	});
	assert.equal(second.ok, true, second.error);
	assert.equal(second.cpu.usagePercent, 16.7); // 150 busy of 900 total ticks
	assert.deepEqual(second.cpu.perCore, [16.7, 16.7]);
	assert.equal(second.cpu.procsRunning, 3);
	assert.equal(second.network.rxRateBps, 1000);
	assert.equal(second.network.txRateBps, 500);
	assert.equal(second.network.interfaces.length, 2);
	assert.equal(second.network.interfaces[0]?.name, "eth0");
	assert.equal(second.network.interfaces[0]?.rxRateBps, 1000);
	const proc100 = second.processes.topCpu.find((p) => p.pid === 100);
	assert.ok(proc100 !== undefined);
	assert.equal(proc100.cpuPercent, 100); // 200 ticks (2s of one core) in 2s
	assert.equal(second.history.length, 2);
	assert.equal(second.historyWindowMs, 2000);
	assert.equal(second.history[1]?.rxBps, 1000);
});

it("reports a clean error when /proc cannot be read", async () => {
	const sampler = new HostSampler();
	const info = await sampler.collect({ procRoot: "/nonexistent-proc-root", storePath: null, warmupMs: 0 });
	assert.equal(info.ok, false);
	assert.match(info.error, /stat/);
	assert.deepEqual(info.disks, []);
	assert.deepEqual(info.agents, []);
});

it("reads an empty or missing session store without throwing", () => {
	const empty = readSessionStore(null);
	assert.deepEqual(empty.agents, []);
	assert.equal(empty.workspaces.size, 0);
	const agents = buildAgents(empty, [], 1000);
	assert.deepEqual(agents.agents, []);
});

it("shows a worker with no live agent row as an idle agent", () => {
	const empty = readSessionStore(null);
	const { agents, counts } = buildAgents(empty, [{ pid: 77, memBytes: 4096, cpuPercent: 0, session: "" }], 5000);
	assert.equal(agents.length, 1);
	assert.equal(agents[0]?.status, "idle");
	assert.equal(agents[0]?.workerPid, 77);
	assert.equal(counts.idle, 1);
});
