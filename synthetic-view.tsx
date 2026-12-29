// The Synthetic (synthetic.new) tab of the Status Dashboard: live quota meters from /v2/quotas, switch advice and the
// per-model Go plan allowance / rate / local-Pi-usage table. Server data only; the tab runs no commands.

import { Button, Card, Heading } from "@earendil-works/elanor-react";
import { ErrorLine, RefreshIcon } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import type { SyntheticInfo, SyntheticModelInfo, SyntheticWindow } from "./contract.ts";
import { formatCount, formatUsd } from "./go-models.ts";
import { formatUptime } from "./parse.ts";
import {
	computeSyntheticAdvice,
	creditPoolSummary,
	formatTokens,
	modelAllowanceUsedRatio,
	syntheticModelRowAdvice,
} from "./synthetic-models.ts";
import {
	AMBER,
	adviceColors,
	CARD_STYLE,
	formatDateTime,
	GREEN,
	HRow,
	MiniTag,
	MUTED_BORDER,
	RED,
	StatusPill,
	TD_STYLE,
	TH_STYLE,
	VStack,
} from "./ui.tsx";

const METER_BORDER = MUTED_BORDER;

function SyntheticMeterTile({ win, now }: { win: SyntheticWindow; now: number }) {
	const limited = win.limited;
	const pct = win.usedPercent;
	const barColor = limited || pct >= 100 ? RED : pct >= 80 ? AMBER : GREEN;
	const resetMs = win.resetsAt !== "" ? Date.parse(win.resetsAt) : Number.NaN;
	const countdown = Number.isNaN(resetMs) ? "—" : formatUptime(Math.max(0, (resetMs - now) / 1000));
	const leftRaw = Math.max(0, Math.round((100 - pct) * 10) / 10);
	return (
		<div
			data-synthetic-meter={win.id}
			style={{
				boxSizing: "border-box",
				minWidth: 0,
				padding: "12px 14px",
				borderRadius: "10px",
				border: METER_BORDER,
				background: "rgba(128, 128, 128, 0.06)",
			}}
		>
			<VStack gap={8}>
				<HRow gap={8} between>
					<strong style={{ fontSize: "14px" }}>{win.label}</strong>
					<span
						style={{
							fontSize: "11px",
							fontWeight: 700,
							color: limited ? RED : GREEN,
							whiteSpace: "nowrap",
						}}
					>
						{limited ? "LIMITED" : "OK"}
					</span>
				</HRow>
				<div>
					{win.unit === "requests" ? (
						<>
							<span style={{ fontSize: "22px", fontWeight: 700 }} data-synthetic-used>
								{formatCount(win.used)} / {formatCount(win.limit)}
							</span>
							<span style={{ fontSize: "13px", opacity: 0.75, marginLeft: "8px" }} data-synthetic-percent>
								({Math.round(pct * 10) / 10}% used)
							</span>
						</>
					) : (
						<>
							<span style={{ fontSize: "22px", fontWeight: 700 }} data-synthetic-used>
								{pct}% used
							</span>
							<span style={{ fontSize: "13px", opacity: 0.75, marginLeft: "8px" }} data-synthetic-left>
								({leftRaw}% left)
							</span>
						</>
					)}
				</div>
				<div
					role="progressbar"
					aria-label={`${win.label} used`}
					aria-valuemin={0}
					aria-valuemax={100}
					aria-valuenow={Math.round(pct)}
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
							width: `${Math.min(100, Math.max(0, pct))}%`,
							height: "100%",
							background: barColor,
						}}
					/>
				</div>
				<div style={{ fontSize: "12px", opacity: 0.85 }}>
					{win.id === "planWeekly" || win.id === "weeklyToken" ? "Next regen in " : "Resets in "}
					<strong data-synthetic-countdown>{countdown}</strong>
					{win.resetNote !== "" ? ` · ${win.resetNote}` : ""}
				</div>
				<div style={{ fontSize: "11px", opacity: 0.65, wordBreak: "break-word" }}>
					{Number.isNaN(resetMs) ? "" : new Date(resetMs).toLocaleString()}
				</div>
			</VStack>
		</div>
	);
}

/**
 * Plain-language note on which Synthetic limit is the one being reached: the shared weekly credit pool (all Go models
 * together) or a per-model monthly token allowance. Shown in the advice panel and under the Go plan table.
 */
