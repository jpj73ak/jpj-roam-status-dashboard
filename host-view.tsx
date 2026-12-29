// The Host tab of the Status Dashboard: CPU, memory, disk, network (with small history graphs), the Pi Roam agents
// running on this machine and the top apps by CPU / memory. Server data only; the tab runs no commands.

import { Button, Card, Heading } from "@earendil-works/elanor-react";
import { ErrorLine, RefreshIcon } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import type { HostAgent, HostHistoryPoint, HostInfo, HostProcess } from "./contract.ts";
import { formatUptime } from "./parse.ts";
import { AMBER, BLUE, CARD_STYLE, GREEN, HRow, MiniTag, MUTED_BORDER, RED, TD_STYLE, TH_STYLE, VStack } from "./ui.tsx";

const CPU_COLOR = "#2563eb";
const MEM_COLOR = "#7c3aed";
const NET_IN_COLOR = "#0d9488";
const NET_OUT_COLOR = "#d97706";
const OFFLINE_COLOR = "#6b7280";
const TRACK = "rgba(128, 128, 128, 0.22)";

const METRIC_GRID: CSSProperties = {
	display: "grid",
	gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))",
	gap: "14px",
	width: "100%",
};

const APPS_GRID: CSSProperties = {
	display: "grid",
	gridTemplateColumns: "repeat(auto-fit, minmax(430px, 1fr))",
	gap: "14px",
	width: "100%",
};

const TILE_STYLE: CSSProperties = {
	boxSizing: "border-box",
	minWidth: 0,
	padding: "14px 16px",
	borderRadius: "12px",
	border: MUTED_BORDER,
	background: "rgba(128, 128, 128, 0.05)",
	display: "flex",
	flexDirection: "column",
	gap: "10px",
};

/** Bytes in binary units ("13.6 GiB"). */
export function formatBytesIec(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${Math.round(bytes)} B`;
	const units = ["KiB", "MiB", "GiB", "TiB"];
	let value = bytes;
	let unit = "B";
	for (const next of units) {
		if (value < 1024) break;
		value /= 1024;
		unit = next;
	}
	return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${unit}`;
}

/** A per-second byte rate ("12.3 KiB/s"). */
export function formatRate(bps: number): string {
	return `${formatBytesIec(Math.max(0, bps))}/s`;
}

/** "just now", "12s ago", "3m ago", "2h 5m ago", "3d ago". */
export function formatAgo(atMs: number, now: number): string {
	if (atMs <= 0) return "—";
	const sec = Math.max(0, Math.round((now - atMs) / 1000));
	if (sec < 5) return "just now";
	if (sec < 60) return `${sec}s ago`;
	const min = Math.floor(sec / 60);
	if (min < 60) return `${min}m ago`;
	const hours = Math.floor(min / 60);
	if (hours < 24) return `${hours}h ${min % 60}m ago`;
	return `${Math.floor(hours / 24)}d ago`;
}

function usageColor(percent: number): string {
	if (percent >= 90) return RED;
	if (percent >= 70) return AMBER;
	return GREEN;
}

function UsageBar({
	percent,
	color,
	height = 8,
	label,
}: {
	percent: number;
	color?: string;
	height?: number;
	label?: string;
}) {
	const clamped = Math.min(100, Math.max(0, percent));
	return (
		<div
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={Math.round(clamped)}
			style={{ width: "100%", height, borderRadius: "999px", background: TRACK, overflow: "hidden" }}
		>
			<div style={{ width: `${clamped}%`, height: "100%", background: color ?? usageColor(clamped) }} />
		</div>
	);
}

type SparkSeries = { values: number[]; color: string; fill?: boolean };

