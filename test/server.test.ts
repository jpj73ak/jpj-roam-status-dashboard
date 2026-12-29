// Tests for the update-log parser, duration formatting and the read-only live collector.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, it } from "node:test";
import {
	collectOpenCodeGo,
	collectSnapshot,
	collectSynthetic,
	OPENCODE_GO_MODELS_URL,
	OPENCODE_GO_USAGE_URL,
	resolveKeyTemplate,
	SYNTHETIC_MODELS_URL,
	SYNTHETIC_QUOTAS_URL,
	UPDATE_LOG_PATH,
} from "../collect.ts";
import { type DashboardSnapshot, UpdateDashboard } from "../contract.ts";
import { formatUptime, isFailureLine, parseOpenCodeGoUsage, parseUpdateRuns } from "../parse.ts";
import serverFacet from "../server.ts";

const PASS_RUN = [
	"[Sun Dec 27 03:00:01 UTC 2026] Updating Pi CLI...",
	"Checking for updates...",
	"pi is already up to date (1.12.0). 0 errors",
	"[Sun Dec 27 03:00:15 UTC 2026] Updating Pi Roam...",
	"Installing pi-roam 1.12.0...",
	"npm warn deprecated some-package: old",
	"Pi Roam installed.",
	"[Sun Dec 27 03:00:31 UTC 2026] Update complete.",
].join("\n");

const FAIL_RUN = [
	"[Sun Jan  3 03:00:01 UTC 2026] Updating Pi CLI...",
	"npm ERR! code E404",
	"npm ERR! 404 Not Found - GET https://registry.npmjs.org/pi",
	"[Sun Jan  3 03:00:20 UTC 2026] Updating Pi Roam...",
	"curl: (22) The requested URL returned error: 404",
	"[Sun Jan  3 03:00:22 UTC 2026] Update complete.",
].join("\n");

it("parses multiple runs, timestamps and pass/fail status", () => {
	const { runs, lineCount } = parseUpdateRuns(`${PASS_RUN}\n\n${FAIL_RUN}\n`);
	assert.equal(runs.length, 2);
	assert.equal(lineCount, 15);
	assert.equal(runs[0].number, 1);
	assert.equal(runs[0].status, "pass");
	assert.equal(runs[0].completed, true);
	assert.equal(runs[0].cliStep, "pass");
	assert.equal(runs[0].roamStep, "pass");
	assert.equal(runs[0].durationMs, 30_000);
	assert.equal(runs[0].startedAt, "Sun Dec 27 03:00:01 UTC 2026");
	assert.ok(runs[0].startedMs !== null);

	assert.equal(runs[1].status, "fail");
	assert.equal(runs[1].completed, true);
	assert.equal(runs[1].cliStep, "fail");
	assert.equal(runs[1].roamStep, "fail");
	assert.ok(runs[1].failures.some((line) => line.includes("npm ERR!")));
	assert.match(runs[1].summary, /Failure:/);
});

it("marks runs without a completion marker as failed/incomplete", () => {
	const partial = ["[Sun Jan 10 03:00:01 UTC 2026] Updating Pi CLI...", "Updating..."].join("\n");
	const { runs } = parseUpdateRuns(partial);
	assert.equal(runs.length, 1);
	assert.equal(runs[0].status, "fail");
	assert.equal(runs[0].completed, false);
	assert.match(runs[0].summary, /Incomplete run/);
});

it("handles empty logs and logs without update-pi.sh markers", () => {
	assert.deepEqual(parseUpdateRuns("").runs, []);
	assert.deepEqual(parseUpdateRuns("\n").lineCount, 0);
	const manual = parseUpdateRuns("some installer output\nDone.");
	assert.equal(manual.runs.length, 1);
	assert.equal(manual.runs[0].status, "fail");
});

it("ignores benign warnings and zero-error summaries when detecting failures", () => {
	assert.equal(isFailureLine("npm warn deprecated foo@1.0.0"), false);
	assert.equal(isFailureLine("Found 0 errors"), false);
	assert.equal(isFailureLine("0 failed, 12 passed"), false);
	assert.equal(isFailureLine("npm ERR! code EACCES"), true);
	assert.equal(isFailureLine("sh: 1: pi: not found"), true);
});

