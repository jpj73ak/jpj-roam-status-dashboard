// The AI Subscription Monitor tab of the Status Dashboard: both subscriptions side by side — plan cost, live quota
// meters, 7-day value, the next tier and the cheapest models on the current plan. Reads the snapshot only; runs no
// commands.

import { Button, Card, Heading } from "@earendil-works/elanor-react";
import { RefreshIcon } from "@earendil-works/pi-roam/v1/web";
import type { OpenCodeGoInfo, SyntheticInfo } from "./contract.ts";
import { formatCount, formatUsd } from "./go-models.ts";
import { formatCountdown } from "./local-time.ts";
import {
	computeSubscriptionMonitor,
	currentSyntheticPlan,
	planLadder,
	type SubscriptionProviderSummary,
	syntheticModelValues,
} from "./subscriptions.ts";
import { formatTokens } from "./synthetic-models.ts";
import {
	AMBER,
	adviceColors,
	BLUE,
	CARD_STYLE,
	formatDateTime,
	GREEN,
	HRow,
	MiniTag,
	RED,
	StatusPill,
	TD_STYLE,
	TH_STYLE,
	VStack,
} from "./ui.tsx";

type Meter = {
	id: string;
	label: string;
	percent: number;
	limited: boolean;
	resetsAt: string;
	note: string;
};

function MeterTile({ meter, now }: { meter: Meter; now: number }) {
	const pct = meter.percent;
	const barColor = meter.limited || pct >= 100 ? RED : pct >= 75 ? AMBER : GREEN;
	const resetMs = meter.resetsAt !== "" ? Date.parse(meter.resetsAt) : Number.NaN;
	const countdown = Number.isNaN(resetMs) ? "—" : formatCountdown(resetMs - now);
	const left = Math.max(0, Math.round((100 - pct) * 10) / 10);
	const regenerates = meter.note !== "";
	return (
		<div
			data-monitor-meter={meter.id}
			style={{
				boxSizing: "border-box",
				minWidth: 0,
				padding: "10px 12px",
				borderRadius: "10px",
				border: "1px solid rgba(140, 140, 140, 0.28)",
				background: "rgba(128, 128, 128, 0.06)",
			}}
		>
			<VStack gap={6}>
				<HRow gap={8} between>
					<strong style={{ fontSize: "13px" }}>{meter.label}</strong>
					<span
						style={{
							fontSize: "11px",
							fontWeight: 700,
							color: meter.limited ? RED : GREEN,
							whiteSpace: "nowrap",
						}}
					>
						{meter.limited ? "LIMITED" : "OK"}
					</span>
				</HRow>
				<div>
					<span style={{ fontSize: "20px", fontWeight: 700 }} data-monitor-meter-used>
						{pct}% used
					</span>
					<span style={{ fontSize: "12px", opacity: 0.75, marginLeft: "8px" }}>({left}% left)</span>
				</div>
				<div
					role="progressbar"
					aria-label={`${meter.label} used`}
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
					{regenerates ? "Next regen in " : "Resets in "}
					<strong data-monitor-countdown>{countdown}</strong>
					{meter.note !== "" ? ` · ${meter.note}` : ""}
				</div>
			</VStack>
		</div>
	);
}

function ProviderBlock({
	provider,
	meters,
	now,
}: {
	provider: SubscriptionProviderSummary;
	meters: Meter[];
	now: number;
}) {
	return (
		<div data-monitor-provider={provider.id} style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={10}>
				<HRow gap={8} between>
					<HRow gap={8}>
						<strong style={{ fontSize: "15px" }}>{provider.name}</strong>
						<MiniTag text={`${provider.plan.label} · ${formatUsd(provider.plan.usdPerMonth)}/mo`} color={BLUE} />
					</HRow>
					<StatusPill
						pass={provider.ok && !provider.limited}
						passText="OK"
						failText={provider.ok ? "AT LIMIT" : provider.configured ? "ERROR" : "NOT CONFIGURED"}
					/>
				</HRow>
				<div style={{ fontSize: "12px", opacity: 0.8 }}>{provider.provides}</div>
				{provider.ok ? (
					<>
						<div
							style={{
								display: "grid",
								gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 170px), 1fr))",
								gap: "10px",
							}}
						>
							{meters.map((m) => (
								<MeterTile key={m.id} meter={m} now={now} />
							))}
						</div>
						<div data-monitor-provider-usage style={{ fontSize: "12.5px" }}>
							Last 7 days (Pi): <strong>{formatTokens(provider.tokens7d)}</strong> tokens ·{" "}
							<strong>{formatCount(provider.requests7d)}</strong> requests ·{" "}
							<strong>{formatUsd(provider.usd7d)}</strong> API value
							<span style={{ opacity: 0.7 }}> · ≈{formatUsd(provider.projectedMonthlyUsd)}/mo at this pace</span>
						</div>
					</>
				) : (
					<div style={{ fontSize: "13px", opacity: 0.85 }}>
						{provider.configured
							? "The latest usage read failed — see its own tab for the error."
							: "Not configured on this machine."}
					</div>
				)}
			</VStack>
		</div>
	);
}

