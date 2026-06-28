import { action } from "@elgato/streamdeck";
import { formatCurrency } from "../aws/format";
import type { DualSettings, ProfileState } from "../aws/types";
import { BLUE, type DualRow, dualCostImage, ORANGE } from "../render";
import { CostAction } from "./cost-action";

/** A single key showing two profiles' month-to-date AWS costs, stacked. */
@action({ UUID: "tphan.awscost.dual" })
export class DualCost extends CostAction<DualSettings> {
	protected override profilesOf(settings: DualSettings): string[] {
		const both = [settings.profileA, settings.profileB].filter((p): p is string => !!p);
		return [...new Set(both)]; // de-dupe so the same profile is fetched once
	}

	protected override draw(states: Map<string, ProfileState>, settings: DualSettings): string {
		const row = (profile: string | undefined, accent: string, labelOverride?: string): DualRow => {
			if (!profile) return { label: "—", accent, hint: "set" };
			// A custom label overrides the profile name on this row.
			const display = labelOverride?.trim() || profile;
			const state = states.get(profile);
			if (!state?.reading) return { label: display, accent, hint: state?.errorHint ?? "…" };
			return {
				label: display,
				accent,
				amountText: formatCurrency(state.reading.amount, state.reading.currency),
				stale: state.stale,
			};
		};

		return dualCostImage({
			rows: [row(settings.profileA, ORANGE, settings.labelA), row(settings.profileB, BLUE, settings.labelB)],
		});
	}
}