it("formats uptime durations", () => {
	assert.equal(formatUptime(45), "45s");
	assert.equal(formatUptime(125), "2m 5s");
	assert.equal(formatUptime(5005), "1h 23m 25s");
	assert.equal(formatUptime(90_061), "1d 1h 1m");
});

it("collects a live read-only snapshot from this VPS", async () => {
	const snap = await collectSnapshot();
	assert.equal(snap.loaded, true);
	assert.equal(snap.log.path, UPDATE_LOG_PATH);
	assert.equal(snap.log.path, "/home/pi_agent/pi-update.log");
	assert.equal(snap.openCodeGo.configured, true);
	assert.equal(snap.openCodeGo.ok, true, snap.openCodeGo.error);
	assert.equal(snap.synthetic.configured, true);
	assert.equal(snap.synthetic.ok, true, snap.synthetic.error);
	// Host health comes from /proc: real CPUs, memory, a filesystem and at least one history point.
	assert.equal(snap.hostInfo.ok, true, snap.hostInfo.error);
	assert.ok(snap.hostInfo.cpu.cores >= 1);
	assert.ok(snap.hostInfo.cpu.usagePercent >= 0 && snap.hostInfo.cpu.usagePercent <= 100);
	assert.ok(snap.hostInfo.memory.totalBytes > 0);
	assert.ok(snap.hostInfo.memory.usedPercent > 0 && snap.hostInfo.memory.usedPercent <= 100);
	assert.ok(snap.hostInfo.disks.length >= 1);
	assert.ok(snap.hostInfo.history.length >= 1);
	assert.ok(snap.hostInfo.processes.topMem.length >= 1);
});

it("collects live Synthetic quotas and the Go plan model catalog read-only", async () => {
	const synth = await collectSynthetic();
	assert.equal(synth.configured, true);
	assert.equal(synth.ok, true, synth.error);
	assert.equal(synth.plan, "Go subscription");
	const weekly = synth.windows.find((w) => w.id === "planWeekly");
	assert.ok(weekly !== undefined);
	assert.ok(weekly.usedPercent >= 0 && weekly.usedPercent <= 100);
	assert.notEqual(weekly.resetsAt, "");
	assert.ok(synth.windows.some((w) => w.id === "subscription"));
	assert.equal(synth.modelsLive, true);
	assert.equal(synth.models.length, 9);
	const deepseek = synth.models.find((m) => m.slug === "deepseek-ai/DeepSeek-V4.1-Flash-1214");
	assert.ok(deepseek !== undefined);
	assert.equal(deepseek.goTokensPerMonth, 811e6);
	assert.ok(deepseek.aliases.includes("syn:large:text"));
	assert.ok(deepseek.piMonthRequests >= 0);
});

