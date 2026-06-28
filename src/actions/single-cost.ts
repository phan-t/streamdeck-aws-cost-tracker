import { action } from "@elgato/streamdeck";
import { formatCurrency } from "../aws/format";
import type { ProfileState, SingleSettings } from "../aws/types";
import { errorImage, ORANGE, singleCostImage } from "../render";
import { CostAction } from "./cost-action";

/** A single key showing one profile's month-to-date AWS cost. */
@action({ UUID: "tphan.awscost.single" })
export class SingleCost extends CostAction<SingleSettings> {
	protected override profilesOf(settings: SingleSettings): string[] {
		return settings.profile ? [settings.profile] : [];
	}

	protected override draw(states: Map<string, ProfileState>, settings: SingleSettings): string {
		const profile = settings.profile;
		if (!profile) return errorImage("AWS", "configure");

		// A custom label overrides the profile name everywhere it's shown.
		const display = settings.label?.trim() || profile;
		const state = states.get(profile);
		if (!state?.reading) return errorImage(display, state?.errorHint ?? "loading");

		return singleCostImage({
			profile: display,
			amountText: formatCurrency(state.reading.amount, state.reading.currency),
			accent: ORANGE,
			stale: state.stale,
		});
	}
}
