// Pure parsers for pi-update.log and OpenCode Go usage payloads, plus duration formatting. No I/O and no Node-only
// imports, so server code, tests and the page can all share them.

import type { GoUsageWindow, UpdateRun } from "./contract.ts";

/** Validates and normalizes OpenCode Go's `GET /zen/go/v1/usage` payload's three windows. */
export function parseOpenCodeGoUsage(payload: unknown): {
	rolling: GoUsageWindow;
	weekly: GoUsageWindow;
	monthly: GoUsageWindow;
} {
	const usage = (payload as { usage?: Record<string, unknown> } | null)?.usage;
	if (usage === undefined || usage === null || typeof usage !== "object") {
		throw new Error("OpenCode Go usage response did not include usage windows");
	}
	const windowOf = (name: string): GoUsageWindow => {
		const raw = usage[name] as { status?: unknown; percent?: unknown; resetsAt?: unknown } | undefined;
		if (
			raw === undefined ||
			raw === null ||
			typeof raw !== "object" ||
			typeof raw.status !== "string" ||
			typeof raw.percent !== "number" ||
			!Number.isFinite(raw.percent) ||
			typeof raw.resetsAt !== "string" ||
			Number.isNaN(Date.parse(raw.resetsAt))
		) {
			throw new Error(`OpenCode Go usage response has an invalid ${name} window`);
		}
		return {
			status: raw.status,
			percent: Math.min(100, Math.max(0, Math.round(raw.percent * 10) / 10)),
			resetsAt: new Date(Date.parse(raw.resetsAt)).toISOString(),
		};
	};
	return { rolling: windowOf("rolling"), weekly: windowOf("weekly"), monthly: windowOf("monthly") };
}

const MAX_RUN_BLOCK_CHARS = 30_000;
const MAX_FAILURES_PER_RUN = 25;

type BracketDate = { stamp: string; rest: string; ms: number | null; iso: string };

/** Parses a leading `[date]` marker written by update-pi.sh's `echo "[$(date)] …"`. */
export function bracketDate(line: string): BracketDate | null {
	const match = /^\[([^\]]+)\]\s*(.*)$/.exec(line.trim());
	if (match === null) return null;
	const stamp = match[1].trim();
	const ms = parseTimeMs(stamp);
	return { stamp, rest: match[2].trim(), ms, iso: ms === null ? "" : new Date(ms).toISOString() };
}

export function parseTimeMs(text: string): number | null {
	const trimmed = text.trim();
	if (trimmed === "") return null;
	let ms = Date.parse(trimmed);
	if (Number.isNaN(ms) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed)) {
		ms = Date.parse(`${trimmed.replace(" ", "T")}Z`);
	}
	return Number.isNaN(ms) ? null : ms;
}

/** Last timestamped bracket line's date in a block, used when a run has no completion marker. */
function lastBracketDate(lines: readonly string[]): BracketDate | null {
	for (let i = lines.length - 1; i >= 0; i -= 1) {
		const found = bracketDate(lines[i]);
		if (found !== null) return found;
	}
	return null;
}

function firstBracketDate(lines: readonly string[]): BracketDate | null {
	for (const line of lines) {
		const found = bracketDate(line);
		if (found !== null) return found;
	}
	return null;
}

/**
 * True when a log line looks like an update failure. `update-pi.sh` runs its steps with `|| true`, so cron's log
 * never records exit codes: the text itself has to carry the failure signal.
 */
export function isFailureLine(line: string): boolean {
	const text = line.trim();
	if (text === "") return false;
	// Benign summaries such as "0 errors" or "0 failed".
	if (/\b(?:0 errors?|0 failed|no errors?|without errors?)\b/i.test(text)) return false;
	return (
		/\bnpm (?:ERR!|error)(?=\s|$)/i.test(text) ||
		/\bcommand not found\b/i.test(text) ||
		/\b(?:sh|bash|dash|zsh):\s+(?:\d+:\s*)?[^\s:]+:\s+(?:command\s+)?not found\b/i.test(text) ||
		/(?:^|\s|:)\/[^\s:]*:\s+(?:line \d+:\s+)?[^\s:]+: not found/i.test(text) ||
		/\bcurl: \(\d+\)/i.test(text) ||
		/\bEACCES\b|\bENOENT\b|\bENOTFOUND\b|\bETIMEDOUT\b|\bECONNREFUSED\b|\bECONNRESET\b|\bEADDRINUSE\b|\bEPERM\b/.test(
			text,
		) ||
		/\b(?:fatal|failure|failed|error)\b/i.test(text) ||
		/\bexit(?:ed)?\s+(?:with\s+)?(?:code|status)\s+[1-9]\d*\b/i.test(text) ||
		/\bHTTP\/\S*\s+[45]\d\d\b/.test(text) ||
		/returned error:\s*[45]\d\d/i.test(text) ||
		/\bTraceback \(most recent call last\)/.test(text)
	);
}

function failureLinesOf(lines: readonly string[]): string[] {
	const out: string[] = [];
	for (const line of lines) {
		const trimmed = line.trim();
		if (trimmed === "") continue;
		// Skip the run's own marker lines.
		if (/^Updating Pi CLI\b/i.test(trimmed) || /^Updating Pi Roam\b/i.test(trimmed)) continue;
		if (isFailureLine(trimmed) && !out.includes(trimmed)) out.push(trimmed);
	}
	return out;
}