it("collects Synthetic quotas from a stubbed API and never leaks the key into the snapshot", async () => {
	const models = {
		data: [
			{
				id: "hf:zai-org/GLM-5.3",
				display_name: "GLM 5.3",
				hugging_face_id: "zai-org/GLM-5.3",
				description: "Live GLM description",
				context_length: 524288,
				max_output_length: 65536,
				pricing: { prompt: "$0.0000014", completion: "$0.0000044", input_cache_reads: "$0.00000026" },
			},
		],
	};
	const urls: string[] = [];
	const fetchImpl = (async (url: string | URL | Request) => {
		const href = String(url);
		urls.push(href);
		if (href === SYNTHETIC_QUOTAS_URL) {
			return new Response(
				JSON.stringify({
					subscription: { limit: 500, requests: 25, renewsAt: "2026-12-29T05:30:20.919Z" },
					planWeeklyLimit: { nextRegenAt: "2026-12-29T02:56:24.000Z", percentRemaining: 90, nextRegenPercent: 2 },
				}),
				{ status: 200 },
			);
		}
		if (href === SYNTHETIC_MODELS_URL) return new Response(JSON.stringify(models), { status: 200 });
		return new Response("not found", { status: 404 });
	}) as typeof fetch;
	const synth = await collectSynthetic({
		fetchImpl,
		env: { SYNTHETIC_API_KEY: "syn_secret_key" },
		modelsJsonPaths: [],
		authJsonPaths: [],
		storePaths: [],
		workerStorePaths: [],
	});
	assert.equal(synth.configured, true);
	assert.equal(synth.ok, true, synth.error);
	assert.deepEqual(urls.sort(), [SYNTHETIC_MODELS_URL, SYNTHETIC_QUOTAS_URL].sort());
	assert.equal(synth.plan, "Go subscription");
	const weekly = synth.windows.find((w) => w.id === "planWeekly");
	assert.equal(weekly?.usedPercent, 10);
	const sub = synth.windows.find((w) => w.id === "subscription");
	assert.equal(sub?.used, 25);
	assert.equal(sub?.usedPercent, 5);
	assert.equal(synth.modelsLive, true);
	assert.equal(synth.models[0]?.slug, "zai-org/GLM-5.3");
	assert.equal(synth.models[0]?.goTokensPerMonth, 74.4e6);
	assert.equal(synth.models[0]?.description, "Live GLM description");
	assert.ok(!JSON.stringify(synth).includes("syn_secret_key"));

	// A failing API surfaces the HTTP status, still without the key.
	const failing = await collectSynthetic({
		fetchImpl: (async () =>
			new Response(JSON.stringify({ error: "invalid api key" }), { status: 401 })) as typeof fetch,
		env: { SYNTHETIC_API_KEY: "syn_secret_key" },
		modelsJsonPaths: [],
		authJsonPaths: [],
		storePaths: [],
		workerStorePaths: [],
	});
	assert.equal(failing.ok, false);
	assert.equal(failing.configured, true);
	assert.match(failing.error, /HTTP 401/);
	assert.ok(!JSON.stringify(failing).includes("syn_secret_key"));
	assert.equal(failing.models.length, 9); // reference fallback

	// No key anywhere: reported as not configured, not as an error.
	const unconfigured = await collectSynthetic({
		fetchImpl,
		env: {},
		modelsJsonPaths: [],
		authJsonPaths: [],
		storePaths: [],
		workerStorePaths: [],
	});
	assert.equal(unconfigured.configured, false);
	assert.equal(unconfigured.ok, false);
	assert.equal(unconfigured.error, "");
});

it("reads log mtime and parses runs from a fixture file without touching the real log", async () => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "ops-update-dash-test-"));
	after(() => rm(dir, { recursive: true, force: true }));
	const file = path.join(dir, "pi-update.log");
	await writeFile(file, `${PASS_RUN}\n${FAIL_RUN}\n`, "utf8");
	const snap = await collectSnapshot(file);
	assert.equal(snap.log.exists, true);
	assert.equal(snap.log.sizeBytes !== null && snap.log.sizeBytes > 0, true);
	assert.ok(snap.log.mtimeMs !== null);
	assert.notEqual(snap.log.mtimeIso, "");
	assert.equal(snap.log.runs.length, 2);
});

it("serves the snapshot and refreshes it through the remote object's methods", async () => {
	const servedAll: { Type: unknown; factory: (...args: never[]) => unknown; options: { admit?: unknown } }[] = [];
	const fakeHost = {
		serve: (Type: unknown, factory: (...args: never[]) => unknown, options: { admit?: unknown } = {}) => {
			servedAll.push({ Type, factory, options });
		},
	};
	serverFacet.setup(fakeHost as never, { contribute: () => {} } as never);
	const served = servedAll.find((entry) => entry.Type === UpdateDashboard);
	assert.ok(served !== undefined);
	assert.equal(served.Type, UpdateDashboard);
	assert.equal(typeof served.options.admit, "function");

	let current: DashboardSnapshot | undefined;
	let onLive: (() => void) | undefined;
	const fakeSelf = {
		writable: (initial: DashboardSnapshot) => {
			current = initial;
			return {
				set: (next: DashboardSnapshot) => {
					current = next;
				},
			};
		},
		derive: (_sources: unknown[], compute: (values: unknown[]) => unknown) => ({
			read: () => compute([current]),
		}),
		onLive: (fn: () => void) => {
			onLive = fn;
		},
	};
	const factory = served.factory as unknown as (...args: unknown[]) => unknown;
	const impl = factory({}, {}, {}, fakeSelf) as {
		snapshot: { read: () => DashboardSnapshot };
		refresh: () => Promise<DashboardSnapshot>;
	};
	assert.equal(impl.snapshot.read().loaded, false);
	const refreshed = await impl.refresh();
	assert.equal(refreshed.loaded, true);
	assert.equal(impl.snapshot.read().loaded, true);
	onLive?.();
});

