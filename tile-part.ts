// The Status Dashboard's `homePart` registration, a module of its own: it takes values only from
// `/v1/web/home` (a facet file may not also take values from `/v1/web` there, so the tile's component lives in
// `home-tile.tsx` and the web facet passes it in).

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import type { ComponentType } from "react";
import { updateDashboardPlugin } from "./plugin.ts";

/** Contributes the dashboard's tile to Home. */
export function registerDashboardTile(self: FacetSelf, component: ComponentType<HomeTileProps>): void {
	homePart(self, { slot: "tile", part: updateDashboardPlugin.id("tile"), component });
}

export type { HomeTileProps, PixelGlyph };
