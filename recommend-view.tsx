// The "Top Pick Now" tab of the Status Dashboard: a plain-language answer to "which provider/model should I use
// right now?" for the owner's preferred model (DeepSeek V4.1 Flash 1214) — use it now, wait how long, or use which
// next-best model for coding in Python, TypeScript, JavaScript, Rust or Go. Reads the live snapshot only.

import { Button, Card, Heading } from "@earendil-works/elanor-react";
import { RefreshIcon } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useState } from "react";
import type { HostAgent, OpenCodeGoInfo, SyntheticInfo } from "./contract.ts";
import { formatCountdown } from "./local-time.ts";
import {
	computeRecommendation,
	LANGUAGE_PROFILES,
	type LanguageProfile,
	type ModelRouteInfo,
	modelKey,
	PROFILE_LABELS,
	type RecommendPick,
	type RecommendResult,
	WORK_CATEGORIES,
	WORK_LABELS,
	WORK_SHORT,
	type WorkCategory,
} from "./recommend.ts";
import {
	AMBER,
	adviceColors,
	BLUE,
	CARD_STYLE,
	GREEN,
	HRow,
	MiniTag,
	MUTED_BORDER,
	RED,
	TD_STYLE,
	TH_STYLE,
	VStack,
} from "./ui.tsx";

const STATUS_COLOR: Record<string, string> = {
	ok: GREEN,
	peak: BLUE,
	quota: "#b45309",
	limited: RED,
	error: RED,
	unconfigured: "#6b7280",
	missing: "#6b7280",
};

function RouteStatusBadge({ route }: { route: ModelRouteInfo }) {
	return (
		<span data-recommend-route-badge={route.status}>
			<MiniTag text={route.statusLabel} color={STATUS_COLOR[route.status] ?? "#6b7280"} />
		</span>
	);
}

function chipStyle(active: boolean): CSSProperties {
	return {
		padding: "4px 10px",
		borderRadius: "999px",
		border: active ? "1px solid rgba(3, 105, 161, 0.7)" : MUTED_BORDER,
		background: active ? "rgba(3, 105, 161, 0.14)" : "transparent",
		fontSize: "12px",
		fontWeight: active ? 700 : 500,
		cursor: "pointer",
		color: "inherit",
	};
}

function langCardStyle(active: boolean): CSSProperties {
	return {
		display: "flex",
		flexDirection: "column",
		alignItems: "flex-start",
		gap: "1px",
		padding: "6px 10px",
		borderRadius: "9px",
		border: active ? "1px solid rgba(3, 105, 161, 0.7)" : MUTED_BORDER,
		background: active ? "rgba(3, 105, 161, 0.1)" : "rgba(128, 128, 128, 0.05)",
		cursor: "pointer",
		color: "inherit",
		textAlign: "left",
	};
}

function PickRow({ pick, rank }: { pick: RecommendPick; rank: number }) {
	return (
		<li
			data-recommend-pick={rank}
			data-recommend-pick-provider={pick.provider}
			data-recommend-pick-model={pick.modelId}
			style={{
				border: MUTED_BORDER,
				borderRadius: "10px",
				padding: "10px 12px",
				background: "rgba(128, 128, 128, 0.04)",
				listStyle: "none",
			}}
		>
			<VStack gap={4}>
				<HRow gap={8} between>
					<HRow gap={8}>
						<MiniTag text={`#${rank}`} color={rank === 1 ? GREEN : "#6b7280"} />
						<strong style={{ fontSize: "14px" }}>{pick.name}</strong>
						<MiniTag text={pick.providerLabel} color={pick.provider === "synthetic" ? BLUE : "#374151"} />
						<span style={{ fontSize: "12px", opacity: 0.85 }} data-recommend-pick-headline>
							{pick.headline}
						</span>
					</HRow>
					<span style={{ fontSize: "11.5px", opacity: 0.7 }}>score {pick.score}</span>
				</HRow>
				{pick.note !== "" && <div style={{ fontSize: "12.5px", lineHeight: 1.45 }}>{pick.note}</div>}
				<div style={{ fontSize: "12px", opacity: 0.88 }}>
					{pick.rateText}
					{pick.contextText !== "" ? ` · ${pick.contextText}` : ""}
					{pick.localText !== "" ? ` · ${pick.localText}` : ""}
				</div>
				<div style={{ fontSize: "12px", opacity: 0.88 }}>{pick.usageText}</div>
				{pick.workText !== "" && (
					<div data-recommend-pick-work style={{ fontSize: "11.5px", opacity: 0.8 }}>
						{pick.workText}
					</div>
				)}
				<div style={{ fontSize: "11.5px", opacity: 0.7 }}>Coding strength: {pick.basis}</div>
				<div style={{ fontSize: "12px" }}>
					<code>{pick.pickHint}</code>
				</div>
			</VStack>
		</li>
	);
}