function SummaryTile({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }) {
	return (
		<div data-monitor-tile={testId} style={{ ...CARD_STYLE, height: "auto" }}>
			<div style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em", opacity: 0.7 }}>{label}</div>
			<div style={{ fontSize: "24px", fontWeight: 700, lineHeight: 1.25 }}>{value}</div>
			<div style={{ fontSize: "12px", opacity: 0.75 }}>{sub}</div>
		</div>
	);
}

export function SubscriptionMonitorSection({
	go,
	synth,
	now,
	onRefresh,
	refreshing,
}: {
	go: OpenCodeGoInfo;
	synth: SyntheticInfo;
	now: number;
	onRefresh: () => void;
	refreshing: boolean;
}) {
	const monitor = computeSubscriptionMonitor(go, synth, now);
	const colors = adviceColors(monitor.level);
	const synthPlan = currentSyntheticPlan();
	const modelValues = syntheticModelValues(synth, synthPlan);
	const ladder = planLadder(go, synth);
	const plansText = monitor.providers
		.map((p) => `${p.name} ${p.plan.label} ${formatUsd(p.plan.usdPerMonth)}`)
		.join(" + ");

	const goMeters: Meter[] = [
		{
			id: "rolling",
			label: "5-hour rolling",
			percent: go.rolling.percent,
			limited: go.rolling.status === "rate-limited",
			resetsAt: go.rolling.resetsAt,
			note: "",
		},
		{
			id: "weekly",
			label: "Weekly",
			percent: go.weekly.percent,
			limited: go.weekly.status === "rate-limited",
			resetsAt: go.weekly.resetsAt,
			note: "",
		},
		{
			id: "monthly",
			label: "Monthly",
			percent: go.monthly.percent,
			limited: go.monthly.status === "rate-limited",
			resetsAt: go.monthly.resetsAt,
			note: "",
		},
	];
	const synthMeters: Meter[] = synth.windows.map((w) => ({
		id: w.id,
		label: w.label,
		percent: w.usedPercent,
		limited: w.limited,
		resetsAt: w.resetsAt,
		note: w.resetNote,
	}));

	return (
		<Card padded data-card="subscription-monitor" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={14}>
				<HRow gap={10} between>
					<HRow gap={10}>
						<Heading level={2} size={4}>
							AI Subscription Monitor
						</Heading>
						<StatusPill
							pass={monitor.level === "ok" || monitor.level === "tip"}
							passText="PLANS OK"
							failText={monitor.level === "urgent" ? "BOTH AT LIMIT" : "WATCH"}
						/>
					</HRow>
					<Button
						hierarchy="secondary"
						density="compact"
						iconStart={<RefreshIcon />}
						pending={refreshing}
						onClick={onRefresh}
						data-monitor-refresh
					>
						Refresh
					</Button>
				</HRow>

				<div
					style={{
						display: "grid",
						gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
						gap: "12px",
						width: "100%",
						boxSizing: "border-box",
					}}
				>
					<SummaryTile
						testId="plans"
						label="PLAN COST"
						value={`${formatUsd(monitor.monthlyPlanUsd)}/mo`}
						sub={plansText}
					/>
					<SummaryTile
						testId="value7d"
						label="7-DAY USAGE VALUE (PI)"
						value={formatUsd(monitor.usd7d)}
						sub={`≈ ${formatUsd(monitor.projectedMonthlyUsd)}/mo at this pace`}
					/>
					<SummaryTile
						testId="tokens7d"
						label="7-DAY TOKENS"
						value={formatTokens(monitor.tokens7d)}
						sub={`${formatCount(monitor.requests7d)} requests`}
					/>
					<SummaryTile
						testId="valueMultiple"
						label="VALUE VS PLAN"
						value={`${monitor.valueMultiple.toFixed(1)}×`}
						sub="30-day usage value ÷ plan cost"
					/>
				</div>

				<div
					data-monitor-advice={monitor.level}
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
							<span
								style={{
									fontSize: "12px",
									fontWeight: 800,
									letterSpacing: "0.05em",
									color: colors.color,
								}}
							>
								WHEN TO CHANGE LEVEL
							</span>
							<span
								data-monitor-badge
								style={{
									fontSize: "11px",
									fontWeight: 800,
									padding: "2px 9px",
									borderRadius: "999px",
									backgroundColor: colors.color,
									color: "#ffffff",
								}}
							>
								{monitor.badge}
							</span>
						</HRow>
						<div data-monitor-headline style={{ fontSize: "16px", fontWeight: 700, lineHeight: 1.35 }}>
							{monitor.headline}
						</div>
						<div style={{ fontSize: "13px", opacity: 0.88, lineHeight: 1.5 }}>{monitor.detail}</div>
						{monitor.upgrades.length > 0 && (
							<div style={{ width: "100%" }}>
								<div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "6px", opacity: 0.85 }}>
									The next tier up:
								</div>
								<ul style={{ margin: 0, paddingLeft: "18px", fontSize: "12.5px", lineHeight: 1.6 }}>
									{monitor.upgrades.map((line) => (
										<li key={line} data-monitor-upgrade>
											{line}
										</li>
									))}
								</ul>
							</div>
						)}
						<div style={{ fontSize: "12px", opacity: 0.75, lineHeight: 1.5 }}>
							Rules of thumb: move up a tier when a weekly window hits 75% within the first 3 days of a cycle, or
							when 30-day usage value runs past ~2× the plan price; drop a tier when it stays under 1×.
						</div>
					</VStack>
				</div>

				<div
					style={{
						display: "grid",
						gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
						gap: "14px",
						width: "100%",
						boxSizing: "border-box",
					}}
				>
					<ProviderBlock provider={monitor.providers[0]} meters={goMeters} now={now} />
					<ProviderBlock provider={monitor.providers[1]} meters={synthMeters} now={now} />
				</div>

				<div data-monitor-ladder>
					<Heading level={3} size={5}>
						Plan ladder
					</Heading>
					<div style={{ width: "100%", overflowX: "auto", marginTop: "8px" }}>
						<table style={{ width: "100%", borderCollapse: "collapse" }}>
							<thead>
								<tr>
									<th style={TH_STYLE}>Provider</th>
									<th style={TH_STYLE}>Plan</th>
									<th style={TH_STYLE}>$/mo</th>
									<th style={TH_STYLE}>What it provides</th>
									<th style={TH_STYLE}>You</th>
								</tr>
							</thead>
							<tbody>
								{ladder.map((row) => (
									<tr
										key={`${row.provider}-${row.plan.id}`}
										data-monitor-ladder-row={`${row.provider}-${row.plan.id}`}
									>
										<td style={TD_STYLE}>{row.providerName}</td>
										<td style={{ ...TD_STYLE, fontWeight: row.current ? 700 : 400 }}>{row.plan.label}</td>
										<td style={TD_STYLE}>{formatUsd(row.plan.usdPerMonth)}</td>
										<td style={TD_STYLE}>{row.provides}</td>
										<td style={TD_STYLE}>{row.current ? <MiniTag text="CURRENT" color={GREEN} /> : ""}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>

				<div data-monitor-models>
					<Heading level={3} size={5}>
						Model cost on the {synthPlan.label} plan
					</Heading>
					<div style={{ fontSize: "12px", opacity: 0.8, margin: "4px 0 8px" }}>
						Allowances and API value scale the Go-plan reference by {synthPlan.allowanceMultiplier.toFixed(2)}×
						for {synthPlan.label}; the $ per 1M tokens is the plan's value rate (lower is more tokens per dollar).
					</div>
					<div style={{ width: "100%", overflowX: "auto" }}>
						<table style={{ width: "100%", borderCollapse: "collapse" }}>
							<thead>
								<tr>
									<th style={TH_STYLE}>Model</th>
									<th style={TH_STYLE}>Allowance / mo</th>
									<th style={TH_STYLE}>API value / mo</th>
									<th style={TH_STYLE}>$ / 1M tokens</th>
									<th style={TH_STYLE}>Sub in / out per 1M</th>
									<th style={TH_STYLE}>Pi usage this month</th>
								</tr>
							</thead>
							<tbody>
								{modelValues.map((v) => (
									<tr key={v.model.id} data-monitor-model-row={v.model.slug}>
										<td style={TD_STYLE}>
											{v.model.name}
											{v.model.beta ? " (beta)" : ""}
										</td>
										<td style={TD_STYLE}>{formatTokens(v.allowanceTokens)}</td>
										<td style={TD_STYLE}>{formatUsd(v.apiUsd)}</td>
										<td style={{ ...TD_STYLE, fontWeight: 600 }}>{formatUsd(v.usdPer1M)}</td>
										<td style={TD_STYLE}>
											{v.model.subInputPerM !== null ? formatUsd(v.model.subInputPerM) : "—"} /{" "}
											{v.model.subOutputPerM !== null ? formatUsd(v.model.subOutputPerM) : "—"}
										</td>
										<td style={TD_STYLE}>
											{formatTokens(v.model.piMonthTokens)} ({v.usedPercent.toFixed(1)}%)
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>

				<div style={{ fontSize: "12px", opacity: 0.75 }}>
					Checked: OpenCode Go <span data-monitor-go-checked>{formatDateTime(go.checkedAt, "—")}</span> · Synthetic{" "}
					<span data-monitor-synth-checked>{formatDateTime(synth.checkedAt, "—")}</span>
				</div>
			</VStack>
		</Card>
	);
}