const GO_USAGE_BODY = {
	usage: {
		rolling: { status: "ok", percent: 34, resetsAt: "2026-12-27T06:11:40.000Z" },
		weekly: { status: "ok", percent: 43.25, resetsAt: "2026-12-28T00:00:00.000Z" },
		monthly: { status: "rate-limited", percent: 100, resetsAt: "2027-01-23T20:51:03.000Z" },
	},
};

it("parses OpenCode Go usage windows and rejects malformed payloads", () => {
	const parsed = parseOpenCodeGoUsage(GO_USAGE_BODY);
	assert.equal(parsed.rolling.percent, 34);
	assert.equal(parsed.weekly.percent, 43.3);
	assert.equal(parsed.weekly.resetsAt, "2026-12-28T00:00:00.000Z");
	assert.equal(parsed.monthly.status, "rate-limited");
	assert.throws(() => parseOpenCodeGoUsage({}), /usage windows/);
	assert.throws(
		() => parseOpenCodeGoUsage({ usage: { ...GO_USAGE_BODY.usage, rolling: { percent: "high" } } }),
		/invalid rolling/,
	);
});

it("resolves $VAR key templates without touching !command values", () => {
	assert.equal(resolveKeyTemplate("$OPENCODE_API_KEY", { OPENCODE_API_KEY: "oc_sk_env" }), "oc_sk_env");
	assert.equal(resolveKeyTemplate(`pre-\${A}-$B-$$`, { A: "1", B: "2" }), "pre-1-2-$");
	assert.equal(resolveKeyTemplate("!cat keyfile", {}), "");
});

it("collects OpenCode Go usage via OPENCODE_API_KEY and never exposes the key on errors", async () => {
	const seenUrls: string[] = [];
	let seenAuth = "";
	const ok = await collectOpenCodeGo({
		storePaths: [],
		env: { OPENCODE_API_KEY: "oc_sk_test_secret" },
		fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
			seenUrls.push(String(url));
			seenAuth = String((init?.headers as Record<string, string>).Authorization);
			return new Response(JSON.stringify(GO_USAGE_BODY), { status: 200 });
		}) as typeof fetch,
	});
	assert.equal(seenUrls[0], OPENCODE_GO_USAGE_URL);
	assert.ok(seenUrls.includes(OPENCODE_GO_MODELS_URL));
	assert.equal(
		ok.models.length,
		34,
		"falls back to the 34-model reference catalog when /models payload is not a model list",
	);
	assert.equal(seenAuth, "Bearer oc_sk_test_secret");
	assert.equal(ok.configured, true);
	assert.equal(ok.ok, true);
	assert.equal(ok.rolling.percent, 34);
	assert.equal(ok.monthly.status, "rate-limited");
	assert.equal(JSON.stringify(ok).includes("oc_sk_test_secret"), false);

	const denied = await collectOpenCodeGo({
		storePaths: [],
		env: { OPENCODE_API_KEY: "oc_sk_test_secret" },
		fetchImpl: (async () =>
			new Response('{"error":{"message":"Invalid credential for oc_sk_test_secret"}}', {
				status: 401,
			})) as typeof fetch,
	});
	assert.equal(denied.configured, true);
	assert.equal(denied.ok, false);
	assert.match(denied.error, /HTTP 401/);
	assert.equal(denied.error.includes("oc_sk_test_secret"), false, "error redacts the API key");

	let called = false;
	const unconfigured = await collectOpenCodeGo({
		storePaths: [],
		env: {},
		fetchImpl: (async () => {
			called = true;
			return new Response("{}");
		}) as typeof fetch,
	});
	assert.equal(unconfigured.configured, false);
	assert.equal(unconfigured.ok, false);
	assert.equal(called, false);
});