const GLANCE_GRID: CSSProperties = {
	display: "grid",
	gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
	gap: "10px",
	width: "100%",
};

const GLANCE_CARD: CSSProperties = {
	boxSizing: "border-box",
	minWidth: 0,
	padding: "12px 14px",
	borderRadius: "10px",
	border: MUTED_BORDER,
	background: "rgba(128, 128, 128, 0.045)",
	display: "flex",
	flexDirection: "column",
	gap: "8px",
};

function providerTagColor(provider: string): string {
	return provider === "synthetic" ? BLUE : provider === "opencode-go" ? "#374151" : "#6b7280";
}

function GlanceTitle({ label, right, color }: { label: string; right?: string; color?: string }) {
	return (
		<HRow gap={8} between>
			<span
				style={{
					fontSize: "11.5px",
					fontWeight: 800,
					letterSpacing: "0.06em",
					opacity: 0.75,
					textTransform: "uppercase",
				}}
			>
				{label}
			</span>
			{right !== undefined && right !== "" && (
				<span
					style={{
						fontSize: "11px",
						fontWeight: 700,
						color: color,
						opacity: color === undefined ? 0.7 : 1,
						whiteSpace: "nowrap",
					}}
				>
					{right}
				</span>
			)}
		</HRow>
	);
}

/**
 * The Top Pick Now tab's at-a-glance strip: what Pi's sessions are using right now, the top pick now, and the
 * best alternative to save quota, side by side so the three are easy to compare.
 */
