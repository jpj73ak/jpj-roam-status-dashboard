// Page facet of `ops.update-dashboard`: the "Update Dashboard" app, its Home tile, a dashboard item view and the
// dashboard screen, in page tabs: Top Pick Now (preferred model + best next choice), OpenCode Go usage with per-model
// limits and switch advice, Synthetic Go usage, the AI Subscription Monitor (both plans, value and the next tier),
// Host Stats (CPU, memory, disks, network, agents, top apps), the update log and the owner access panel. All data
// comes from the server facet's `UpdateDashboard` remote object; the page runs no commands.

import { Button, Card, Heading, Tabs } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, defineFacet, type PersonId, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	ErrorLine,
	MonitoringIcon,
	RefreshIcon,
	type ThingViewProps,
	thingPage,
	useAction,
	useHeld,
	useMe,
	useMessages,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useCallback, useEffect, useState } from "react";
import type { GoModelInfo, GoUsageWindow, LogInfo, OpenCodeGoInfo, UpdateRun } from "./contract.ts";
import { DashboardApp, DashboardItemKind, DashboardItemView, OwnerTools, UpdateDashboard } from "./contract.ts";
import { DASHBOARD_START_TAB, type DashboardTab, dashboardRoute } from "./dashboard-route.ts";
import { computeGoAdvice, formatCount, formatUsd, modelRowAdvice } from "./go-models.ts";
import { UpdateDashboardTile } from "./home-tile.tsx";
import { HostSection } from "./host-view.tsx";
import { formatCountdown, localPeakScheduleText, nextPeakChange } from "./local-time.ts";
import { messages } from "./messages.ts";
import { SubscriptionMonitorSection } from "./monitor-view.tsx";
import { formatUptime } from "./parse.ts";
import { RecommendSection } from "./recommend-view.tsx";
import { SyntheticSection } from "./synthetic-view.tsx";
import { registerDashboardTile } from "./tile-part.ts";
import {
	AMBER,
	adviceColors,
	CARD_STYLE,
	formatDateTime,
	formatLocalTime,
	GREEN,
	HRow,
	localWeekday,
	MiniTag,
	MONO_STYLE,
	MUTED_BORDER,
	PAGE_STYLE,
	RED,
	StatusPill,
	TD_STYLE,
	TH_STYLE,
	VStack,
	viewerOffsetMinutes,
	viewerTzShort,
} from "./ui.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: DashboardApp,
		title: messages.message("appTitle"),
		icon: MonitoringIcon,
		component: DashboardAppView,
		route: dashboardRoute,
	});
	registerDashboardTile(self, UpdateDashboardTile);
	thingPage(self, DashboardItemKind, {
		title: messages.message("itemTitle"),
		icon: MonitoringIcon,
		views: [
			{
				id: DashboardItemView,
				title: messages.message("itemTitle"),
				area: "main",
				component: DashboardItemViewScreen,
				read: [],
			},
		],
	});
	self.contribute(Translations, messages.translations);
});

function StepChip({ label, step }: { label: string; step: string }) {
	if (step === "skipped") return <span style={{ fontSize: "12px", opacity: 0.75 }}>{label}: skipped</span>;
	const pass = step === "pass";
	return (
		<span
			style={{
				display: "inline-block",
				padding: "1px 7px",
				borderRadius: "6px",
				fontSize: "11px",
				fontWeight: 600,
				backgroundColor: pass ? GREEN : RED,
				color: "#ffffff",
			}}
		>
			{label}: {pass ? "OK" : "failed"}
		</span>
	);
}

function formatDurationMs(ms: number | null): string {
	if (ms === null) return "—";
	return formatUptime(Math.round(ms / 1000));
}

function formatBytes(bytes: number | null): string {
	if (bytes === null) return "—";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
	return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function GoMeterTile({ id, label, meter, now }: { id: string; label: string; meter: GoUsageWindow; now: number }) {
	const limited = meter.status === "rate-limited";
	const used = Number.isInteger(meter.percent) ? meter.percent : meter.percent.toFixed(1);
	const leftRaw = Math.max(0, Math.round((100 - meter.percent) * 10) / 10);
	const left = Number.isInteger(leftRaw) ? leftRaw : leftRaw.toFixed(1);
	const barColor = limited || meter.percent >= 100 ? RED : meter.percent >= 80 ? "#b45309" : GREEN;
	const resetMs = meter.resetsAt !== "" ? Date.parse(meter.resetsAt) : Number.NaN;
	const countdown = Number.isNaN(resetMs) ? "—" : formatUptime(Math.max(0, (resetMs - now) / 1000));
	return (
		<div
			data-go-meter={id}
			style={{
				boxSizing: "border-box",
				minWidth: 0,
				padding: "12px 14px",
				borderRadius: "10px",
				border: MUTED_BORDER,
				background: "rgba(128, 128, 128, 0.06)",
			}}
		>
			<VStack gap={8}>
				<HRow gap={8} between>
					<strong style={{ fontSize: "14px" }}>{label}</strong>
					<span
						style={{
							fontSize: "11px",
							fontWeight: 700,
							color: limited ? RED : GREEN,
							whiteSpace: "nowrap",
						}}
					>
						{limited ? "RATE LIMITED" : "OK"}
					</span>
				</HRow>
				<div>
					<span style={{ fontSize: "22px", fontWeight: 700 }} data-go-used>
						{used}% used
					</span>
					<span style={{ fontSize: "13px", opacity: 0.75, marginLeft: "8px" }} data-go-left>
						({left}% left)
					</span>
				</div>
				<div
					role="progressbar"
					aria-label={`${label} used`}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(meter.percent)}
					style={{
						width: "100%",
						height: "8px",
						borderRadius: "999px",
						background: "rgba(128, 128, 128, 0.22)",
						overflow: "hidden",
					}}
				>
					<div
						style={{
							width: `${Math.min(100, Math.max(0, meter.percent))}%`,
							height: "100%",
							background: barColor,
						}}
					/>
				</div>
				<div style={{ fontSize: "12px", opacity: 0.85 }}>
					Resets in <strong data-go-countdown>{countdown}</strong>
				</div>
				<div style={{ fontSize: "11px", opacity: 0.65, wordBreak: "break-word" }}>
					{Number.isNaN(resetMs) ? "" : new Date(resetMs).toLocaleString()}
				</div>
			</VStack>
		</div>
	);
}