export function CreditPoolNote({ synth, variant = "panel" }: { synth: SyntheticInfo; variant?: "panel" | "table" }) {
	const summary = creditPoolSummary(synth);
	if (!summary.hasWeekly && summary.rows.length === 0) return null;
	return (
		<div
			data-synth-credit-note={variant}
			style={{
				boxSizing: "border-box",
				width: "100%",
				padding: variant === "panel" ? "10px 12px" : "0",
				borderRadius: variant === "panel" ? "8px" : undefined,
				border: variant === "panel" ? MUTED_BORDER : undefined,
				background: variant === "panel" ? "rgba(128, 128, 128, 0.07)" : undefined,
			}}
		>
			<VStack gap={6}>
				<div data-synth-credit-verdict style={{ fontSize: "12.5px", lineHeight: 1.5 }}>
					<strong>Weekly credit pool vs per-model monthly allowance:</strong> {summary.verdict}
				</div>
				{summary.rows.length > 0 && (
					<ul
						data-synth-credit-rows
						style={{ margin: 0, paddingLeft: "18px", fontSize: "12px", lineHeight: 1.55 }}
					>
						{summary.rows.map((row) => (
							<li key={row.modelId} data-synth-credit-model={row.modelId}>
								{row.text}
							</li>
						))}
					</ul>
				)}
			</VStack>
		</div>
	);
}

export function SyntheticAdvicePanel({
	synth,
	now,
	onFocusModel,
}: {
	synth: SyntheticInfo;
	now: number;
	onFocusModel?: (modelId: string) => void;
}) {
	const advice = computeSyntheticAdvice(synth, now);
	const colors = adviceColors(advice.level);
	const activeModels = synth.models
		.filter((m) => m.activeSessions > 0 || m.piMonthTokens > 0)
		.sort((a, b) => b.piMonthTokens - a.piMonthTokens || b.activeSessions - a.activeSessions);

	return (
		<div
			data-synth-advice={advice.level}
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

				<div data-synth-advice-headline style={{ fontSize: "16px", fontWeight: 700, lineHeight: 1.35 }}>
					{advice.headline}
				</div>
				<div style={{ fontSize: "13px", opacity: 0.88, lineHeight: 1.5 }}>{advice.detail}</div>

				<CreditPoolNote synth={synth} variant="panel" />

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
									{m.piMonthTokens > 0 ? `, ${formatTokens(m.piMonthTokens)} tokens in 30 days` : ""}
									{m.goTokensPerMonth !== null && m.piMonthTokens > 0
										? ` of ${formatTokens(m.goTokensPerMonth)}/mo allowance`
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
									data-synth-target={t.modelId}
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
								Click a suggested model to highlight it in the model table below.
							</div>
						)}
					</div>
				)}
			</VStack>
		</div>
	);
}

type SynthFilter = "all" | "inuse" | "top";
type SynthSort = "default" | "name" | "usageDesc" | "subAsc";