export function ModelGlance({ rec }: { rec: RecommendResult }) {
	const maxRows = 6;
	const shown = rec.inUse.slice(0, maxRows);
	const more = rec.inUse.length - shown.length;
	const top = rec.topPick;
	const save = rec.savePick;
	const isTopPick = (provider: string, modelId: string, name: string): boolean =>
		top.kind !== "none" &&
		top.provider === provider &&
		(modelKey(top.modelId) === modelKey(modelId) || modelKey(top.name) === modelKey(name));
	const isSavePick = (provider: string, modelId: string): boolean =>
		save !== null && save.provider === provider && modelKey(save.modelId) === modelKey(modelId);
	const levelColor = rec.level === "ok" ? GREEN : rec.level === "tip" ? BLUE : rec.level === "warn" ? AMBER : RED;

	return (
		<div data-recommend-glance style={GLANCE_GRID}>
			<div data-recommend-in-use style={GLANCE_CARD}>
				<GlanceTitle
					label="In use now"
					right={
						rec.inUse.length === 0
							? "no sessions"
							: `${rec.inUse.length} model${rec.inUse.length === 1 ? "" : "s"}`
					}
				/>
				{shown.length === 0 ? (
					<div style={{ fontSize: "12.5px", opacity: 0.72 }}>No Pi sessions are set to a model right now.</div>
				) : (
					<VStack gap={7}>
						{shown.map((u) => {
							const statusBits: string[] = [];
							if (u.busy > 0) statusBits.push(`${u.busy} busy`);
							if (u.idle > 0) statusBits.push(`${u.idle} idle`);
							if (u.offline > 0) statusBits.push(`${u.offline} offline`);
							const sessionText =
								statusBits.length > 0
									? statusBits.join(" · ")
									: `${u.sessions} session${u.sessions === 1 ? "" : "s"}`;
							return (
								<div
									key={`${u.provider}:${u.modelId}`}
									data-recommend-in-use-model={u.modelId}
									data-recommend-in-use-provider={u.provider}
								>
									<HRow gap={6}>
										<strong style={{ fontSize: "13px" }}>{u.name}</strong>
										<MiniTag text={u.providerLabel} color={providerTagColor(u.provider)} />
										{isTopPick(u.provider, u.modelId, u.name) && <MiniTag text="TOP PICK" color={GREEN} />}
										{isSavePick(u.provider, u.modelId) && <MiniTag text="SAVE PICK" color={BLUE} />}
									</HRow>
									<div style={{ fontSize: "11.5px", opacity: 0.82, marginTop: "2px", lineHeight: 1.45 }}>
										{sessionText}
										{u.status !== null && u.status !== "ok" && u.statusLabel !== "" && (
											<span style={{ color: STATUS_COLOR[u.status] ?? AMBER, fontWeight: 700 }}>
												{" · "}
												{u.statusLabel}
											</span>
										)}
										{u.rateText !== "" && <span> · {u.rateText}</span>}
									</div>
								</div>
							);
						})}
						{more > 0 && (
							<div style={{ fontSize: "11px", opacity: 0.65 }}>
								+{more} more model{more === 1 ? "" : "s"} (see Host Stats → Agents)
							</div>
						)}
					</VStack>
				)}
			</div>

			<div
				data-recommend-top-pick
				data-recommend-top-pick-kind={top.kind}
				data-recommend-top-pick-model={top.modelId}
				style={GLANCE_CARD}
			>
				<GlanceTitle label="Top pick now" right={top.badge} color={levelColor} />
				{top.kind === "none" ? (
					<div style={{ fontSize: "12.5px", opacity: 0.72 }}>{top.why}</div>
				) : (
					<VStack gap={5}>
						<HRow gap={6}>
							<strong data-recommend-top-pick-name style={{ fontSize: "15px" }}>
								{top.name}
							</strong>
							<MiniTag text={top.providerLabel} color={providerTagColor(top.provider ?? "")} />
							{top.inUse && <MiniTag text="IN USE" color={GREEN} />}
							{top.statusLabel !== "" && (
								<MiniTag text={top.statusLabel} color={STATUS_COLOR[top.status] ?? "#6b7280"} />
							)}
						</HRow>
						<div style={{ fontSize: "12px", lineHeight: 1.45 }}>{top.why}</div>
						{top.rateText !== "" && <div style={{ fontSize: "12px", opacity: 0.85 }}>{top.rateText}</div>}
						{top.availableText !== "" && (
							<div data-recommend-top-pick-available style={{ fontSize: "11.5px", opacity: 0.8 }}>
								{top.availableText}
							</div>
						)}
						{top.recentText !== "" && (
							<div data-recommend-top-pick-recent style={{ fontSize: "11.5px", opacity: 0.8 }}>
								{top.recentText}
							</div>
						)}
						{top.runwayText !== "" && (
							<div data-recommend-top-pick-runway style={{ fontSize: "11.5px", opacity: 0.85 }}>
								Runway: {top.runwayText}
							</div>
						)}
						{top.safety > 0 && (
							<div data-recommend-top-pick-safety style={{ fontSize: "11px", opacity: 0.7 }}>
								Safety score: {top.safety}/100 (headroom + recent-use runway)
							</div>
						)}
						{top.pickHint !== "" && (
							<div style={{ fontSize: "11.5px" }}>
								<code>{top.pickHint}</code>
							</div>
						)}
						{top.kind === "fallback" && (
							<div style={{ fontSize: "11px", opacity: 0.65 }}>
								DeepSeek V4.1 Flash 1214 isn&apos;t usable right now — this is the best usable alternative.
							</div>
						)}
					</VStack>
				)}
			</div>

			<div data-recommend-save-pick data-recommend-save-model={save?.modelId ?? ""} style={GLANCE_CARD}>
				<GlanceTitle label="Top alternative to save" right={save !== null ? save.headline : "none usable"} />
				{save === null ? (
					<div style={{ fontSize: "12.5px", opacity: 0.72 }}>No other model is usable right now.</div>
				) : (
					<VStack gap={5}>
						<HRow gap={6}>
							<strong data-recommend-save-pick-name style={{ fontSize: "15px" }}>
								{save.name}
							</strong>
							<MiniTag text={save.providerLabel} color={providerTagColor(save.provider)} />
							{rec.inUse.some((u) => isSavePick(u.provider, u.modelId)) && (
								<MiniTag text="IN USE" color={GREEN} />
							)}
						</HRow>
						<div style={{ fontSize: "12px", opacity: 0.85 }}>
							{save.shortRateText}
							{top.rateText !== "" && <span style={{ opacity: 0.8 }}> · top pick {top.rateText}</span>}
						</div>
						<div style={{ fontSize: "11.5px" }}>
							<code>{save.pickHint}</code>
						</div>
					</VStack>
				)}
			</div>
		</div>
	);
}

