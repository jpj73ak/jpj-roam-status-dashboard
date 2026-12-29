// Tests for showing OpenCode Go peak windows in the viewer's own device timezone: UTC→local conversion,
// compact day-range labels, and the countdown to the next peak boundary (end while peaking, start otherwise).

import assert from "node:assert/strict";
import { it } from "node:test";
import type { GoPeakWindow } from "../contract.ts";
import { GO_MODEL_REFERENCE, peakInfoFromMultipliers } from "../go-models.ts";
import {
	dayRangeText,
	formatCountdown,
	formatMinute,
	localPeakScheduleText,
	nextPeakChange,
	windowsToLocal,
} from "../local-time.ts";

const DEEPSEEK_WINDOWS = (() => {
	const ref = GO_MODEL_REFERENCE.find((r) => r.id === "deepseek-v4.1-flash");
	assert.ok(ref !== undefined);
	return peakInfoFromMultipliers(ref.multipliers, Date.parse("2026-12-28T02:00:00Z")).peakWindows;
})();

it("extracts structured UTC peak windows from multiplier rules", () => {
	assert.equal(DEEPSEEK_WINDOWS.length, 2);
	assert.deepEqual(DEEPSEEK_WINDOWS[0], { factor: 2, daysUtc: [1, 2, 3, 4, 5], startUtcMin: 60, endUtcMin: 240 });
	assert.deepEqual(DEEPSEEK_WINDOWS[1], { factor: 2, daysUtc: [1, 2, 3, 4, 5], startUtcMin: 360, endUtcMin: 600 });
});

it("converts UTC windows to the viewer's timezone (Alaska AKST, UTC-9)", () => {
	const local = windowsToLocal(DEEPSEEK_WINDOWS, 540);
	// Mon–Fri 01:00–04:00 UTC -> Sun–Thu 16:00–19:00 AKST, no midnight crossing.
	assert.deepEqual(local[0], {
		factor: 2,
		daysLocal: [0, 1, 2, 3, 4],
		startMin: 960,
		endMin: 1140,
		crossesMidnight: false,
	});
	// Mon–Fri 06:00–10:00 UTC -> Sun–Thu 21:00–01:00 AKST, ends on the following local day.
	assert.deepEqual(local[1], {
		factor: 2,
		daysLocal: [0, 1, 2, 3, 4],
		startMin: 1260,
		endMin: 60,
		crossesMidnight: true,
	});
});

it("renders the peak schedule in the viewer's timezone", () => {
	const text = localPeakScheduleText(DEEPSEEK_WINDOWS, 540);
	assert.equal(text, "2× Sun–Thu 16:00–19:00 & 2× Sun–Thu 21:00–01:00 (+1d)");
	// UTC viewers see the original times.
	assert.equal(localPeakScheduleText(DEEPSEEK_WINDOWS, 0), "2× Mon–Fri 01:00–04:00 & 2× Mon–Fri 06:00–10:00");
});

it("labels day ranges compactly", () => {
	assert.equal(dayRangeText([]), "daily");
	assert.equal(dayRangeText([0, 1, 2, 3, 4, 5, 6]), "daily");
	assert.equal(dayRangeText([3]), "Wed");
	assert.equal(dayRangeText([1, 2, 3, 4, 5]), "Mon–Fri");
	assert.equal(dayRangeText([5, 6]), "Fri, Sat");
	assert.equal(dayRangeText([6, 0]), "Sat–Sun");
	assert.equal(dayRangeText([5, 6, 0]), "Fri–Sun");
});

it("formats minutes of day and countdowns", () => {
	assert.equal(formatMinute(960), "16:00");
	assert.equal(formatMinute(60), "01:00");
	assert.equal(formatMinute(1439), "23:59");
	assert.equal(formatCountdown(0), "0s");
	assert.equal(formatCountdown(42_000), "42s");
	assert.equal(formatCountdown(83 * 60_000), "1h 23m");
	assert.equal(formatCountdown(7_230_000), "2h 00m");
});

it("counts down to the end of the active peak window", () => {
	// Monday 2026-12-28 02:00 UTC is inside DeepSeek's 01:00–04:00 UTC window.
	const change = nextPeakChange(DEEPSEEK_WINDOWS, Date.parse("2026-12-28T02:00:00Z"));
	assert.ok(change !== null);
	assert.equal(change.inPeak, true);
	assert.equal(change.factor, 2);
	assert.equal(change.atMs, Date.parse("2026-12-28T04:00:00Z"));

	// Monday 05:00 UTC is between the windows: the next change is the second window starting at 06:00 UTC.
	const next = nextPeakChange(DEEPSEEK_WINDOWS, Date.parse("2026-12-28T05:00:00Z"));
	assert.ok(next !== null);
	assert.equal(next.inPeak, false);
	assert.equal(next.atMs, Date.parse("2026-12-28T06:00:00Z"));

	// Friday 23:00 UTC is off-peak: the next peak starts Monday 01:00 UTC (weekend has no windows).
	const overWeekend = nextPeakChange(DEEPSEEK_WINDOWS, Date.parse("2027-01-01T23:00:00Z"));
	assert.ok(overWeekend !== null);
	assert.equal(overWeekend.inPeak, false);
	assert.equal(overWeekend.atMs, Date.parse("2027-01-04T01:00:00Z"));
});

it("returns no change for models without peak windows", () => {
	const flat: GoPeakWindow = { factor: 1, daysUtc: [], startUtcMin: 0, endUtcMin: 1440 };
	assert.equal(nextPeakChange([], Date.now()), null);
	assert.equal(nextPeakChange([flat], Date.now()), null);
});