export function SyntheticModelLimitsTable({
	synth,
	highlightedId = "",
}: {
	synth: SyntheticInfo;
	highlightedId?: string;
}) {
	const [filter, setFilter] = useState<SynthFilter>("all");
	const [sort, setSort] = useState<SynthSort>("default");
	const [query, setQuery] = useState("");

	const inUseCount = synth.models.filter((m) => m.activeSessions > 0 || m.piMonthTokens > 0).length;
	const filtered = synth.models.filter((m) => {
		if (filter === "inuse" && m.activeSessions === 0 && m.piMonthTokens === 0) return false;
		if (filter === "top" && !(m.goTokensPerMonth !== null && m.goTokensPerMonth >= 1e9)) return false;
		if (query.trim() !== "") {
			const q = query.trim().toLowerCase();
			const hay = `${m.name} ${m.id} ${m.slug} ${m.aliases.join(" ")}`.toLowerCase();
			if (!hay.includes(q)) return false;
		}
		return true;
	});
	const sorted = [...filtered].sort((a, b) => {
		if (highlightedId !== "" && (a.id === highlightedId) !== (b.id === highlightedId)) {
			return a.id === highlightedId ? -1 : 1;
		}
		if (sort === "name") return a.name.localeCompare(b.name);
		if (sort === "usageDesc") return b.piMonthTokens - a.piMonthTokens || b.piMonthRequests - a.piMonthRequests;
		if (sort === "subAsc") {
			const ra = a.subInputPerM ?? Number.POSITIVE_INFINITY;
			const rb = b.subInputPerM ?? Number.POSITIVE_INFINITY;
			return ra - rb || a.name.localeCompare(b.name);
		}
		return 0; // Reference order: largest Go token allowance first.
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
	const filterButton = (id: SynthFilter, label: string) => (
		<button type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} style={chipStyle(filter === id)}>
			{label}
		</button>
	);

	return (
		<div data-synthetic-limits style={{ width: "100%" }}>
			<VStack gap={10}>
				<div>
					<strong style={{ fontSize: "15px" }}>
						Go plan model limits, rates & switch guide ({synth.models.length})
					</strong>
					<div style={{ fontSize: "12px", opacity: 0.75, marginTop: "2px" }}>
						Go plan token allowances and subscription-discounted rates are Synthetic's published reference;
						per-token usage-based rates come from{" "}
						{synth.modelsLive ? "the live /openai/v1/models catalog" : "the built-in reference"}.
					</div>
				</div>

				<HRow gap={8}>
					{filterButton("all", `All (${synth.models.length})`)}
					{filterButton("inuse", `In use (${inUseCount})`)}
					{filterButton("top", "Top allowances (≥ 1B/mo)")}
					<input
						type="search"
						placeholder="Filter models…"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
						aria-label="Filter Synthetic models"
						data-synthetic-model-search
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
						aria-label="Sort Synthetic models"
						value={sort}
						onChange={(e) => setSort(e.target.value as SynthSort)}
						style={{
							padding: "4px 8px",
							borderRadius: "8px",
							border: "1px solid rgba(140, 140, 140, 0.35)",
							background: "rgba(128, 128, 128, 0.07)",
							color: "inherit",
							fontSize: "12px",
						}}
					>
						<option value="default">Sort: Go allowance (largest first)</option>
						<option value="usageDesc">Sort: your Pi usage</option>
						<option value="subAsc">Sort: cheapest sub rate</option>
						<option value="name">Sort: name</option>
					</select>
				</HRow>

				<div style={{ width: "100%", overflowX: "auto" }}>
					<table style={{ width: "100%", borderCollapse: "collapse", minWidth: "760px" }} data-synthetic-table>
						<thead>
							<tr>
								<th style={TH_STYLE}>Model</th>
								<th style={TH_STYLE}>Go plan allowance (per month)</th>
								<th style={TH_STYLE}>Token rates ($/M in / out)</th>
								<th style={TH_STYLE}>Your Pi usage (last 30 days)</th>
								<th style={TH_STYLE}>When to switch / what to move to</th>
							</tr>
						</thead>
						<tbody>
							{sorted.map((m: SyntheticModelInfo) => {
								const advice = syntheticModelRowAdvice(m, synth.models);
								const highlighted = m.id === highlightedId;
								const usedRatio = modelAllowanceUsedRatio(m);
								const barPct = Math.min(100, usedRatio * 100);
								const barColor = barPct >= 85 ? RED : barPct >= 50 ? AMBER : GREEN;
								return (
									<tr
										key={m.id}
										data-synthetic-model={m.id}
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
											<div style={{ fontSize: "10.5px", opacity: 0.65 }}>{m.slug}</div>
											<div style={{ display: "flex", flexWrap: "wrap", gap: "4px", marginTop: "3px" }}>
												{m.activeSessions > 0 && (
													<MiniTag text={`IN USE ×${m.activeSessions}`} color={GREEN} />
												)}
												{m.beta && <MiniTag text="BETA" color={AMBER} />}
											</div>
											{m.aliases.length > 0 && (
												<div style={{ fontSize: "10px", opacity: 0.6, marginTop: "3px" }}>
													routes: {m.aliases.join(", ")}
												</div>
											)}
										</td>
										<td style={TD_STYLE}>
											{m.goTokensPerMonth === null ? (
												<div style={{ fontSize: "12px", opacity: 0.7 }}>not in Go reference</div>
											) : (
												<>
													<div style={{ fontWeight: 700, fontSize: "13.5px" }}>
														{formatTokens(m.goTokensPerMonth)} tokens/mo
													</div>
													<div style={{ fontSize: "11px", opacity: 0.68 }}>
														{m.goApiUsdPerMonth !== null
															? `${formatUsd(m.goApiUsdPerMonth)} API value/mo`
															: ""}
													</div>
												</>
											)}
										</td>
										<td style={{ ...TD_STYLE, whiteSpace: "nowrap" }}>
											{m.subInputPerM !== null && m.subOutputPerM !== null ? (
												<div style={{ fontWeight: 600 }} data-synthetic-sub-rate>
													{formatUsd(m.subInputPerM, 3)} / {formatUsd(m.subOutputPerM, 2)}
													<span style={{ fontWeight: 400, fontSize: "11px", opacity: 0.65 }}> sub</span>
												</div>
											) : (
												<div style={{ fontWeight: 600 }}>
													{formatUsd(m.inputPerM, 3)} / {formatUsd(m.outputPerM, 2)}
												</div>
											)}
											{m.subCacheReadPerM !== null && (
												<div style={{ fontSize: "11px", opacity: 0.68 }}>
													cache {formatUsd(m.subCacheReadPerM, 3)}/M (sub)
												</div>
											)}
											<div style={{ fontSize: "10.5px", opacity: 0.55 }}>
												usage-based {formatUsd(m.inputPerM, 3)} / {formatUsd(m.outputPerM, 2)}
												{m.cacheReadPerM !== null ? ` · cache ${formatUsd(m.cacheReadPerM, 3)}/M` : ""}
											</div>
										</td>
										<td style={{ ...TD_STYLE, minWidth: "150px" }}>
											<div style={{ fontWeight: 600 }}>{formatTokens(m.piMonthTokens)} tokens</div>
											<div style={{ fontSize: "11px", opacity: 0.68 }}>
												~{formatUsd(m.piMonthUsd)} API · {formatCount(m.piMonthRequests)} req
											</div>
											{m.goTokensPerMonth !== null && m.piMonthTokens > 0 && (
												<div style={{ marginTop: "4px" }}>
													<div
														style={{
															height: "4px",
															borderRadius: "999px",
															background: "rgba(128, 128, 128, 0.22)",
															overflow: "hidden",
														}}
													>
														<div style={{ width: `${barPct}%`, height: "100%", background: barColor }} />
													</div>
													<div style={{ fontSize: "10.5px", opacity: 0.78, marginTop: "2px" }}>
														{Math.round(usedRatio * 100)}% of its Go allowance
													</div>
												</div>
											)}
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
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>

				<CreditPoolNote synth={synth} variant="table" />

				<div style={{ fontSize: "11.5px", opacity: 0.72, lineHeight: 1.5 }}>
					Go plan token allowances and subscription-discounted rates are Synthetic's published reference
					(synthetic.new pricing). Pi usage is computed read-only from this machine's Pi session transcripts
					{synth.models.some((m) => m.piMonthTokens > 0) ? "" : " once a session uses Synthetic"} — it excludes any
					other-device usage on the same subscription, so your true usage can be higher.
				</div>
				{synth.limitsNote !== "" && <div style={{ fontSize: "11.5px", color: AMBER }}>{synth.limitsNote}</div>}
			</VStack>
		</div>
	);
}

export function SyntheticSection({
	synth,
	now,
	onRefresh,
	refreshing,
}: {
	synth: SyntheticInfo;
	now: number;
	onRefresh: () => void;
	refreshing: boolean;
}) {
	const limited = synth.windows.some((w) => w.limited);
	const [highlightedId, setHighlightedId] = useState("");
	return (
		<Card padded data-card="synthetic" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={14}>
				<HRow gap={10} between>
					<HRow gap={10}>
						<Heading level={2} size={4}>
							Synthetic usage
						</Heading>
						<StatusPill
							pass={synth.ok && !limited}
							passText="OK"
							failText={synth.ok ? "RATE LIMITED" : synth.configured ? "ERROR" : "NOT CONFIGURED"}
						/>
					</HRow>
					<Button
						hierarchy="secondary"
						density="compact"
						iconStart={<RefreshIcon />}
						pending={refreshing}
						onClick={onRefresh}
						data-synthetic-refresh
					>
						Refresh
					</Button>
				</HRow>

				{synth.ok ? (
					<>
						{synth.windows.length > 0 && (
							<div
								style={{
									display: "grid",
									gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 240px), 1fr))",
									gap: "12px",
									width: "100%",
									boxSizing: "border-box",
								}}
							>
								{synth.windows.map((w) => (
									<SyntheticMeterTile key={w.id} win={w} now={now} />
								))}
							</div>
						)}
						<SyntheticAdvicePanel synth={synth} now={now} onFocusModel={(id) => setHighlightedId(id)} />
						<div style={{ fontSize: "12px", opacity: 0.75 }}>
							Plan: <strong data-synthetic-plan>{synth.plan}</strong>
							{" · "}
							Checked: <span data-synthetic-checked>{formatDateTime(synth.checkedAt, "—")}</span>
							{" · "}
							<a
								href="https://synthetic.new/pricing"
								target="_blank"
								rel="noreferrer"
								style={{ fontWeight: 600 }}
							>
								Open Synthetic pricing ↗
							</a>
						</div>
					</>
				) : !synth.configured && synth.error === "" ? (
					<div
						data-synthetic-unconfigured
						style={{
							boxSizing: "border-box",
							width: "100%",
							padding: "14px 16px",
							borderRadius: "8px",
							border: "1px dashed rgba(128, 128, 128, 0.45)",
							fontSize: "14px",
						}}
					>
						No Synthetic provider or <code>SYNTHETIC_API_KEY</code> found on this machine. Add the synthetic
						provider in Pi's models.json (or Pi Roam's model providers), then press <strong>Refresh</strong>.
					</div>
				) : (
					<ErrorLine text={synth.error !== "" ? synth.error : "Synthetic usage is unavailable."} />
				)}

				{synth.models.length > 0 && <SyntheticModelLimitsTable synth={synth} highlightedId={highlightedId} />}
			</VStack>
		</Card>
	);
}