it("reads the OpenCode Go credential through readSecret from a provider store.sqlite row", async (t) => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "ops-dash-go-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const dbFile = path.join(dir, "store.sqlite");
	const db = new DatabaseSync(dbFile);
	try {
		db.exec(
			'CREATE TABLE "pi.providers.model-providers:pi.providers.model-providers" ("provider" TEXT, "providerType" TEXT, "token" TEXT, "keyFrom" TEXT, "keyValue" TEXT, "failedAt" INTEGER)',
		);
		db.prepare(
			'INSERT INTO "pi.providers.model-providers:pi.providers.model-providers" ("provider", "providerType", "token", "keyFrom", "keyValue", "failedAt") VALUES (?, ?, ?, ?, ?, 0)',
		).run("thing-123", "opencode-go", "tok-abc", "secret", "");
	} finally {
		db.close();
	}
	let gotThing = "";
	let gotToken = "";
	let orgHeader = "";
	const info = await collectOpenCodeGo({
		storePaths: [dbFile],
		env: {},
		readSecret: async (thing, token) => {
			gotThing = thing;
			gotToken = token;
			return new TextEncoder().encode(
				JSON.stringify({ type: "api_key", key: "oc_sk_from_secret", metadata: { orgID: "org-9" } }),
			);
		},
		fetchImpl: (async (_url: unknown, init?: RequestInit) => {
			orgHeader = String((init?.headers as Record<string, string>)["x-opencode-org-id"]);
			return new Response(JSON.stringify(GO_USAGE_BODY), { status: 200 });
		}) as typeof fetch,
	});
	assert.equal(gotThing, "thing-123");
	assert.equal(gotToken, "tok-abc");
	assert.equal(orgHeader, "org-9");
	assert.equal(info.ok, true, info.error);
	assert.equal(info.rolling.percent, 34);
});

it("decrypts a file-vault credential locally without sending the key into the snapshot", async (t) => {
	const { createCipheriv, randomBytes } = await import("node:crypto");
	const dir = await mkdtemp(path.join(os.tmpdir(), "ops-dash-vault-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const pisDir = path.join(dir, "pis");
	const dataDir = path.join(pisDir, "testpi");
	const storeFile = path.join(dataDir, "server", "store.sqlite");
	const { mkdirSync } = await import("node:fs");
	mkdirSync(path.dirname(storeFile), { recursive: true });
	const key = randomBytes(32);
	const vault = "vault-thing-id";
	const scope = createHash("sha256").update(vault).digest("hex");
	const keyDir = path.join(pisDir, `.testpi.secrets-key-${scope}`);
	mkdirSync(keyDir, { recursive: true });
	const keyFile = path.join(keyDir, "key");
	await writeFile(keyFile, Buffer.concat([Buffer.from([0x50, 0x34, 0x53, 0x4b, 0x01]), key]));

	const plaintext = JSON.stringify({ type: "api_key", key: "oc_sk_vault_test" });
	const nonce = randomBytes(12);
	const aad = Buffer.from(JSON.stringify(["pi.secrets.v1", "tok-1", "thing-1", vault]), "utf8");
	const cipher = createCipheriv("aes-256-gcm", key, nonce);
	cipher.setAAD(aad);
	const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
	const tag = cipher.getAuthTag();

	const db = new DatabaseSync(storeFile);
	try {
		db.exec(
			'CREATE TABLE "pi.providers.model-providers:pi.providers.model-providers" ("provider" TEXT, "providerType" TEXT, "token" TEXT, "keyFrom" TEXT, "keyValue" TEXT, "failedAt" INTEGER)',
		);
		db.prepare(
			'INSERT INTO "pi.providers.model-providers:pi.providers.model-providers" ("provider", "providerType", "token", "keyFrom", "keyValue", "failedAt") VALUES (?, ?, ?, ?, ?, 0)',
		).run("thing-1", "opencode-go", "tok-1", "secret", "");
		db.exec(
			'CREATE TABLE "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" ("token" TEXT, "thing" TEXT, "vault" TEXT, "nonce" TEXT, "ciphertext" TEXT, "tag" TEXT)',
		);
		db.prepare(
			'INSERT INTO "pi.secrets.encrypted-value-store:pi.secrets.encrypted-values" ("token", "thing", "vault", "nonce", "ciphertext", "tag") VALUES (?, ?, ?, ?, ?, ?)',
		).run("tok-1", "thing-1", vault, nonce.toString("base64"), ct.toString("base64"), tag.toString("base64"));
	} finally {
		db.close();
	}
	key.fill(0);

	let authHeader = "";
	const info = await collectOpenCodeGo({
		storePaths: [storeFile],
		env: {},
		fetchImpl: (async (_url: unknown, init?: RequestInit) => {
			authHeader = String((init?.headers as Record<string, string>).Authorization);
			return new Response(JSON.stringify(GO_USAGE_BODY), { status: 200 });
		}) as typeof fetch,
	});
	assert.equal(authHeader, "Bearer oc_sk_vault_test");
	assert.equal(info.ok, true, info.error);
	assert.equal(JSON.stringify(info).includes("oc_sk_vault_test"), false);
});
