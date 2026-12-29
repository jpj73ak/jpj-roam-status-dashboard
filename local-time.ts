// Pure helpers to show OpenCode Go peak windows in the viewer's own device timezone: converting a model's UTC
// weekday/minute windows to local time and computing when the next peak boundary (start or end) happens.
// No I/O and no Node-only imports, so the page and tests share the exact same logic.

import type { GoPeakWindow } from "./contract.ts";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MINUTES_PER_DAY = 1440;

export type LocalPeakWindow = {
	/** Cost multiplier in effect during the window (e.g. 2 for 2× price). */
	factor: number;
	/** Local weekday indices the window starts on, 0 = Sunday … 6 = Saturday, sorted. Empty means every day. */
	daysLocal: number[];
	/** Local start minute of day (0–1439). */
	startMin: number;
	/** Local end minute of day (0–1439), exclusive. */
	endMin: number;
	/** True when the window passes local midnight (the end time falls on the following local day). */
	crossesMidnight: boolean;
};

/**
 * Convert UTC peak windows to the viewer's local time. `offsetMinutes` is `Date#getTimezoneOffset()` of the
 * viewer (minutes to ADD to local time to get UTC; 540 for Alaska AKST, 480 for AKDT).
 */
export function windowsToLocal(windows: readonly GoPeakWindow[], offsetMinutes: number): LocalPeakWindow[] {
	const out: LocalPeakWindow[] = [];
	for (const w of windows) {
		const start = w.startUtcMin - offsetMinutes;
		const end = w.endUtcMin - offsetMinutes;
		const startShift = Math.floor(start / MINUTES_PER_DAY);
		const endShift = Math.floor((end - 1) / MINUTES_PER_DAY);
		const startMin = ((start % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
		const endMin =
			end === MINUTES_PER_DAY || end === 0
				? MINUTES_PER_DAY
				: ((end % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
		const utcDays =
			w.daysUtc.length === 0 ? [...Array(7).keys()] : [...new Set(w.daysUtc)].map((d) => ((d % 7) + 7) % 7);
		out.push({
			factor: w.factor,
			daysLocal: [...new Set(utcDays.map((d) => d + startShift))]
				.map((d) => ((d % 7) + 7) % 7)
				.sort((a, b) => a - b),
			startMin,
			endMin: endShift > startShift ? endMin : Math.min(endMin, MINUTES_PER_DAY),
			crossesMidnight: endShift > startShift,
		});
	}
	return out;
}

/** "Sun", "Mon–Fri", "Sat, Sun" — compact labels for a set of weekday indices. */
export function dayRangeText(indices: readonly number[]): string {
	if (indices.length === 0 || indices.length === 7) return "daily";
	const sorted = [...new Set(indices)].sort((a, b) => a - b);
	const has = (i: number) => sorted.includes(((i % 7) + 7) % 7);
	const label = (i: number) => DAY_LABELS[((i % 7) + 7) % 7] ?? "?";
	// A run that passes Saturday into Sunday wraps around the week (e.g. Sat, Sun -> "Sat–Sun").
	let wrapHi = -1;
	let wrapLo = -1;
	if (has(6) && has(0)) {
		wrapHi = 6;
		while (wrapHi > 0 && has(wrapHi - 1)) wrapHi--;
		wrapLo = 0;
		while (wrapLo < 6 && has(wrapLo + 1)) wrapLo++;
	}
	const inWrap = (i: number) => wrapHi >= 0 && (i >= wrapHi || i <= wrapLo);
	const parts: string[] = [];
	const pushRun = (start: number, end: number) => {
		if (start === end) parts.push(label(start));
		else if (end === start + 1) parts.push(`${label(start)}, ${label(end)}`);
		else parts.push(`${label(start)}–${label(end)}`);
	};
	let runStart: number | null = null;
	for (const d of sorted) {
		if (inWrap(d)) continue;
		runStart = runStart === null ? d : runStart;
		if (!has(d + 1) || inWrap(d + 1)) {
			pushRun(runStart, d);
			runStart = null;
		}
	}
	if (wrapHi >= 0) pushRun(wrapHi, wrapLo);
	return parts.length === 0 ? "daily" : parts.join(", ");
}

/** "16:00" — 24-hour local minute-of-day label. */
export function formatMinute(minute: number): string {
	const m = ((Math.round(minute) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** e.g. "2× Mon–Fri 16:00–19:00 & Sun–Thu 21:00–01:00 (+1d) " — the model's peak schedule in the viewer's time. */
export function localPeakScheduleText(windows: readonly GoPeakWindow[], offsetMinutes: number): string {
	const local = windowsToLocal(windows, offsetMinutes);
	if (local.length === 0) return "";
	const parts = local.map((w) => {
		const range = `${formatMinute(w.startMin)}–${formatMinute(w.endMin)}${w.crossesMidnight ? " (+1d)" : ""}`;
		return `${w.factor}× ${dayRangeText(w.daysLocal)} ${range}`;
	});
	return [...new Set(parts)].join(" & ");
}

/**
 * When the model's peak pricing next changes for the viewer: either the currently active peak ending
 * (`inPeak: true`, e.g. "how long until DeepSeek is no longer 2×") or the next peak starting. Returns null for
 * models without peak windows. Times are exact UTC instants, safe to format in the viewer's timezone.
 */
export function nextPeakChange(
	windows: readonly GoPeakWindow[],
	nowMs: number,
): { inPeak: boolean; factor: number; atMs: number } | null {
	const active = windows.filter((w) => w.factor > 1);
	if (active.length === 0) return null;
	const now = new Date(nowMs);
	const nowUtcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
	const nowDay = now.getUTCDay();
	const inWindowNow = active.some((w) => windowContains(w, nowDay, nowUtcMin));
	for (let step = 1; step <= MINUTES_PER_DAY * 7; step++) {
		const total = nowUtcMin + step;
		const day = (nowDay + Math.floor(total / MINUTES_PER_DAY)) % 7;
		const minute = total % MINUTES_PER_DAY;
		const hit = active.find((w) => windowContains(w, day, minute));
		const changed = hit !== undefined;
		if (changed !== inWindowNow) {
			return {
				inPeak: inWindowNow,
				factor: inWindowNow ? Math.max(...active.map((w) => w.factor)) : (hit?.factor ?? 1),
				atMs: nowMs + step * 60_000,
			};
		}
	}
	return null;
}

function windowContains(w: GoPeakWindow, utcDay: number, utcMinute: number): boolean {
	const days = w.daysUtc.length === 0 ? [0, 1, 2, 3, 4, 5, 6] : w.daysUtc;
	return days.includes(utcDay) && utcMinute >= w.startUtcMin && utcMinute < w.endUtcMin;
}

/** "1h 23m", "42m", "2h 03m" — compact countdown for a duration in milliseconds. */
export function formatCountdown(ms: number): string {
	const safe = Number.isFinite(ms) ? Math.max(0, Math.round(ms / 1000)) : 0;
	const hours = Math.floor(safe / 3600);
	const minutes = Math.floor((safe % 3600) / 60);
	const seconds = safe % 60;
	if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m`;
	if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
	return `${seconds}s`;
}
