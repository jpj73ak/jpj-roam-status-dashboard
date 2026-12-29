// The Status Dashboard app's piece of the address: which page tab is open (`/-/go`, `/-/synthetic`, `/-/monitor`,
// `/-/host`, `/-/log`, `/-/access`), so Back returns to the tab shown before and a reload lands on it. No segments is
// the start tab (Top Pick Now).

import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** The dashboard's page tabs, in bar order. */
export const DASHBOARD_TABS = ["now", "go", "synthetic", "monitor", "host", "log", "access"] as const;
export type DashboardTab = (typeof DASHBOARD_TABS)[number];
/** The tab drawn with no piece in the address. */
export const DASHBOARD_START_TAB: DashboardTab = "now";

/** Whether `value` names one of the dashboard's tabs (the address is a trust boundary). */
export function isDashboardTab(value: string): value is DashboardTab {
	return (DASHBOARD_TABS as readonly string[]).includes(value);
}

/** The app's route shape: one segment naming a tab, none at all for the start tab. */
export const dashboardRoute: RouteShape<DashboardTab> = {
	parse: (segments) => {
		const [first, ...rest] = segments;
		if (first === undefined) return { value: DASHBOARD_START_TAB, inner: [] };
		if (rest.length > 0 || !isDashboardTab(first)) return undefined;
		return { value: first, inner: [] };
	},
	format: (tab) => (tab === DASHBOARD_START_TAB ? [] : [tab]),
};