function buildPath(values: number[], max: number, width: number, height: number, pad: number): string {
	const span = Math.max(1, values.length - 1);
	return values
		.map((value, index) => {
			const x = values.length === 1 ? width / 2 : (index / span) * width;
			const y = height - pad - (Math.min(max, Math.max(0, value)) / max) * (height - pad * 2);
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(" ");
}

/** A small inline SVG line chart (no external chart library). */
export function Sparkline({
	series,
	max,
	height = 46,
	label,
	dataAttr,
}: {
	series: readonly SparkSeries[];
	max: number;
	height?: number;
	label: string;
	dataAttr?: string;
}) {
	const width = 240;
	const pad = 3;
	const count = Math.max(0, ...series.map((s) => s.values.length));
	if (count < 2) {
		return (
			<div
				data-sparkline-empty
				style={{
					height,
					borderRadius: "8px",
					border: "1px dashed rgba(128, 128, 128, 0.35)",
					display: "flex",
					alignItems: "center",
					justifyContent: "center",
					fontSize: "11px",
					opacity: 0.6,
				}}
			>
				Collecting samples…
			</div>
		);
	}
	const safeMax = Math.max(max, 1);
	return (
		<svg
			data-sparkline={dataAttr}
			role="img"
			aria-label={label}
			viewBox={`0 0 ${width} ${height}`}
			preserveAspectRatio="none"
			style={{ width: "100%", height, display: "block", overflow: "visible" }}
		>
			{series.map((s) => {
				if (s.values.length < 2) return null;
				const points = buildPath(s.values, safeMax, width, height, pad);
				const area = `${pad},${height - pad} ${points} ${width - pad},${height - pad}`;
				return (
					<g key={s.color}>
						{s.fill === true && <polygon points={area} fill={s.color} opacity={0.14} />}
						<polyline
							points={points}
							fill="none"
							stroke={s.color}
							strokeWidth={1.8}
							strokeLinejoin="round"
							strokeLinecap="round"
							vectorEffect="non-scaling-stroke"
						/>
					</g>
				);
			})}
		</svg>
	);
}

function TileHeader({ title, right }: { title: string; right?: string }) {
	return (
		<HRow gap={8} between>
			<span
				style={{
					fontSize: "12px",
					fontWeight: 700,
					letterSpacing: "0.06em",
					opacity: 0.72,
					textTransform: "uppercase",
				}}
			>
				{title}
			</span>
			{right !== undefined && <span style={{ fontSize: "11.5px", opacity: 0.7 }}>{right}</span>}
		</HRow>
	);
}

function BigStat({ value, sub, dataAttr }: { value: string; sub?: string; dataAttr?: string }) {
	return (
		<div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
			<span
				data-host-stat={dataAttr}
				style={{ fontSize: "27px", fontWeight: 800, lineHeight: 1.05, letterSpacing: "-0.02em" }}
			>
				{value}
			</span>
			{sub !== undefined && <span style={{ fontSize: "12.5px", opacity: 0.72 }}>{sub}</span>}
		</div>
	);
}

function CpuTile({ host }: { host: HostInfo }) {
	const { cpu } = host;
	const coresText = `${cpu.cores} ${cpu.cores === 1 ? "core" : "cores"}`;
	return (
		<div data-host-cpu style={TILE_STYLE}>
			<TileHeader title="CPU" right={coresText} />
			<BigStat value={`${cpu.usagePercent.toFixed(1)}%`} sub="busy" dataAttr="cpu-percent" />
			<UsageBar percent={cpu.usagePercent} color={CPU_COLOR} label="CPU busy" />
			<Sparkline
				dataAttr="cpu"
				label="CPU busy percent history"
				max={100}
				series={[{ values: host.history.map((p) => p.cpuPercent), color: CPU_COLOR, fill: true }]}
			/>
			{cpu.perCore.length > 0 && (
				<div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(62px, 1fr))", gap: "8px" }}>
					{cpu.perCore.map((percent, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: cores are a fixed positional list (core 0, core 1, …)
						<div key={`core-${index}`} style={{ minWidth: 0 }}>
							<div
								style={{ display: "flex", justifyContent: "space-between", fontSize: "10.5px", opacity: 0.7 }}
							>
								<span>core {index}</span>
								<span>{percent.toFixed(0)}%</span>
							</div>
							<UsageBar
								percent={percent}
								color={percent >= 85 ? AMBER : CPU_COLOR}
								height={5}
								label={`core ${index}`}
							/>
						</div>
					))}
				</div>
			)}
			<div style={{ fontSize: "12px", opacity: 0.82 }}>
				Load <strong>{cpu.load1.toFixed(2)}</strong> · {cpu.load5.toFixed(2)} · {cpu.load15.toFixed(2)}
				<span style={{ opacity: 0.7 }}>
					{" "}
					· {cpu.procsRunning} running / {cpu.procsTotal} procs
				</span>
			</div>
			<div style={{ fontSize: "11px", opacity: 0.62 }}>
				user {cpu.userPercent.toFixed(1)}% · sys {cpu.systemPercent.toFixed(1)}% · iowait{" "}
				{cpu.iowaitPercent.toFixed(1)}%
			</div>
			{cpu.model !== "" && (
				<div
					style={{
						fontSize: "11px",
						opacity: 0.58,
						overflow: "hidden",
						textOverflow: "ellipsis",
						whiteSpace: "nowrap",
					}}
					title={cpu.model}
				>
					{cpu.model}
				</div>
			)}
		</div>
	);
}

function MemoryTile({ host }: { host: HostInfo }) {
	const { memory } = host;
	const swapUsed = Math.max(0, memory.swapTotalBytes - memory.swapFreeBytes);
	return (
		<div data-host-mem style={TILE_STYLE}>
			<TileHeader title="Memory" right={`${formatBytesIec(memory.totalBytes)} total`} />
			<BigStat
				value={`${memory.usedPercent.toFixed(1)}%`}
				sub={`${formatBytesIec(memory.usedBytes)} used · ${formatBytesIec(memory.availableBytes)} available`}
				dataAttr="mem-percent"
			/>
			<UsageBar percent={memory.usedPercent} color={MEM_COLOR} label="Memory used" />
			<Sparkline
				dataAttr="mem"
				label="Memory used percent history"
				max={100}
				series={[{ values: host.history.map((p) => p.memPercent), color: MEM_COLOR, fill: true }]}
			/>
			<div style={{ fontSize: "12px", opacity: 0.82 }}>
				Cache {formatBytesIec(memory.cachedBytes)} · Buffers {formatBytesIec(memory.buffersBytes)} · Free{" "}
				{formatBytesIec(memory.freeBytes)}
			</div>
			{memory.swapTotalBytes > 0 ? (
				<div style={{ fontSize: "11px", opacity: 0.66 }}>
					Swap {formatBytesIec(swapUsed)} / {formatBytesIec(memory.swapTotalBytes)} used
				</div>
			) : (
				<div style={{ fontSize: "11px", opacity: 0.58 }}>No swap</div>
			)}
		</div>
	);
}

function DiskTile({ host }: { host: HostInfo }) {
	return (
		<div data-host-disk style={TILE_STYLE}>
			<TileHeader
				title="Disk"
				right={host.disks.length === 1 ? "1 filesystem" : `${host.disks.length} filesystems`}
			/>
			{host.disks.length === 0 ? (
				<div style={{ fontSize: "12.5px", opacity: 0.7 }}>No real filesystems found in /proc/mounts.</div>
			) : (
				<VStack gap={10}>
					{host.disks.map((disk) => (
						<div key={disk.mount} data-host-disk-row={disk.mount} style={{ minWidth: 0 }}>
							<div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "12.5px" }}>
								<span
									style={{
										fontWeight: 600,
										overflow: "hidden",
										textOverflow: "ellipsis",
										whiteSpace: "nowrap",
									}}
									title={`${disk.device} (${disk.fsType})`}
								>
									{disk.mount}
									<span style={{ fontWeight: 400, opacity: 0.6 }}> · {disk.fsType}</span>
								</span>
								<span style={{ whiteSpace: "nowrap" }}>
									<strong>{formatBytesIec(disk.usedBytes)}</strong> / {formatBytesIec(disk.totalBytes)}
								</span>
							</div>
							<div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px" }}>
								<UsageBar percent={disk.usedPercent} label={`${disk.mount} used`} />
								<span
									style={{
										fontSize: "11px",
										opacity: 0.72,
										width: "46px",
										textAlign: "right",
										whiteSpace: "nowrap",
									}}
								>
									{disk.usedPercent.toFixed(0)}%
								</span>
							</div>
							<div style={{ fontSize: "10.5px", opacity: 0.58 }}>
								{formatBytesIec(disk.availableBytes)} free · {disk.device}
							</div>
						</div>
					))}
				</VStack>
			)}
		</div>
	);
}