export function RecommendSection({
	go,
	synth,
	now,
	onRefresh,
	refreshing,
	agents,
}: {
	go: OpenCodeGoInfo;
	synth: SyntheticInfo;
	now: number;
	onRefresh: () => void;
	refreshing: boolean;
	agents?: readonly HostAgent[];
}) {
	const [profile, setProfile] = useState<LanguageProfile>("general");
	const [workCategories, setWorkCategories] = useState<WorkCategory[]>([]);
	const toggleWork = (category: WorkCategory) => {
		setWorkCategories((current) =>
			current.includes(category) ? current.filter((c) => c !== category) : [...current, category],
		);
	};
	const rec: RecommendResult = computeRecommendation(go, synth, now, profile, agents ?? [], workCategories);
	const colors = adviceColors(rec.level);
	const waiting = rec.waitMs > 0;

	return (
		<Card padded data-card="recommend" style={{ ...CARD_STYLE, height: "auto" }}>
			<VStack gap={14}>
				<HRow gap={10} between>
					<HRow gap={10}>
						<Heading level={2} size={4}>
							Recommended Provider / Model Now
						</Heading>
						<span data-recommend-verdict={rec.verdict}>
							<MiniTag
								text={rec.badge}
								color={
									rec.level === "ok"
										? GREEN
										: rec.level === "tip"
											? BLUE
											: rec.level === "warn"
												? "#b45309"
												: RED
								}
							/>
						</span>
					</HRow>
					<Button
						hierarchy="secondary"
						density="compact"
						iconStart={<RefreshIcon />}
						pending={refreshing}
						onClick={onRefresh}
						data-recommend-refresh
					>
						Refresh
					</Button>
				</HRow>

				{/* At a glance: what is in use now, the top pick now, and the best alternative to save */}
				<ModelGlance rec={rec} />

				{/* The answer in one place */}
				<div
					data-recommend-answer
					style={{
						border: colors.border,
						background: colors.bg,
						borderRadius: "10px",
						padding: "14px 16px",
					}}
				>
					<VStack gap={8}>
						<HRow gap={10}>
							<span
								data-recommend-badge
								style={{
									display: "inline-block",
									padding: "3px 10px",
									borderRadius: "999px",
									backgroundColor: colors.color,
									color: "#ffffff",
									fontSize: "11.5px",
									fontWeight: 700,
									letterSpacing: "0.03em",
									whiteSpace: "nowrap",
								}}
							>
								{rec.badge}
							</span>
							<strong data-recommend-headline style={{ fontSize: "17px", lineHeight: 1.3 }}>
								{rec.headline}
							</strong>
						</HRow>
						<div data-recommend-detail style={{ fontSize: "13.5px", lineHeight: 1.5 }}>
							{rec.detail}
						</div>
						{rec.topPick.kind === "workload" && (
							<div
								data-recommend-work-answer
								style={{
									padding: "8px 10px",
									borderRadius: "8px",
									border: "1px solid rgba(3, 105, 161, 0.45)",
									background: "rgba(3, 105, 161, 0.1)",
									fontSize: "13px",
									lineHeight: 1.5,
								}}
							>
								<strong>{rec.topPick.badge}</strong> — switch to <strong>{rec.topPick.name}</strong> on{" "}
								{rec.topPick.providerLabel}. {rec.topPick.why}
								{rec.topPick.pickHint !== "" && (
									<>
										{" "}
										<code>{rec.topPick.pickHint}</code>
									</>
								)}
							</div>
						)}
						{waiting && (
							<div data-recommend-wait style={{ fontSize: "13px" }}>
								{rec.verdict === "wait" ? "DeepSeek is available again" : "Flat rate returns"} at{" "}
								<strong>{rec.waitUntilText}</strong> — in{" "}
								<strong data-recommend-countdown>{formatCountdown(rec.waitMs)}</strong>
							</div>
						)}
						{rec.pickHint !== "" && (
							<div data-recommend-pick-hint style={{ fontSize: "13px" }}>
								<code>{rec.pickHint}</code>
							</div>
						)}
						<div style={{ fontSize: "11.5px", opacity: 0.7 }}>
							Preferred model: <strong>{rec.preferredName}</strong> — checked first every time; with a work
							category selected, the best fit for that work can win instead.
						</div>
					</VStack>
				</div>

				{/* The preferred model on each provider */}
				<div>
					<div style={{ fontSize: "13px", fontWeight: 700, marginBottom: "4px" }}>
						{rec.preferredName} on your providers
					</div>
					<div style={{ overflowX: "auto", width: "100%" }}>
						<table
							data-recommend-routes
							style={{ width: "100%", borderCollapse: "collapse", minWidth: "1100px" }}
						>
							<thead>
								<tr>
									<th style={TH_STYLE}>Provider</th>
									<th style={TH_STYLE}>Status</th>
									<th style={TH_STYLE}>Rate per 1M tokens</th>
									<th style={TH_STYLE}>Available now</th>
									<th style={TH_STYLE}>Recent use</th>
									<th style={TH_STYLE}>Runway &amp; safety</th>
									<th style={TH_STYLE}>Details</th>
								</tr>
							</thead>
							<tbody>
								{rec.routes.map((route) => (
									<tr
										key={route.provider}
										data-recommend-route={route.provider}
										data-recommend-route-status={route.status}
										data-recommend-route-safety={route.safety}
									>
										<td style={TD_STYLE}>
											<strong>{route.providerLabel}</strong>
											{route.pickIds.length > 0 && (
												<div style={{ fontSize: "11px", opacity: 0.7 }}>
													<code>{route.pickIds[0]}</code>
												</div>
											)}
										</td>
										<td style={TD_STYLE}>
											<RouteStatusBadge route={route} />
										</td>
										<td style={TD_STYLE}>{route.rateText !== "" ? route.rateText : "—"}</td>
										<td style={TD_STYLE} data-recommend-route-available>
											{route.availableText !== "" ? route.availableText : route.usageText || "—"}
										</td>
										<td style={TD_STYLE} data-recommend-route-recent>
											{route.recentText !== "" ? route.recentText : "—"}
										</td>
										<td style={TD_STYLE} data-recommend-route-runway>
											<div>{route.runwayText !== "" ? route.runwayText : "—"}</div>
											<div style={{ fontSize: "11px", opacity: 0.72, marginTop: "2px" }}>
												Safety {route.safety}/100
											</div>
										</td>
										<td style={TD_STYLE}>{route.detail}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</div>

				{/* What are you going to be doing? Work categories, multi-select */}
				<div data-recommend-work>
					<VStack gap={8}>
						<div>
							<div style={{ fontSize: "13px", fontWeight: 700 }}>
								What are you going to be doing? (pick one or more)
							</div>
							<div style={{ fontSize: "12px", opacity: 0.75, marginTop: "2px" }}>
								Workloads re-rank the picks and, once selected, the top pick, using model research plus the
								headroom, recent use and runway above.{workCategories.length > 0 ? ` ${rec.workWhy}` : ""}
							</div>
						</div>
						<HRow gap={6}>
							{WORK_CATEGORIES.map((each) => {
								const active = workCategories.includes(each);
								return (
									<button
										key={each}
										type="button"
										data-recommend-work-category={each}
										data-recommend-work-active={active ? "true" : "false"}
										aria-pressed={active}
										onClick={() => toggleWork(each)}
										style={chipStyle(active)}
									>
										{WORK_LABELS[each]}
									</button>
								);
							})}
						</HRow>
						<HRow gap={8}>
							{rec.workBest.map((wb) => {
								const active = workCategories.includes(wb.category);
								return (
									<button
										key={wb.category}
										type="button"
										data-recommend-work-best={wb.category}
										onClick={() => toggleWork(wb.category)}
										style={langCardStyle(active)}
									>
										<span style={{ fontSize: "11px", opacity: 0.7 }}>{WORK_SHORT[wb.category]}</span>
										<strong style={{ fontSize: "12.5px" }}>{wb.pick !== null ? wb.pick.name : "—"}</strong>
										<span style={{ fontSize: "11px", opacity: 0.75 }}>
											{wb.pick !== null
												? `${wb.pick.providerLabel}${wb.pick.workScore > 0 ? ` · fit ${Math.round(wb.pick.workScore)}` : ""}`
												: ""}
										</span>
									</button>
								);
							})}
						</HRow>
					</VStack>
				</div>

				{/* Fallbacks for coding work */}
				<div data-recommend-fallback>
					<VStack gap={8}>
						<div>
							<div style={{ fontSize: "13px", fontWeight: 700 }}>
								Best next choice when DeepSeek isn&apos;t the right pick
							</div>
							<div style={{ fontSize: "12px", opacity: 0.75, marginTop: "2px" }}>
								Ranked for coding in your languages
								{rec.workCategories.length > 0
									? ` + ${rec.workCategories.map((c) => WORK_SHORT[c]).join(" + ")}`
									: ""}
								. {rec.profileWhy}
								{rec.workCategories.length > 0 ? ` ${rec.workWhy}` : ""}
							</div>
						</div>
						<HRow gap={6}>
							{LANGUAGE_PROFILES.map((each) => (
								<button
									key={each}
									type="button"
									data-recommend-profile={each}
									data-recommend-profile-active={each === profile ? "true" : "false"}
									aria-pressed={each === profile}
									onClick={() => setProfile(each)}
									style={chipStyle(each === profile)}
								>
									{PROFILE_LABELS[each]}
								</button>
							))}
						</HRow>
						<HRow gap={8}>
							{rec.languageBest.map((lb) => (
								<button
									key={lb.profile}
									type="button"
									data-recommend-language-best={lb.profile}
									onClick={() => setProfile(lb.profile)}
									style={langCardStyle(profile === lb.profile)}
								>
									<span style={{ fontSize: "11px", opacity: 0.7 }}>{lb.label}</span>
									<strong style={{ fontSize: "12.5px" }}>{lb.pick !== null ? lb.pick.name : "—"}</strong>
									<span style={{ fontSize: "11px", opacity: 0.75 }}>
										{lb.pick !== null ? lb.pick.providerLabel : ""}
									</span>
								</button>
							))}
						</HRow>
						<ol
							data-recommend-picks
							style={{
								listStyle: "none",
								padding: 0,
								margin: 0,
								display: "flex",
								flexDirection: "column",
								gap: "8px",
							}}
						>
							{rec.picks.map((pick, index) => (
								<PickRow key={`${pick.provider}:${pick.modelId}`} pick={pick} rank={index + 1} />
							))}
							{rec.picks.length === 0 && (
								<li style={{ fontSize: "13px", opacity: 0.8, listStyle: "none" }}>
									No other models are usable right now — check the provider tabs above.
								</li>
							)}
						</ol>
						<div style={{ fontSize: "11px", opacity: 0.65 }} data-recommend-note>
							{rec.scoringNote}
						</div>
					</VStack>
				</div>
			</VStack>
		</Card>
	);
}
