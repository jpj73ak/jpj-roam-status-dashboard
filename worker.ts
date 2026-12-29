// Worker facet of `ops.update-dashboard`: a `make` agent tool so agents with a role in a place can put a dashboard
// item there. The item only links to the live read-only dashboard; making it changes nothing on the machine.

import { defineFacet, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	MAKER_NOTE,
	makeAsAgents,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { DashboardItemKind, MonitorId } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingTools(self, DashboardItemKind, {
		description: "Update Dashboard items: links to the live read-only VPS status dashboard in a project's list.",
		tools: ({ here }) => [
			defineTool({
				name: "make",
				description:
					`Makes an Update Dashboard item in your session, or in a place (${WORKSPACE_FROM}), named \`name\`. ` +
					`Answers \`{ monitor }\`. ${MAKER_NOTE}`,
				parameters: obj({
					workspace: opt(WorkspaceId),
					name: str({ min: 1, max: 200 }),
				}),
				structuredOutputSchema: obj({ monitor: MonitorId }),
				execute: async ({ workspace, name }, _api, context) =>
					answered({
						monitor: await chord(
							(ctx) => makeAsAgents(here, workspace, DashboardItemKind, { name, input: {} }, ctx),
							context,
						),
					}),
			}),
		],
	});
});