export function GoAdvicePanel({
	go,
	now,
	onFocusModel,
}: {
	go: OpenCodeGoInfo;
	now: number;
	onFocusModel?: (modelId: string) => void;
}) {
	const advice = computeGoAdvice(go, now);
	const colors = adviceColors(advice.level);
	const activeModels = go.models
		.filter((m) => m.activeSessions > 0)
		.sort((a, b) => b.activeSessions - a.activeSessions);
	// Peak-priced models your sessions actually use, with the countdown until the multiplier ends in the viewer's
	// own timezone (e.g. "DeepSeek V3.2: 2× until 19:00 AKST, in 1h 23m").
	const tz = viewerTzShort();
	const peakNow = activeModels
		.map((m) => ({ model: m, change: nextPeakChange(m.peakWindows, now) }))
		.filter((p) => p.change?.inPeak);

	return (
		<div
			data-go-advice={advice.level}
			style={{
				boxSizing: "border-box",
				width: "100%",
				padding: "14px 16px",
				borderRadius: "10px",
				border: colors.border,
				background: colors.bg,
			}}
		>
			<VStack gap={10}>
				<HRow gap={10} between>
					<span style={{ fontSize: "12px", fontWeight: 800, letterSpacing: "0.05em", color: colors.color }}>
						WHEN TO SWITCH MODELS
					</span>
					<span
						style={{
							fontSize: "11px",
							fontWeight: 800,
							padding: "2px 9px",
							borderRadius: "999px",
							backgroundColor: colors.color,
							color: "#ffffff",
						}}
					>
						{advice.badge}
					</span>
				</HRow>

				<div data-go-advice-headline style={{ fontSize: "16px", fontWeight: 700, lineHeight: 1.35 }}>
					{advice.headline}
				</div>
				<div style={{ fontSize: "13px", opacity: 0.88, lineHeight: 1.5 }}>{advice.detail}</div>

				{peakNow.length > 0 && (
					<div data-go-peak-countdown style={{ fontSize: "13px", fontWeight: 600, lineHeight: 1.6, color: RED }}>
						{peakNow.map((p, i) => {
							const change = p.change as { inPeak: boolean; factor: number; atMs: number };
							return (
								<span key={p.model.id}>
									{i > 0 ? " " : ""}
									{p.model.name} is {change.factor}× until {localWeekday(change.atMs)}{" "}
									{formatLocalTime(change.atMs)}
									{tz !== "" ? ` ${tz}` : ""} (in {formatCountdown(change.atMs - now)}).{" "}
								</span>
							);
						})}
					</div>
				)}

				{activeModels.length > 0 && (
					<div style={{ fontSize: "12px", lineHeight: 1.6 }}>
						<strong>Models your Pi sessions are set to:</strong>{" "}
						{activeModels.map((m, i) => (
							<span key={m.id}>
								{i > 0 ? ", " : ""}
								<span style={{ fontWeight: 600 }}>{m.name}</span>
								<span style={{ opacity: 0.75 }}>
									{" "}
									({m.activeSessions} session{m.activeSessions === 1 ? "" : "s"}
									{m.monthlyLimitGo !== null && m.piMonthSpendUsd > 0
										? `, ~${formatUsd(m.piMonthSpendUsd)} / ${formatUsd(m.monthlyLimitGo)} cap in Pi`
										: ""}
									)
								</span>
							</span>
						))}
					</div>
				)}

				{advice.targets.length > 0 && (
					<div style={{ width: "100%" }}>
						<div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "8px", opacity: 0.85 }}>
							{advice.targetsLabel}:
						</div>
						<div
							style={{
								display: "grid",
								gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
								gap: "8px",
								width: "100%",
							}}
						>
							{advice.targets.map((t) => (
								<button
									key={t.modelId}
									type="button"
									data-go-target={t.modelId}
									onClick={() => onFocusModel?.(t.modelId)}
									style={{
										cursor: onFocusModel !== undefined ? "pointer" : "default",
										textAlign: "left",
										padding: "9px 11px",
										borderRadius: "8px",
										border: "1px solid rgba(128, 128, 128, 0.35)",
										background: "rgba(128, 128, 128, 0.09)",
										color: "inherit",
										font: "inherit",
									}}
								>
									<div style={{ fontSize: "13px", fontWeight: 700, marginBottom: "3px" }}>{t.name}</div>
									<div style={{ fontSize: "11.5px", opacity: 0.85, lineHeight: 1.4 }}>{t.reason}</div>
								</button>
							))}
						</div>
						{onFocusModel !== undefined && (
							<div style={{ fontSize: "11px", opacity: 0.65, marginTop: "4px" }}>
								Click a suggested model to highlight it in the limits table below.
							</div>
						)}
					</div>
				)}
			</VStack>
		</div>
	);
}