function NetworkTile({ host }: { host: HostInfo }) {
	const { network, history } = host;
	const peak = Math.max(1, ...history.map((p) => Math.max(p.rxBps, p.txBps)));
	return (
		<div data-host-net style={TILE_STYLE}>
			<TileHeader title="Network" right={`${network.interfaces.length} interfaces`} />
			<div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
				<div>
					<div style={{ fontSize: "11px", color: NET_IN_COLOR, fontWeight: 700 }}>↓ IN</div>
					<span data-host-stat="net-in" style={{ fontSize: "22px", fontWeight: 800, letterSpacing: "-0.02em" }}>
						{formatRate(network.rxRateBps)}
					</span>
				</div>
				<div>
					<div style={{ fontSize: "11px", color: NET_OUT_COLOR, fontWeight: 700 }}>↑ OUT</div>
					<span data-host-stat="net-out" style={{ fontSize: "22px", fontWeight: 800, letterSpacing: "-0.02em" }}>
						{formatRate(network.txRateBps)}
					</span>
				</div>
			</div>
			<Sparkline
				dataAttr="net"
				label="Network in/out rate history"
				max={peak}
				series={[
					{ values: history.map((p) => p.rxBps), color: NET_IN_COLOR, fill: true },
					{ values: history.map((p) => p.txBps), color: NET_OUT_COLOR, fill: true },
				]}
			/>
			<VStack gap={6}>
				{network.interfaces.map((iface) => (
					<div key={iface.name} data-host-iface={iface.name} style={{ minWidth: 0 }}>
						<div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "11.5px" }}>
							<span
								style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
							>
								{iface.name}
							</span>
							<span style={{ whiteSpace: "nowrap" }}>
								<span style={{ color: NET_IN_COLOR, fontWeight: 700 }}>↓ {formatRate(iface.rxRateBps)}</span>{" "}
								<span style={{ color: NET_OUT_COLOR, fontWeight: 700 }}>↑ {formatRate(iface.txRateBps)}</span>
							</span>
						</div>
						<div
							style={{
								fontSize: "10.5px",
								opacity: 0.6,
								whiteSpace: "nowrap",
								overflow: "hidden",
								textOverflow: "ellipsis",
							}}
						>
							total ↓ {formatBytesIec(iface.rxBytes)} · ↑ {formatBytesIec(iface.txBytes)} ·{" "}
							{iface.rxPackets.toLocaleString()} / {iface.txPackets.toLocaleString()} pkts
						</div>
					</div>
				))}
			</VStack>
		</div>
	);
}