function capBlock(block: string): string {
	if (block.length <= MAX_RUN_BLOCK_CHARS) return block;
	return `… [earlier lines of this run omitted] …\n${block.slice(-MAX_RUN_BLOCK_CHARS)}`;
}

function isStepLine(line: string, label: "cli" | "roam"): boolean {
	const b = bracketDate(line);
	const text = b === null ? line.trim() : b.rest;
	return label === "cli" ? /^Updating Pi CLI\b/i.test(text) : /^Updating Pi Roam\b/i.test(text);
}

function isCompleteLine(line: string): boolean {
	const b = bracketDate(line);
	const text = b === null ? line.trim() : b.rest;
	return /^Update complete\b/i.test(text);
}

/**
 * Splits pi-update.log into update runs. A run starts at each `Updating Pi CLI` marker (from update-pi.sh) and ends
 * at the next run's start (or EOF). Logs without markers (manual runs, partial tails) become one run.
 */
export function parseUpdateRuns(raw: string): { runs: UpdateRun[]; lineCount: number } {
	const normalized = raw.replace(/\r\n?/g, "\n");
	const allLines = normalized.split("\n");
	if (allLines.at(-1) === "") allLines.pop();
	const lineCount = allLines.length;
	if (raw.trim() === "") return { runs: [], lineCount: 0 };

	const starts: number[] = [];
	for (let i = 0; i < allLines.length; i += 1) {
		if (isStepLine(allLines[i], "cli")) starts.push(i);
	}
	if (starts.length === 0) starts.push(0);

	const runs: UpdateRun[] = [];
	for (let index = 0; index < starts.length; index += 1) {
		const start = starts[index];
		const end = index + 1 < starts.length ? starts[index + 1] : allLines.length;
		const slice = allLines.slice(start, end);
		// Trim trailing blank separator lines between cron runs.
		while (slice.length > 0 && slice.at(-1)?.trim() === "") slice.pop();
		if (slice.length === 0) continue;

		const first = bracketDate(slice[0]) ?? firstBracketDate(slice);
		const completedLine = slice.find(isCompleteLine);
		const completed = completedLine !== undefined;
		const completedBracket = completedLine === undefined ? null : bracketDate(completedLine);
		const lastStamp = lastBracketDate(slice);
		const finished = completedBracket ?? lastStamp;

		const roamMarkerIdx = slice.findIndex((line) => isStepLine(line, "roam"));
		const reachedRoam = roamMarkerIdx !== -1;
		const cliSlice = reachedRoam ? slice.slice(0, roamMarkerIdx) : slice;
		const roamSlice = reachedRoam ? slice.slice(roamMarkerIdx) : [];

		const failures = failureLinesOf(slice);
		const cliFailures = failureLinesOf(cliSlice);
		const roamFailures = failureLinesOf(roamSlice);

		const cliStep = cliFailures.length > 0 || !completed ? "fail" : "pass";
		const roamStep = !reachedRoam ? "skipped" : roamFailures.length > 0 || !completed ? "fail" : "pass";
		const pass = completed && failures.length === 0 && cliFailures.length === 0 && roamFailures.length === 0;

		const startedMs = first?.ms ?? null;
		const finishedMs = finished?.ms ?? null;
		let summary: string;
		if (pass) {
			summary = "Update completed cleanly for Pi CLI and Pi Roam.";
		} else if (failures.length > 0) {
			const shown = failures.slice(0, MAX_FAILURES_PER_RUN);
			const extra = failures.length - shown.length;
			summary = `Failure: ${shown[0]}${extra > 0 || failures.length > 1 ? ` (${failures.length} error lines in run)` : ""}`;
		} else {
			summary = "Incomplete run — no 'Update complete.' marker found (interrupted or still running).";
		}

		runs.push({
			number: runs.length + 1,
			startedAt: first?.stamp ?? "",
			startedMs,
			finishedAt: finished?.stamp ?? "",
			finishedMs,
			durationMs:
				startedMs !== null && finishedMs !== null && finishedMs >= startedMs ? finishedMs - startedMs : null,
			status: pass ? "pass" : "fail",
			completed,
			cliStep,
			roamStep,
			summary,
			failures: failures.slice(0, MAX_FAILURES_PER_RUN),
			block: capBlock(slice.join("\n")),
		});
	}
	return { runs, lineCount };
}

/** Human-readable duration from whole seconds: `42s`, `5m 12s`, `2h 14m 5s`, `3d 2h 14m`. */
export function formatUptime(totalSeconds: number): string {
	const safe = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
	const days = Math.floor(safe / 86_400);
	const hours = Math.floor((safe % 86_400) / 3_600);
	const minutes = Math.floor((safe % 3_600) / 60);
	const seconds = safe % 60;
	if (days > 0) return `${days}d ${hours}h ${minutes}m`;
	if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
	if (minutes > 0) return `${minutes}m ${seconds}s`;
	return `${seconds}s`;
}
