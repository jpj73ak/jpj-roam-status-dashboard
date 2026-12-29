// The Status Dashboard's tile on Home: it opens the dashboard app. Kept as a module of its own (the recipe's
// `home-tile.tsx` shape): a facet's files may not mix values from `/v1/web` with imports of `/v1/web/home`, so the
// tile's component (values from `/v1/web`) takes its props from `tile-part.ts`, which holds the `/v1/web/home`
// imports of the whole plugin.

import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import { DashboardApp } from "./contract.ts";
import { messages } from "./messages.ts";
import type { HomeTileProps, PixelGlyph } from "./tile-part.ts";

/** Two people on the brand's pixel grid: each cell its row, column and color. */
export const TILE_GLYPH: PixelGlyph = {
	columns: 5,
	cells: [
		[2, 0, "cyan"],
		[3, 0, "cyan"],
		[4, 0, "cyan"],
		[1, 1, "blue"],
		[2, 1, "blue"],
		[3, 1, "blue"],
		[4, 1, "blue"],
		[3, 2, "coral"],
		[4, 2, "coral"],
		[0, 3, "cyan"],
		[1, 3, "cyan"],
		[2, 3, "cyan"],
		[3, 3, "cyan"],
		[4, 3, "cyan"],
		[2, 4, "blue"],
		[3, 4, "blue"],
		[4, 4, "blue"],
	],
};

export function UpdateDashboardTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("home");
	useLayoutEffect(() => {
		onTile({ title, glyph: TILE_GLYPH, path: homePath([], DashboardApp) });
	}, [onTile, title]);
	return null;
}