const AGENT_STATUS: Record<string, { label: string; color: string }> = {
	busy: { label: "BUSY", color: GREEN },
	idle: { label: "IDLE", color: BLUE },
	failed: { label: "FAILED", color: RED },
	stopped: { label: "STOPPED", color: AMBER },
	offline: { label: "OFFLINE", color: OFFLINE_COLOR },
};

function AgentStatusPill({ status }: { status: string }) {
	const look = AGENT_STATUS[status] ?? { label: status.toUpperCase(), color: OFFLINE_COLOR };
	return (
		<span
			data-agent-status-pill={status}
			style={{
				display: "inline-flex",
				alignItems: "center",
				gap: "6px",
				padding: "2px 9px 2px 8px",
				borderRadius: "999px",
				fontSize: "10.5px",
				fontWeight: 700,
				letterSpacing: "0.04em",
				background: `${look.color}22`,
				color: look.color,
				border: `1px solid ${look.color}66`,
				whiteSpace: "nowrap",
			}}
		>
			<span
				style={{
					width: "7px",
					height: "7px",
					borderRadius: "999px",
					background: look.color,
					display: "inline-block",
				}}
			/>
			{look.label}
		</span>
	);
}

function agentDoing(agent: HostAgent, now: number): string {
	if (agent.status === "busy") {
		const parts: string[] = [];
		if (agent.activity !== "") parts.push(agent.activity);
		if (agent.rounds > 0) parts.push(`round ${agent.rounds}`);
		if (agent.busySinceMs > 0) parts.push(`for ${formatUptime(Math.max(0, (now - agent.busySinceMs) / 1000))}`);
		if (agent.pending > 0) parts.push(`${agent.pending} queued`);
		return parts.join(" · ") || "working";
	}
	if (agent.status === "failed" || agent.status === "stopped") return agent.activity || agent.status;
	if (agent.status === "idle") return agent.pending > 0 ? `waiting · ${agent.pending} queued` : "waiting for work";
	return "—";
}

