// Settings are `type` aliases (not interfaces) so they satisfy the SDK's
// JsonObject generic constraint via TypeScript's implicit index signatures.

/** Settings for the single-account key. */
export type SingleSettings = {
	/** Profile name from ~/.aws (credentials or config). */
	profile?: string;
	/** Optional display name shown on the key instead of the profile name. */
	label?: string;
	/** Auto-refresh interval in minutes; 0 = manual (press to refresh). */
	refreshMinutes?: number;
};

/** Settings for the two-account key. */
export type DualSettings = {
	/** First profile name. */
	profileA?: string;
	/** Second profile name. */
	profileB?: string;
	/** Optional display name for the first profile (defaults to the profile name). */
	labelA?: string;
	/** Optional display name for the second profile (defaults to the profile name). */
	labelB?: string;
	/** Auto-refresh interval in minutes; 0 = manual (press to refresh). */
	refreshMinutes?: number;
};

/** A successful month-to-date reading for one profile. */
export type CostReading = {
	/** The profile this reading is for. */
	profile: string;
	/** Numeric cost total for the month so far. */
	amount: number;
	/** Currency unit reported by Cost Explorer, e.g. "USD". */
	currency: string;
	/** Month start as "YYYY-MM-DD" (UTC), used for the month label. */
	start: string;
	/** Epoch millis when this reading was fetched. */
	fetchedAt: number;
};

/** What we currently know about a profile, fanned out to every key that uses it. */
export type ProfileState = {
	/** Last good reading, if we've ever gotten one. */
	reading?: CostReading;
	/** True when the latest fetch failed but we still have a last-good reading. */
	stale: boolean;
	/** Short hint shown when there's no reading yet (e.g. "creds", "login"). */
	errorHint?: string;
};
