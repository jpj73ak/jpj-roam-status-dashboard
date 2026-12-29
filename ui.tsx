// Small shared view pieces of `ops.update-dashboard` (the dashboard's OpenCode Go tab, its Synthetic tab and the
// update-log tab): layout stacks, badges, the card/muted styles and the viewer-timezone helpers. No data logic.

import type { CSSProperties, ReactNode } from "react";
import { dayRangeText, formatMinute } from "./local-time.ts";

export const GREEN = "#15803d";
export const RED = "#b91c1c";
export const AMBER = "#b45309";
export const BLUE = "#0369a1";
export const MUTED_BORDER = "1px solid rgba(140, 140, 140, 0.28)";

export const PAGE_STYLE: CSSProperties = {
	width: "100%",
	maxWidth: "1560px",
	margin: "0 auto",
	padding: "20px 24px 40px",
	boxSizing: "border-box",
};

export const VSTACK_STYLE: CSSProperties = {
	display: "flex",
	flexDirection: "column",
	alignItems: "stretch",
	gap: "14px",
	width: "100%",
	boxSizing: "border-box",
};

export const CARD_STYLE: CSSProperties = {
	boxSizing: "border-box",
	width: "100%",
	height: "100%",
	margin: 0,
	padding: "16px 18px",
	border: "1px solid rgba(140, 140, 140, 0.3)",
	borderRadius: "12px",
	background: "rgba(128, 128, 128, 0.07)",
	boxShadow: "0 1px 3px rgba(0, 0, 0, 0.18)",
};

export const MONO_STYLE: CSSProperties = {
	margin: 0,
	padding: "10px 12px",
	borderRadius: "8px",
	border: MUTED_BORDER,
	background: "rgba(128, 128, 128, 0.09)",
	fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
	fontSize: "12px",
	lineHeight: 1.5,
	whiteSpace: "pre-wrap",
	wordBreak: "break-word",
	width: "100%",
	boxSizing: "border-box",
	overflowX: "auto",
};

export const TH_STYLE: CSSProperties = {
	textAlign: "left",
	padding: "8px 10px",
	fontSize: "11px",
	fontWeight: 700,
	letterSpacing: "0.03em",
	opacity: 0.78,
	borderBottom: "1px solid rgba(140, 140, 140, 0.35)",
	whiteSpace: "nowrap",
	verticalAlign: "bottom",
};

export const TD_STYLE: CSSProperties = {
	padding: "9px 10px",
	fontSize: "12.5px",
	borderBottom: "1px solid rgba(140, 140, 140, 0.16)",
	verticalAlign: "top",
};

export function VStack({ gap = 14, children }: { gap?: number; children: ReactNode }) {
	return <div style={{ ...VSTACK_STYLE, gap }}>{children}</div>;
}

export function HRow({
	gap = 10,
	between = false,
	children,
}: {
	gap?: number;
	between?: boolean;
	children: ReactNode;
}) {
	return (
		<div
			style={{
				display: "flex",
				flexDirection: "row",
				alignItems: "center",
				flexWrap: "wrap",
				gap,
				width: between ? "100%" : undefined,
				justifyContent: between ? "space-between" : undefined,
			}}
		>
			{children}
		</div>
	);
}

export function StatusPill({
	pass,
	passText = "PASS",
	failText = "FAIL",
}: {
	pass: boolean;
	passText?: string;
	failText?: string;
}) {
	return (
		<span
			data-pill={pass ? "pass" : "fail"}
			style={{
				display: "inline-block",
				padding: "2px 9px",
				borderRadius: "999px",
				fontSize: "11px",
				fontWeight: 700,
				letterSpacing: "0.04em",
				backgroundColor: pass ? GREEN : RED,
				color: "#ffffff",
				whiteSpace: "nowrap",
			}}
		>
			{pass ? passText : failText}
		</span>
	);
}

export function MiniTag({ text, color }: { text: string; color: string }) {
	return (
		<span
			style={{
				display: "inline-block",
				padding: "1px 6px",
				borderRadius: "5px",
				fontSize: "10px",
				fontWeight: 700,
				color: "#ffffff",
				backgroundColor: color,
				whiteSpace: "nowrap",
			}}
		>
			{text}
		</span>
	);
}

export function adviceColors(level: "ok" | "tip" | "warn" | "urgent"): { color: string; bg: string; border: string } {
	if (level === "urgent")
		return { color: RED, bg: "rgba(185, 28, 28, 0.08)", border: "1px solid rgba(185, 28, 28, 0.45)" };
	if (level === "warn")
		return { color: AMBER, bg: "rgba(180, 83, 9, 0.09)", border: "1px solid rgba(180, 83, 9, 0.45)" };
	if (level === "tip")
		return { color: BLUE, bg: "rgba(3, 105, 161, 0.08)", border: "1px solid rgba(3, 105, 161, 0.38)" };
	return { color: GREEN, bg: "rgba(21, 128, 61, 0.07)", border: "1px solid rgba(21, 128, 61, 0.35)" };
}

export function formatDateTime(iso: string, fallback: string): string {
	if (iso === "") return fallback;
	const time = Date.parse(iso);
	return Number.isNaN(time) ? fallback : new Date(time).toLocaleString();
}

/** The viewer device's UTC offset in minutes (`Date#getTimezoneOffset`: 540 = Alaska AKST). */
export function viewerOffsetMinutes(): number {
	return new Date().getTimezoneOffset();
}

/** The viewer device's short timezone name ("AKST", "CET", "GMT-9"), or "" when unavailable. */
export function viewerTzShort(): string {
	try {
		const part = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
			.formatToParts(new Date())
			.find((p) => p.type === "timeZoneName");
		return part?.value ?? "";
	} catch {
		return "";
	}
}

/** "19:00" — local clock time of an instant, in the viewer's timezone. */
export function formatLocalTime(atMs: number): string {
	const d = new Date(atMs);
	return formatMinute(d.getHours() * 60 + d.getMinutes());
}

/** Local weekday of an instant in the viewer's timezone ("Mon"). */
export function localWeekday(atMs: number): string {
	return dayRangeText([new Date(atMs).getDay()]);
}