/** The Pi Roam agents/sessions list with live status. Busy and loaded sessions always show; old offline ones fold. */
export function AgentsTable({ host, now }: { host: HostInfo; now: number }) {
	const { agents, agentCounts } = host;
	const [showAll, setShowAll] = useState(false);
	const live = agents.filter((a) => a.status !== "offline");
	const offline = agents.filter((a) => a.status === "offline");
	const foldedOffline = offline.slice(0, 5);
	const visible = showAll ? agents : [...live, ...foldedOffline];
	const hiddenOffline = offline.length - foldedOffline.length;
	return (
		<div data-host-agents style={{ ...TILE_STYLE, gap: "12px" }}>
			<HRow gap={12} between>
				<Heading level={3} size={5}>
					Agents
				</Heading>
				<HRow gap={8}>
					<MiniTag text={`${agentCounts.busy} BUSY`} color={agentCounts.busy > 0 ? GREEN : OFFLINE_COLOR} />
					<MiniTag text={`${agentCounts.idle} LOADED`} color={BLUE} />
					<MiniTag text={`${agentCounts.offline} OFFLINE`} color={OFFLINE_COLOR} />
					{agentCounts.archived > 0 && <MiniTag text={`${agentCounts.archived} ARCHIVED`} color="#57534e" />}
				</HRow>
			</HRow>
			{agents.length === 0 ? (
				<div style={{ fontSize: "12.5px", opacity: 0.72 }}>
					No Pi Roam sessions found{host.ok ? " in this Pi's store" : ""}. Sessions appear here as soon as they
					exist.
				</div>
			) : (
				<div style={{ overflowX: "auto", width: "100%" }}>
					<table data-host-agent-table style={{ width: "100%", borderCollapse: "collapse", minWidth: "780px" }}>
						<thead>
							<tr>
								<th style={TH_STYLE}>Status</th>
								<th style={TH_STYLE}>Session</th>
								<th style={TH_STYLE}>Model</th>
								<th style={TH_STYLE}>Doing</th>
								<th style={TH_STYLE}>Worker</th>
								<th style={TH_STYLE}>Last active</th>
							</tr>
						</thead>
						<tbody>
							{visible.map((agent) => (
								<tr
									key={agent.session !== "" ? agent.session : `pid-${agent.workerPid ?? 0}`}
									data-agent={agent.session}
									data-agent-status={agent.status}
								>
									<td style={TD_STYLE}>
										<AgentStatusPill status={agent.status} />
									</td>
									<td style={{ ...TD_STYLE, maxWidth: "340px" }}>
										<div style={{ fontWeight: 600, fontSize: "12.5px" }}>{agent.title}</div>
										{(agent.project !== "" || agent.folder !== "") && (
											<div style={{ fontSize: "11px", opacity: 0.62, marginTop: "2px" }}>
												{agent.project !== "" && <span>{agent.project}</span>}
												{agent.project !== "" && agent.folder !== "" && " · "}
												{agent.folder !== "" && (
													<span
														style={{
															fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
														}}
													>
														{agent.folder}
													</span>
												)}
											</div>
										)}
									</td>
									<td style={TD_STYLE}>
										<div
											style={{
												fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
												fontSize: "11.5px",
											}}
										>
											{agent.model !== "" ? agent.model : "—"}
										</div>
										{agent.provider !== "" && (
											<div style={{ fontSize: "10.5px", opacity: 0.62 }}>{agent.provider}</div>
										)}
									</td>
									<td style={{ ...TD_STYLE, fontSize: "12px" }}>
										<span style={{ opacity: agent.status === "offline" ? 0.55 : 0.92 }}>
											{agentDoing(agent, now)}
										</span>
										{agent.subagents > 0 && (
											<div style={{ fontSize: "10.5px", opacity: 0.62, marginTop: "2px" }}>
												{agent.subagents} subagent{agent.subagents === 1 ? "" : "s"}
												{agent.busyConversations > 1 ? ` · ${agent.busyConversations} working` : ""}
											</div>
										)}
									</td>
									<td style={{ ...TD_STYLE, fontSize: "11.5px", whiteSpace: "nowrap" }}>
										{agent.running ? (
											<>
												<div>
													pid {agent.workerPid ?? "—"} ·{" "}
													{agent.workerMemBytes !== null ? formatBytesIec(agent.workerMemBytes) : "—"}
												</div>
												<div style={{ fontSize: "10.5px", opacity: 0.62 }}>
													{(agent.workerCpuPercent ?? 0).toFixed(1)}% cpu
												</div>
											</>
										) : (
											<span style={{ opacity: 0.55 }}>not loaded</span>
										)}
									</td>
									<td
										style={{ ...TD_STYLE, fontSize: "11.5px", whiteSpace: "nowrap" }}
										title={agent.lastActivityMs > 0 ? new Date(agent.lastActivityMs).toLocaleString() : ""}
									>
										{formatAgo(agent.lastActivityMs, now)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
					{offline.length > foldedOffline.length && (
						<div style={{ marginTop: "10px" }}>
							<Button
								hierarchy="secondary"
								density="compact"
								onClick={() => setShowAll((v) => !v)}
								data-host-agents-toggle
							>
								{showAll
									? `Show fewer sessions (${live.length + Math.min(offline.length, 5)} of ${agents.length})`
									: `Show all ${agents.length} sessions (+${hiddenOffline} offline)`}
							</Button>
						</div>
					)}
				</div>
			)}
		</div>
	);
}

function ProcessRows({ rows, metric }: { rows: readonly HostProcess[]; metric: "cpu" | "mem" }) {
	if (rows.length === 0) return <div style={{ fontSize: "12.5px", opacity: 0.7 }}>No processes seen.</div>;
	const maxValue = Math.max(1, ...rows.map((p) => (metric === "cpu" ? p.cpuPercent : p.memPercent)));
	return (
		<VStack gap={8}>
			{rows.map((proc) => {
				const primary = metric === "cpu" ? `${proc.cpuPercent.toFixed(1)}%` : formatBytesIec(proc.memBytes);
				const secondary = metric === "cpu" ? formatBytesIec(proc.memBytes) : `${proc.cpuPercent.toFixed(1)}% cpu`;
				const ratio = metric === "cpu" ? (proc.cpuPercent / maxValue) * 100 : (proc.memPercent / maxValue) * 100;
				return (
					<div key={`${metric}-${proc.pid}`} data-host-proc={`${metric}-${proc.pid}`} style={{ minWidth: 0 }}>
						<div
							style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "baseline" }}
						>
							<span
								style={{
									fontSize: "12.5px",
									fontWeight: 600,
									overflow: "hidden",
									textOverflow: "ellipsis",
									whiteSpace: "nowrap",
									minWidth: 0,
								}}
								title={proc.command}
							>
								{proc.label}
								<span style={{ fontWeight: 400, opacity: 0.55 }}> · {proc.pid}</span>
								{proc.kind !== "app" && (
									<span
										style={{
											marginLeft: "6px",
											fontWeight: 700,
											fontSize: "10px",
											color: proc.kind === "pi-worker" ? BLUE : MEM_COLOR,
										}}
									>
										{proc.kind === "pi-worker" ? "PI WORKER" : "PI SERVER"}
									</span>
								)}
							</span>
							<span style={{ fontSize: "12px", whiteSpace: "nowrap" }}>
								<strong>{primary}</strong>
								<span style={{ opacity: 0.62 }}> · {secondary}</span>
							</span>
						</div>
						<div style={{ marginTop: "3px" }}>
							<UsageBar
								percent={ratio}
								color={metric === "cpu" ? CPU_COLOR : MEM_COLOR}
								height={5}
								label={`${proc.label} ${metric}`}
							/>
						</div>
						<div
							style={{
								fontSize: "10.5px",
								opacity: 0.5,
								fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
								overflow: "hidden",
								textOverflow: "ellipsis",
								whiteSpace: "nowrap",
							}}
							title={proc.command}
						>
							{proc.command}
						</div>
					</div>
				);
			})}
		</VStack>
	);
}

/** Top processes by CPU and by memory side by side. */
export function TopApps({ host }: { host: HostInfo }) {
	return (
		<div style={APPS_GRID}>
			<div data-host-top-cpu style={TILE_STYLE}>
				<TileHeader title="Top apps · CPU" right={`${host.processes.total} processes`} />
				<ProcessRows rows={host.processes.topCpu} metric="cpu" />
			</div>
			<div data-host-top-mem style={TILE_STYLE}>
				<TileHeader title="Top apps · memory" right={`${host.processes.total} processes`} />
				<ProcessRows rows={host.processes.topMem} metric="mem" />
			</div>
		</div>
	);
}

/** Legend item for the small history graphs. */
function Legend({ color, text }: { color: string; text: string }) {
	return (
		<span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", opacity: 0.8 }}>
			<span
				style={{ width: "12px", height: "3px", borderRadius: "2px", background: color, display: "inline-block" }}
			/>
			{text}
		</span>
	);
}

/** The Host tab: CPU, memory, disks, network graphs, agents and top apps. */
export function HostSection({
	host,
	now,
	onRefresh,
	refreshing,
	refreshError,
}: {
	host: HostInfo;
	now: number;
	onRefresh: () => void;
	refreshing: boolean;
	refreshError?: string;
}) {
	const windowText =
		host.history.length > 1
			? `${host.history.length} samples · last ${formatUptime(host.historyWindowMs / 1000)}`
			: "history builds up every 20s";
	const sampledText = host.sampledAt !== "" ? new Date(host.sampledAt).toLocaleTimeString() : "—";
	return (
		<Card padded data-card="host" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={16}>
				<HRow gap={10} between>
					<Heading level={2} size={4}>
						Host health
					</Heading>
					<HRow gap={10}>
						<span style={{ fontSize: "12px", opacity: 0.7 }} data-host-sampled>
							Sampled {sampledText} · {windowText}
						</span>
						<Button
							hierarchy="secondary"
							density="compact"
							iconStart={<RefreshIcon />}
							pending={refreshing}
							onClick={onRefresh}
							data-host-refresh
						>
							Refresh
						</Button>
					</HRow>
				</HRow>

				{!host.ok ? (
					<div
						data-host-missing
						style={{
							padding: "14px 16px",
							borderRadius: "8px",
							border: "1px dashed rgba(128, 128, 128, 0.45)",
							fontSize: "13.5px",
						}}
					>
						{host.error !== "" ? `Host stats unavailable: ${host.error}` : "Collecting host stats…"}
					</div>
				) : (
					<>
						<div style={{ fontSize: "12.5px", opacity: 0.85 }} data-host-identity>
							<strong>{host.hostname}</strong>
							{host.osName !== "" && <> · {host.osName}</>} · kernel {host.kernel} ({host.arch}) · up{" "}
							{formatUptime(host.uptimeSec)}
						</div>

						<div style={METRIC_GRID}>
							<CpuTile host={host} />
							<MemoryTile host={host} />
							<DiskTile host={host} />
							<NetworkTile host={host} />
						</div>

						<HRow gap={14}>
							<Legend color={CPU_COLOR} text="CPU %" />
							<Legend color={MEM_COLOR} text="Memory %" />
							<Legend color={NET_IN_COLOR} text="Network in" />
							<Legend color={NET_OUT_COLOR} text="Network out" />
						</HRow>

						<AgentsTable host={host} now={now} />
						<TopApps host={host} />
					</>
				)}

				<ErrorLine text={refreshError} />
			</VStack>
		</Card>
	);
}

/** Exposed for tests: the pure history series the graphs draw. */
export function historySeries(history: readonly HostHistoryPoint[]): {
	cpu: number[];
	mem: number[];
	rx: number[];
	tx: number[];
} {
	return {
		cpu: history.map((p) => p.cpuPercent),
		mem: history.map((p) => p.memPercent),
		rx: history.map((p) => p.rxBps),
		tx: history.map((p) => p.txBps),
	};
}