type ModelFilter = "all" | "inuse" | "value" | "unlimited";
type ModelSort = "default" | "estDesc" | "capDesc" | "name" | "spendDesc";

export function GoModelLimitsTable({
	go,
	highlightedId = "",
	now,
}: {
	go: OpenCodeGoInfo;
	highlightedId?: string;
	now: number;
}) {
	const [filter, setFilter] = useState<ModelFilter>("all");
	const [sort, setSort] = useState<ModelSort>("default");
	const [query, setQuery] = useState("");

	const inUseCount = go.models.filter((m) => m.activeSessions > 0 || m.pi5hSpendUsd > 0).length;
	const filtered = go.models.filter((m) => {
		if (filter === "inuse" && m.activeSessions === 0 && m.pi5hSpendUsd === 0) return false;
		if (filter === "value" && !(m.est5hGo >= 5000 || (m.monthlyLimitGo ?? 0) >= 60 || m.unlimited)) return false;
		if (filter === "unlimited" && !m.unlimited) return false;
		if (query.trim() !== "") {
			const q = query.trim().toLowerCase();
			if (!m.name.toLowerCase().includes(q) && !m.id.toLowerCase().includes(q)) return false;
		}
		return true;
	});
	const sorted = [...filtered].sort((a, b) => {
		if (highlightedId !== "" && (a.id === highlightedId) !== (b.id === highlightedId)) {
			return a.id === highlightedId ? -1 : 1;
		}
		if (sort === "estDesc") return b.est5hGo - a.est5hGo || a.name.localeCompare(b.name);
		if (sort === "capDesc") {
			const ca = a.monthlyLimitGo ?? 1e9;
			const cb = b.monthlyLimitGo ?? 1e9;
			return cb - ca || b.est5hGo - a.est5hGo;
		}
		if (sort === "name") return a.name.localeCompare(b.name);
		if (sort === "spendDesc") return b.piMonthSpendUsd - a.piMonthSpendUsd || b.pi5hSpendUsd - a.pi5hSpendUsd;
		return 0; // Reference order (ascending est. req/5h, unlimited last)
	});

	const chipStyle = (active: boolean): CSSProperties => ({
		cursor: "pointer",
		padding: "4px 10px",
		borderRadius: "999px",
		fontSize: "12px",
		fontWeight: 600,
		border: active ? "1px solid rgba(21, 128, 61, 0.7)" : "1px solid rgba(140, 140, 140, 0.35)",
		background: active ? "rgba(21, 128, 61, 0.15)" : "rgba(128, 128, 128, 0.07)",
		color: "inherit",
	});

	const filterButton = (id: ModelFilter, label: string) => (
		<button type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} style={chipStyle(filter === id)}>
			{label}
		</button>
	);

	return (
		<div data-go-limits style={{ width: "100%" }}>
			<VStack gap={10}>
				<HRow gap={10} between>
					<div>
						<strong style={{ fontSize: "15px" }}>
							Per-model limits, rates & switch guide ({go.models.length})
						</strong>
						<div style={{ fontSize: "12px", opacity: 0.75, marginTop: "2px" }}>
							Every model draws on the shared 5-hour / weekly / monthly meters above, <em>and</em> has its own
							monthly dollar limit. Source:{" "}
							{go.modelsLive ? "live OpenCode catalog + reference 5h estimates" : "reference catalog"}.
						</div>
					</div>
				</HRow>

				<HRow gap={8}>
					{filterButton("all", `All (${go.models.length})`)}
					{filterButton("inuse", `In use (${inUseCount})`)}
					{filterButton("value", "Higher caps & stretch picks")}
					{filterButton("unlimited", "Unlimited (∞)")}
					<input
						type="search"
						placeholder="Filter models…"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						aria-label="Filter models"
						data-go-model-search
						style={{
							padding: "4px 10px",
							borderRadius: "8px",
							border: "1px solid rgba(140, 140, 140, 0.35)",
							background: "rgba(128, 128, 128, 0.07)",
							color: "inherit",
							fontSize: "12px",
							minWidth: "140px",
						}}
					/>
					<select
						aria-label="Sort models"
						data-go-model-sort
						value={sort}
						onChange={(e) => setSort(e.target.value as ModelSort)}
						style={{
							padding: "4px 8px",
							borderRadius: "8px",
							border: "1px solid rgba(140, 140, 140, 0.35)",
							background: "rgba(128, 128, 128, 0.09)",
							color: "inherit",
							fontSize: "12px",
						}}
					>
						<option value="default">Sort: OpenCode limits order</option>
						<option value="estDesc">Sort: Most est. requests / 5h</option>
						<option value="capDesc">Sort: Highest monthly model cap</option>
						<option value="spendDesc">Sort: Your Pi spend this cycle</option>
						<option value="name">Sort: Name A–Z</option>
					</select>
				</HRow>

				<div style={{ width: "100%", overflowX: "auto", borderRadius: "8px", border: MUTED_BORDER }}>
					<table data-go-model-table style={{ width: "100%", borderCollapse: "collapse", minWidth: "900px" }}>
						<thead>
							<tr>
								<th style={TH_STYLE}>Model</th>
								<th style={TH_STYLE}>Est. req / 5 hr</th>
								<th style={TH_STYLE}>Monthly model limit & your Pi spend</th>
								<th style={TH_STYLE}>Token rates ($/M in / out)</th>
								<th style={TH_STYLE}>When to switch / what to move to</th>
							</tr>
						</thead>
						<tbody>
							{sorted.map((m: GoModelInfo) => {
								const advice = modelRowAdvice(m, go.models);
								const highlighted = m.id === highlightedId;
								const tz = viewerTzShort();
								const peakChange = nextPeakChange(m.peakWindows, now);
								const peakLocal =
									m.maxPeakFactor > 1 && m.peakWindows.length > 0
										? `${localPeakScheduleText(m.peakWindows, viewerOffsetMinutes())}${
												tz !== "" ? ` ${tz}` : ""
											} (your time)`
										: "";
								const capPct =
									m.monthlyLimitGo !== null && m.monthlyLimitGo > 0
										? Math.min(100, (m.piMonthSpendUsd / m.monthlyLimitGo) * 100)
										: 0;
								const barColor = capPct >= 85 ? RED : capPct >= 50 ? AMBER : GREEN;
								return (
									<tr
										key={m.id}
										data-go-model={m.id}
										data-highlighted={highlighted ? "true" : undefined}
										style={{
											background: highlighted
												? "rgba(21, 128, 61, 0.16)"
												: m.activeSessions > 0
													? "rgba(21, 128, 61, 0.05)"
													: "transparent",
											outline: highlighted ? "2px solid rgba(21, 128, 61, 0.65)" : undefined,
										}}
									>
										<td style={TD_STYLE}>
											<div style={{ fontWeight: 700, fontSize: "13px", marginBottom: "3px" }}>{m.name}</div>
											<div style={{ display: "flex", flexWrap: "wrap", gap: "4px" }}>
												{m.activeSessions > 0 && (
													<MiniTag text={`IN USE ×${m.activeSessions}`} color={GREEN} />
												)}
												{m.peakFactor > 1 && <MiniTag text={`${m.peakFactor}× PEAK NOW`} color={RED} />}
												{m.peakFactor > 1 && peakChange?.inPeak && (
													<span
														style={{ fontSize: "10px", fontWeight: 600, color: RED }}
														title={`Peak ends at ${formatLocalTime(peakChange.atMs)}${tz !== "" ? ` ${tz}` : ""}`}
													>
														until {formatLocalTime(peakChange.atMs)} · in{" "}
														{formatCountdown(peakChange.atMs - now)}
													</span>
												)}
												{m.peakFactor === 1 && m.maxPeakFactor > 1 && (
													<span style={{ fontSize: "10px", opacity: 0.65 }} title={m.peakSchedule}>
														({m.maxPeakFactor}× peak hrs)
													</span>
												)}
												{m.training && <MiniTag text="TRAINS ON PROMPTS" color={AMBER} />}
												{m.est5hEstimated && (
													<span
														style={{ fontSize: "10px", opacity: 0.65 }}
														title="Extrapolated est. requests/5h"
													>
														≈ est.
													</span>
												)}
											</div>
										</td>
										<td style={TD_STYLE}>
											<div style={{ fontWeight: 700, fontSize: "13.5px" }}>
												{m.unlimited ? "∞" : formatCount(m.est5hGo)}
											</div>
											<div style={{ fontSize: "11px", opacity: 0.65 }}>
												Go Plus: {m.unlimited ? "∞" : formatCount(m.est5hGoPlus)}
											</div>
										</td>
										<td style={{ ...TD_STYLE, minWidth: "190px" }}>
											<div style={{ fontWeight: 700, fontSize: "13.5px" }}>
												{m.monthlyLimitGo === null ? "∞" : formatUsd(m.monthlyLimitGo)}
												<span style={{ fontWeight: 400, fontSize: "11px", opacity: 0.65 }}>
													{" "}
													· Go Plus {m.monthlyLimitGoPlus === null ? "∞" : formatUsd(m.monthlyLimitGoPlus)}
												</span>
											</div>
											{m.monthlyLimitGo !== null && (m.piMonthSpendUsd > 0 || m.activeSessions > 0) && (
												<div style={{ marginTop: "4px" }}>
													<div
														style={{
															height: "4px",
															borderRadius: "999px",
															background: "rgba(128, 128, 128, 0.22)",
															overflow: "hidden",
														}}
													>
														<div style={{ width: `${capPct}%`, height: "100%", background: barColor }} />
													</div>
													<div style={{ fontSize: "10.5px", opacity: 0.78, marginTop: "2px" }}>
														~{formatUsd(m.piMonthSpendUsd)} spent in Pi this cycle (
														{Math.round((m.piMonthSpendUsd / m.monthlyLimitGo) * 100)}%)
													</div>
												</div>
											)}
										</td>
										<td style={{ ...TD_STYLE, whiteSpace: "nowrap" }}>
											<div style={{ fontWeight: 600 }}>
												{formatUsd(m.inputPerM * m.peakFactor, m.inputPerM < 0.1 ? 4 : 3)} /{" "}
												{formatUsd(m.outputPerM * m.peakFactor, m.outputPerM < 0.1 ? 4 : 3)}
											</div>
											<div style={{ fontSize: "11px", opacity: 0.68 }}>
												cache {m.cacheReadPerM !== null ? formatUsd(m.cacheReadPerM * m.peakFactor) : "—"}/M
												{m.peakFactor > 1 ? ` · incl. ${m.peakFactor}× peak` : ""}
											</div>
										</td>
										<td
											style={{
												...TD_STYLE,
												minWidth: "240px",
												lineHeight: 1.4,
												color: advice.tone === "warn" ? AMBER : advice.tone === "good" ? GREEN : undefined,
											}}
										>
											{advice.text}
											{peakLocal !== "" && (
												<div
													style={{ fontSize: "10.5px", opacity: 0.72, marginTop: "2px" }}
													title={m.peakSchedule !== "" ? `UTC: ${m.peakSchedule}` : undefined}
												>
													{peakLocal}
												</div>
											)}
											{peakChange !== null && !peakChange.inPeak && peakLocal !== "" && (
												<div style={{ fontSize: "10.5px", opacity: 0.72 }}>
													Next {peakChange.factor}× starts {localWeekday(peakChange.atMs)}{" "}
													{formatLocalTime(peakChange.atMs)}
													{tz !== "" ? ` ${tz}` : ""} · in {formatCountdown(peakChange.atMs - now)}
												</div>
											)}
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>

				<div style={{ fontSize: "11.5px", opacity: 0.72, lineHeight: 1.5 }}>
					Est. requests/5 hr are OpenCode's reference estimates (actual counts vary with context length and cache
					hits). Pi spend is computed read-only from this machine's Pi session transcripts
					{go.monthlyStartMs !== null ? ` since ${new Date(go.monthlyStartMs).toLocaleDateString()}` : ""} — it
					excludes any OpenCode CLI or other-device usage on the same subscription, so your true per-model dollar
					usage can be higher. Rates shown include active peak multipliers.
				</div>
				{go.limitsNote !== "" && <div style={{ fontSize: "11.5px", color: AMBER }}>{go.limitsNote}</div>}
			</VStack>
		</div>
	);
}

export function OpenCodeGoSection({
	go,
	now,
	onRefresh,
	refreshing,
}: {
	go: OpenCodeGoInfo;
	now: number;
	onRefresh: () => void;
	refreshing: boolean;
}) {
	const limited =
		go.rolling.status === "rate-limited" ||
		go.weekly.status === "rate-limited" ||
		go.monthly.status === "rate-limited";
	const [highlightedId, setHighlightedId] = useState("");
	return (
		<Card padded data-card="opencode-go" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={14}>
				<HRow gap={10} between>
					<HRow gap={10}>
						<Heading level={2} size={4}>
							OpenCode Go usage
						</Heading>
						<StatusPill
							pass={go.ok && !limited}
							passText="OK"
							failText={go.ok ? "RATE LIMITED" : go.configured ? "ERROR" : "NOT CONFIGURED"}
						/>
					</HRow>
					<Button
						hierarchy="secondary"
						density="compact"
						iconStart={<RefreshIcon />}
						pending={refreshing}
						onClick={onRefresh}
						data-opencode-go-refresh
					>
						Refresh
					</Button>
				</HRow>

				{go.ok ? (
					<>
						<div
							style={{
								display: "grid",
								gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
								gap: "12px",
								width: "100%",
								boxSizing: "border-box",
							}}
						>
							<GoMeterTile id="rolling" label="5-hour rolling" meter={go.rolling} now={now} />
							<GoMeterTile id="weekly" label="Weekly" meter={go.weekly} now={now} />
							<GoMeterTile id="monthly" label="Monthly" meter={go.monthly} now={now} />
						</div>
						<GoAdvicePanel go={go} now={now} onFocusModel={(id) => setHighlightedId(id)} />
						<div style={{ fontSize: "12px", opacity: 0.75 }}>
							Checked: <span data-go-checked>{formatDateTime(go.checkedAt, "—")}</span>
							{" · "}
							<a
								href="https://opencode.ai/console/go"
								target="_blank"
								rel="noreferrer"
								style={{ fontWeight: 600 }}
							>
								Open OpenCode Go subscription ↗
							</a>
						</div>
					</>
				) : !go.configured && go.error === "" ? (
					<div
						data-go-unconfigured
						style={{
							boxSizing: "border-box",
							width: "100%",
							padding: "14px 16px",
							borderRadius: "8px",
							border: "1px dashed rgba(128, 128, 128, 0.45)",
							fontSize: "14px",
						}}
					>
						No OpenCode Go provider or <code>OPENCODE_API_KEY</code> found on this machine. Configure OpenCode Go
						in Pi Roam's model providers, then press <strong>Refresh</strong>.
					</div>
				) : (
					<ErrorLine text={go.error !== "" ? go.error : "OpenCode Go usage is unavailable."} />
				)}

				{go.models.length > 0 && <GoModelLimitsTable go={go} highlightedId={highlightedId} now={now} />}
			</VStack>
		</Card>
	);
}

export function RunsList({ runs }: { runs: readonly UpdateRun[] }) {
	const [expandedAll, setExpandedAll] = useState(false);
	if (runs.length === 0) {
		return <span style={{ fontSize: "14px", opacity: 0.8 }}>No update runs found in the log.</span>;
	}
	const shown = expandedAll ? runs : runs.slice(0, 10);
	return (
		<VStack gap={10}>
			{shown.map((run) => {
				const pass = run.status === "pass";
				const when =
					run.startedMs !== null ? new Date(run.startedMs).toLocaleString() : run.startedAt || "Unknown time";
				return (
					<div
						key={run.number}
						data-update-run={run.status}
						style={{
							boxSizing: "border-box",
							width: "100%",
							border: MUTED_BORDER,
							borderLeft: `4px solid ${pass ? GREEN : RED}`,
							borderRadius: "8px",
							padding: "10px 12px",
						}}
					>
						<VStack gap={8}>
							<HRow gap={10} between>
								<HRow gap={10}>
									<StatusPill pass={pass} />
									<span style={{ fontWeight: 700, fontSize: "14px" }}>
										Run #{run.number} · {when}
									</span>
									<span style={{ fontSize: "12px", opacity: 0.75 }}>
										Duration: {formatDurationMs(run.durationMs)}
									</span>
								</HRow>
								<HRow gap={8}>
									<StepChip label="pi update" step={run.cliStep} />
									<StepChip label="pi-roam update" step={run.roamStep} />
								</HRow>
							</HRow>
							<div data-run-summary style={{ fontSize: "13px", color: pass ? undefined : RED }}>
								{run.summary}
							</div>
							{run.failures.length > 1 && (
								<pre style={{ ...MONO_STYLE, maxHeight: "140px", overflowY: "auto" }}>
									{run.failures.join("\n")}
								</pre>
							)}
							<details>
								<summary style={{ cursor: "pointer", fontSize: "12px", opacity: 0.85 }}>
									Raw lines of this run
								</summary>
								<pre style={{ ...MONO_STYLE, maxHeight: "260px", overflowY: "auto", marginTop: "6px" }}>
									{run.block}
								</pre>
							</details>
						</VStack>
					</div>
				);
			})}
			{runs.length > 10 && (
				<div>
					<Button hierarchy="secondary" density="compact" onClick={() => setExpandedAll((v) => !v)}>
						{expandedAll ? "Show fewer runs" : `Show all ${runs.length} runs`}
					</Button>
				</div>
			)}
		</VStack>
	);
}

export function LogSection({
	log,
	onRefresh,
	refreshing,
	refreshError,
}: {
	log: LogInfo;
	onRefresh: () => void;
	refreshing: boolean;
	refreshError?: string;
}) {
	const [showRaw, setShowRaw] = useState(false);
	const newestFirst = [...log.runs].reverse();
	const passCount = log.runs.filter((run) => run.status === "pass").length;
	const failCount = log.runs.length - passCount;
	const mtimeText =
		log.mtimeIso !== ""
			? `${new Date(log.mtimeIso).toLocaleString()}${
					log.mtimeMs !== null ? ` (${formatUptime((Date.now() - log.mtimeMs) / 1000)} ago)` : ""
				}`
			: "— (file not created yet)";

	return (
		<Card padded data-card="update-log" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={14}>
				<HRow gap={10} between>
					<Heading level={2} size={4}>
						Update log
					</Heading>
					<HRow gap={8}>
						<Button hierarchy="secondary" density="compact" onClick={() => setShowRaw((v) => !v)}>
							{showRaw ? "Hide raw log" : "View raw log"}
						</Button>
						<Button
							hierarchy="secondary"
							density="compact"
							iconStart={<RefreshIcon />}
							pending={refreshing}
							onClick={onRefresh}
							data-log-refresh
						>
							Refresh
						</Button>
					</HRow>
				</HRow>

				<div style={{ fontSize: "12px", opacity: 0.75 }}>{log.path}</div>

				<HRow gap={16}>
					<span style={{ fontSize: "13px" }}>
						<strong>Last modified:</strong> <span data-log-mtime>{mtimeText}</span>
					</span>
					<span style={{ fontSize: "13px", opacity: 0.85 }}>
						<strong>Size:</strong> {formatBytes(log.sizeBytes)}
					</span>
					<span style={{ fontSize: "13px", opacity: 0.85 }}>
						<strong>Lines:</strong> {log.lineCount}
					</span>
					<span style={{ fontSize: "13px", color: GREEN, fontWeight: 700 }}>Passed: {passCount}</span>
					<span style={{ fontSize: "13px", color: RED, fontWeight: 700 }}>Failed: {failCount}</span>
				</HRow>

				{!log.exists ? (
					<div
						data-log-missing
						style={{
							boxSizing: "border-box",
							width: "100%",
							padding: "14px 16px",
							borderRadius: "8px",
							border: "1px dashed rgba(128, 128, 128, 0.45)",
							fontSize: "14px",
						}}
					>
						{log.note || "Log file not found."}
						<div style={{ fontSize: "12px", opacity: 0.75, marginTop: "4px" }}>
							Expected at <code>{log.path}</code> (written by the scheduled <code>update-pi.sh</code> cron job).
							Press <strong>Refresh</strong> to check again.
						</div>
					</div>
				) : (
					<>
						{log.note !== "" && <div style={{ fontSize: "12px", opacity: 0.8 }}>{log.note}</div>}
						<RunsList runs={newestFirst} />
					</>
				)}

				{showRaw && (
					<div data-raw-log style={{ width: "100%" }}>
						<div style={{ fontSize: "12px", opacity: 0.75, marginBottom: "4px" }}>
							Full log contents (read-only)
						</div>
						<pre style={{ ...MONO_STYLE, maxHeight: "380px", overflowY: "auto" }}>
							{log.raw !== "" ? log.raw : "(empty)"}
						</pre>
					</div>
				)}
				<ErrorLine text={refreshError} />
			</VStack>
		</Card>
	);
}

type PersonRow = { person: PersonId; name: string; allowed: boolean };

/** Owner-only panel (`OwnerTools` admission is owner-only): who may view the dashboard (allowlist checkboxes). */
export function OwnerAccessPanel() {
	const hold = useHeld(OwnerTools, {}, ["viewers"]);
	const ready = hold.kind === "ready" ? hold.held : undefined;
	const allowedCount = ready === undefined ? 0 : ready.data.viewers.length;
	const [people, setPeople] = useState<PersonRow[]>([]);
	const [loading, setLoading] = useState(false);
	const [busyPerson, setBusyPerson] = useState<PersonId | null>(null);
	const [error, setError] = useState<string | null>(null);

	const refreshPeople = useCallback(async (target: NonNullable<typeof ready>) => {
		setLoading(true);
		try {
			const rows = await target.plain.listPeople({}, BACKGROUND_CONTEXT);
			setPeople(rows);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		if (ready !== undefined) void refreshPeople(ready);
	}, [ready, refreshPeople]);

	if (hold.kind !== "ready" || ready === undefined) return null;

	const toggle = async (person: PersonId, allowed: boolean) => {
		setBusyPerson(person);
		setError(null);
		try {
			await ready.plain.setViewer({ person, allowed }, BACKGROUND_CONTEXT);
			setPeople((rows) => rows.map((r) => (r.person === person ? { ...r, allowed } : r)));
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setBusyPerson(null);
		}
	};

	return (
		<Card padded data-card="owner-access" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={12}>
				<HRow gap={10} between>
					<Heading level={2} size={4}>
						Dashboard access (owner only)
					</Heading>
					<Button
						hierarchy="secondary"
						density="compact"
						pending={loading}
						onClick={() => void refreshPeople(ready)}
					>
						Reload people
					</Button>
				</HRow>
				<div style={{ fontSize: "13px", opacity: 0.8 }}>
					Only ticked people (and Pi owners, who always have access) can view dashboard data. Currently allowed:{" "}
					<strong data-allowed-count>{allowedCount}</strong>
					{allowedCount === 1 ? " person" : " people"} beside the owners. Recovery sign-in links for a locked-out
					person live in Settings → Tailscale access.
				</div>
				{error !== null && <ErrorLine text={error} />}
				<VStack gap={8}>
					{people.map((row) => {
						return (
							<div
								key={row.person}
								data-owner-person={row.name}
								style={{
									boxSizing: "border-box",
									width: "100%",
									padding: "10px 12px",
									borderRadius: "8px",
									border: MUTED_BORDER,
								}}
							>
								<HRow gap={10} between>
									<label
										style={{
											display: "inline-flex",
											alignItems: "center",
											gap: "8px",
											cursor: "pointer",
											fontSize: "14px",
										}}
									>
										<input
											type="checkbox"
											checked={row.allowed}
											disabled={busyPerson === row.person}
											onChange={(e) => void toggle(row.person, e.currentTarget.checked)}
										/>
										<strong>{row.name}</strong>
										<span style={{ fontSize: "12px", opacity: 0.65 }}>
											{row.allowed ? "· can view dashboard" : "· no dashboard access"}
										</span>
									</label>
								</HRow>
							</div>
						);
					})}
				</VStack>
			</VStack>
		</Card>
	);
}

/** The dashboard screen's page tabs: Top Pick Now, OpenCode Go, Synthetic, the subscription monitor, Host Stats, the update log and (owners) access. */
const TAB_LABEL_KEYS: Record<
	DashboardTab,
	"tabNow" | "tabHost" | "tabGo" | "tabSynthetic" | "tabMonitor" | "logTitle" | "tabAccess"
> = {
	now: "tabNow",
	host: "tabHost",
	go: "tabGo",
	synthetic: "tabSynthetic",
	monitor: "tabMonitor",
	log: "logTitle",
	access: "tabAccess",
};

/** The dashboard screen, wired to the live remote object. `route` holds the open tab in the address (optional). */
export function DashboardScreen({ route }: { route?: ViewRoute<DashboardTab> }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const isOwner = me?.kind === "person" && me.owner;
	const hold = useHeld(UpdateDashboard, {}, ["snapshot"]);
	const ready = hold.kind === "ready" ? hold.held : undefined;
	const globalAction = useAction(ready);
	const hostAction = useAction(ready);
	const logAction = useAction(ready);
	const goAction = useAction(ready);
	const syntheticAction = useAction(ready);
	const monitorAction = useAction(ready);
	const recommendAction = useAction(ready);
	const [now, setNow] = useState(() => Date.now());
	const [autoRefresh, setAutoRefresh] = useState(true);
	const [localTab, setLocalTab] = useState<DashboardTab>(DASHBOARD_START_TAB);
	const tab = route?.value ?? localTab;
	const setTab = (next: DashboardTab) => {
		if (route !== undefined) route.go(next);
		else setLocalTab(next);
	};

	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);

	useEffect(() => {
		if (!autoRefresh || ready === undefined) return;
		const timer = setInterval(() => {
			void ready.plain.refresh({}, BACKGROUND_CONTEXT).catch(() => {});
		}, 20_000);
		return () => clearInterval(timer);
	}, [autoRefresh, ready]);

	if (hold.kind === "loading") {
		return (
			<div style={PAGE_STYLE}>
				<span>Loading VPS status…</span>
			</div>
		);
	}
	if (hold.kind === "unavailable") {
		return (
			<div style={PAGE_STYLE}>
				<VStack gap={8}>
					<Heading level={1} size={3}>
						{t("appTitle")}
					</Heading>
					<span>
						You don't have access to this dashboard. Ask the Pi owner to grant you access. {hold.why ?? ""}
					</span>
				</VStack>
			</div>
		);
	}
	if (hold.kind === "failed" || ready === undefined) {
		return (
			<div style={PAGE_STYLE}>
				<ErrorLine text={hold.kind === "failed" ? hold.error : "Dashboard unavailable"} />
			</div>
		);
	}

	const snapshot = ready.data.snapshot;
	const runGlobalRefresh = () => {
		void globalAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runHostRefresh = () => {
		void hostAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runLogRefresh = () => {
		void logAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runRecommendRefresh = () => {
		void recommendAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runGoRefresh = () => {
		void goAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runSyntheticRefresh = () => {
		void syntheticAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const runMonitorRefresh = () => {
		void monitorAction.run((ctx) => ready.plain.refresh({}, ctx));
	};
	const shownTab: DashboardTab = tab === "access" && !isOwner ? DASHBOARD_START_TAB : tab;
	const tabs: readonly DashboardTab[] = isOwner
		? ["now", "go", "synthetic", "monitor", "host", "log", "access"]
		: ["now", "go", "synthetic", "monitor", "host", "log"];

	return (
		<div style={PAGE_STYLE} data-dashboard-page data-dashboard-tab-shown={shownTab}>
			<VStack gap={18}>
				<HRow gap={14} between>
					<div>
						<Heading level={1} size={2}>
							{t("appTitle")}
						</Heading>
						<div style={{ fontSize: "13px", opacity: 0.75, marginTop: "4px" }}>
							Host <strong>{snapshot.host}</strong> · {t("lastChecked")}:{" "}
							<span data-last-checked>
								{snapshot.loaded ? new Date(snapshot.fetchedAt).toLocaleTimeString() : "…"}
							</span>
						</div>
					</div>
					<HRow gap={12}>
						<label
							style={{
								fontSize: "13px",
								display: "inline-flex",
								gap: "6px",
								alignItems: "center",
								cursor: "pointer",
							}}
						>
							<input
								type="checkbox"
								checked={autoRefresh}
								onChange={(event) => setAutoRefresh(event.currentTarget.checked)}
							/>
							{t("autoRefresh")}
						</label>
						<Button
							iconStart={<RefreshIcon />}
							pending={globalAction.pending}
							onClick={runGlobalRefresh}
							data-global-refresh
						>
							{t("refresh")}
						</Button>
					</HRow>
				</HRow>
				<ErrorLine text={globalAction.error} />

				<Tabs.Root value={shownTab} onValueChange={(next) => setTab(next as DashboardTab)}>
					<Tabs.List aria-label={t("appTitle")} data-dashboard-tabs>
						{tabs.map((each) => (
							<Tabs.Tab key={each} value={each} data-dashboard-tab={each}>
								{t(TAB_LABEL_KEYS[each])}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
					<Tabs.Panel value="now" data-dashboard-panel="now" style={PANEL_STYLE}>
						<RecommendSection
							go={snapshot.openCodeGo}
							synth={snapshot.synthetic}
							now={now}
							onRefresh={runRecommendRefresh}
							refreshing={recommendAction.pending}
							agents={snapshot.hostInfo.agents}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="go" data-dashboard-panel="go" style={PANEL_STYLE}>
						<OpenCodeGoSection
							go={snapshot.openCodeGo}
							now={now}
							onRefresh={runGoRefresh}
							refreshing={goAction.pending}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="synthetic" data-dashboard-panel="synthetic" style={PANEL_STYLE}>
						<SyntheticSection
							synth={snapshot.synthetic}
							now={now}
							onRefresh={runSyntheticRefresh}
							refreshing={syntheticAction.pending}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="monitor" data-dashboard-panel="monitor" style={PANEL_STYLE}>
						<SubscriptionMonitorSection
							go={snapshot.openCodeGo}
							synth={snapshot.synthetic}
							now={now}
							onRefresh={runMonitorRefresh}
							refreshing={monitorAction.pending}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="host" data-dashboard-panel="host" style={PANEL_STYLE}>
						<HostSection
							host={snapshot.hostInfo}
							now={now}
							onRefresh={runHostRefresh}
							refreshing={hostAction.pending}
							refreshError={hostAction.error}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="log" data-dashboard-panel="log" style={PANEL_STYLE}>
						<LogSection
							log={snapshot.log}
							onRefresh={runLogRefresh}
							refreshing={logAction.pending}
							refreshError={logAction.error}
						/>
					</Tabs.Panel>
					<Tabs.Panel value="access" data-dashboard-panel="access" style={PANEL_STYLE}>
						<OwnerAccessPanel />
					</Tabs.Panel>
				</Tabs.Root>
			</VStack>
		</div>
	);
}

/** A page tab's panel: room above its card and full width. */
const PANEL_STYLE: CSSProperties = { width: "100%", boxSizing: "border-box", paddingTop: "16px" };

export function DashboardAppView({ route }: { route?: ViewRoute<DashboardTab> }) {
	return <DashboardScreen route={route} />;
}

/** A dashboard item in a project's left-panel list opens the same live dashboard screen. */
export function DashboardItemViewScreen(_props: ThingViewProps<typeof DashboardItemKind, readonly []>) {
	return <DashboardScreen />;
}
