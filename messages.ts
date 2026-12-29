// The plugin's texts people read: its app and Home tile titles, its page tabs and main actions.

import { updateDashboardPlugin } from "./plugin.ts";

export const messages = updateDashboardPlugin.messages({
	en: {
		appTitle: "Status Dashboard",
		itemTitle: "Status Dashboard",
		tickRead: "Open the dashboard",
		tickEdit: "Manage this item",
		home: "Status Dashboard",
		refresh: "Refresh",
		autoRefresh: "Auto-refresh every 20s",
		lastChecked: "Last checked",
		logTitle: "Update log",
		tabNow: "Top Pick Now",
		tabHost: "Host Stats",
		tabGo: "OpenCode Go Usage",
		tabSynthetic: "Synthetic Go Usage",
		tabMonitor: "AI Subscription Monitor",
		tabAccess: "Access",
	},
	de: {
		appTitle: "Status-Übersicht",
		itemTitle: "Status-Übersicht",
		tickRead: "Übersicht öffnen",
		tickEdit: "Diesen Eintrag verwalten",
		home: "Status-Übersicht",
		refresh: "Aktualisieren",
		autoRefresh: "Alle 20 s aktualisieren",
		lastChecked: "Zuletzt geprüft",
		logTitle: "Update-Protokoll",
		tabNow: "Top-Wahl jetzt",
		tabHost: "Host-Statistik",
		tabGo: "OpenCode Go Nutzung",
		tabSynthetic: "Synthetic Go Nutzung",
		tabMonitor: "KI-Abo-Monitor",
		tabAccess: "Zugriff",
	},
});
