import streamDeck from "@elgato/streamdeck";
import { AwsCostError, fetchMonthToDateCost } from "../aws/client";
import type { ProfileState } from "../aws/types";

/** One visible key the poller is driving. */
export type KeySpec = {
	/** The Stream Deck action/context id. */
	id: string;
	/** Distinct, non-empty profiles this key needs (1 or 2). */
	profiles: string[];
	/** Auto-refresh interval in millis; 0 = manual (fetch once when shown, then on press). */
	intervalMs: number;
	/** Paint this key from the given per-profile states. */
	render: (states: Map<string, ProfileState>) => void | Promise<void>;
};

/** Per-profile fetch state, shared by every key that references the profile. */
type ProfileRuntime = {
	state: ProfileState;
	/** Epoch millis of the last *successful* fetch (drives freshness). */
	fetchedAt?: number;
	/** In-flight fetch, so concurrent keys coalesce onto one request. */
	inflight?: Promise<void>;
	backoffStep: number;
	retryTimer?: ReturnType<typeof setTimeout>;
	/** Message of the current failure run; used to log only when the reason changes. */
	lastFailureMsg?: string;
};

const RETRY_BASE_MS = 60_000;
const RETRY_CAP_MS = 15 * 60_000;

/**
 * Shared scheduler for every cost key across both action types.
 *
 * Cost matters here: each Cost Explorer request is billed (~$0.01), so a profile
 * must be fetched at most once per its required freshness window — no matter how
 * many keys (single or dual) reference it. Keys therefore share **one** per-profile
 * cache: a key only triggers a network fetch when its profile's cached reading is
 * older than that key's own interval; otherwise it paints from cache for free.
 *
 * Each key self-schedules with its own `setTimeout` at its configured interval. A
 * profile shared by a 1-hour key and a 6-hour key is refreshed hourly by the first;
 * the second always finds it fresh and never spends. Transient failures (throttle /
 * network) trigger a short per-profile backoff retry so the key recovers quickly;
 * configuration failures (bad profile, expired login, missing permission) do not
 * auto-retry — they wait for the next interval, a key press, or a settings change.
 *
 * Cache softening: once a profile has a good reading, a failed refresh keeps that
 * reading on screen marked **stale** (dimmed) rather than flipping to an error.
 */
class Poller {
	private readonly keys = new Map<string, { spec: KeySpec; timer?: ReturnType<typeof setTimeout> }>();
	private readonly profiles = new Map<string, ProfileRuntime>();

	/** Add or replace a key, repaint it, ensure its profiles are fresh, and (re)arm its timer. */
	upsert(spec: KeySpec): void {
		const existing = this.keys.get(spec.id);
		if (existing?.timer) clearTimeout(existing.timer);
		this.keys.set(spec.id, { spec });
		this.pruneProfiles();
		void this.serviceKey(spec, false);
	}

	/** Drop a key and stop its timer; prune any profile no key needs anymore. */
	remove(id: string): void {
		const entry = this.keys.get(id);
		if (entry?.timer) clearTimeout(entry.timer);
		this.keys.delete(id);
		this.pruneProfiles();
	}

	/** Key press → force an immediate refresh of that key's profiles. */
	press(id: string): void {
		const entry = this.keys.get(id);
		if (entry) void this.serviceKey(entry.spec, true);
	}

	private runtime(profile: string): ProfileRuntime {
		let rt = this.profiles.get(profile);
		if (!rt) {
			rt = { state: { stale: false }, backoffStep: 0 };
			this.profiles.set(profile, rt);
		}
		return rt;
	}

	private async serviceKey(spec: KeySpec, force: boolean): Promise<void> {
		// Paint immediately from whatever we already have, so the key never sits blank.
		await this.renderSpec(spec);
		const maxAge = force ? 0 : spec.intervalMs > 0 ? spec.intervalMs : Number.POSITIVE_INFINITY;
		await Promise.all(spec.profiles.map((p) => this.ensureFresh(p, maxAge, force)));
		// A shared profile may have changed; repaint every key (each skips an unchanged image).
		this.renderAll();
		this.arm(spec);
	}

	private arm(spec: KeySpec): void {
		const entry = this.keys.get(spec.id);
		if (!entry) return;
		if (entry.timer) {
			clearTimeout(entry.timer);
			entry.timer = undefined;
		}
		if (spec.intervalMs > 0) {
			entry.timer = setTimeout(() => void this.serviceKey(spec, false), spec.intervalMs);
		}
	}

	/** Fetch `profile` unless a recent-enough reading already exists (or `force`). */
	private async ensureFresh(profile: string, maxAgeMs: number, force: boolean): Promise<void> {
		const rt = this.runtime(profile);
		const now = Date.now();
		if (!force && rt.fetchedAt !== undefined && now - rt.fetchedAt < maxAgeMs) return;
		if (rt.inflight) return rt.inflight; // coalesce concurrent callers onto one request

		rt.inflight = (async () => {
			try {
				const reading = await fetchMonthToDateCost(profile);
				rt.state = { reading, stale: false };
				rt.fetchedAt = Date.now();
				rt.backoffStep = 0;
				if (rt.retryTimer) {
					clearTimeout(rt.retryTimer);
					rt.retryTimer = undefined;
				}
				if (rt.lastFailureMsg !== undefined) {
					streamDeck.logger.info(`AWS cost (${profile}) recovered.`);
					rt.lastFailureMsg = undefined;
				}
			} catch (err) {
				const e = err instanceof AwsCostError ? err : new AwsCostError(String(err), { hint: "error", transient: true });
				// Keep the last good reading on screen (dimmed) if we have one; else show the hint.
				rt.state = rt.state.reading
					? { reading: rt.state.reading, stale: true, errorHint: e.hint }
					: { stale: false, errorHint: e.hint };
				if (e.message !== rt.lastFailureMsg) {
					streamDeck.logger.warn(`AWS cost (${profile}) failed: ${e.message}`);
					rt.lastFailureMsg = e.message;
				}
				if (e.transient) this.scheduleRetry(profile, e.retryAfterMs);
			} finally {
				rt.inflight = undefined;
			}
		})();
		return rt.inflight;
	}

	/** After a transient failure, retry this profile with exponential backoff. */
	private scheduleRetry(profile: string, retryAfterMs?: number): void {
		const rt = this.runtime(profile);
		if (rt.retryTimer) return; // one pending retry per profile is enough
		rt.backoffStep = Math.min(rt.backoffStep + 1, 8);
		const delay = retryAfterMs ?? Math.min(RETRY_BASE_MS * 2 ** (rt.backoffStep - 1), RETRY_CAP_MS);
		rt.retryTimer = setTimeout(() => {
			rt.retryTimer = undefined;
			if (!this.isProfileUsed(profile)) return; // nobody needs it anymore
			void (async () => {
				await this.ensureFresh(profile, 0, true);
				this.renderAll();
			})();
		}, delay);
	}

	private isProfileUsed(profile: string): boolean {
		for (const { spec } of this.keys.values()) {
			if (spec.profiles.includes(profile)) return true;
		}
		return false;
	}

	private renderSpec(spec: KeySpec): void | Promise<void> {
		const states = new Map<string, ProfileState>();
		for (const p of spec.profiles) states.set(p, this.runtime(p).state);
		return spec.render(states);
	}

	private renderAll(): void {
		for (const { spec } of this.keys.values()) void this.renderSpec(spec);
	}

	private pruneProfiles(): void {
		for (const [profile, rt] of this.profiles) {
			if (!this.isProfileUsed(profile)) {
				if (rt.retryTimer) clearTimeout(rt.retryTimer);
				this.profiles.delete(profile);
			}
		}
	}
}

/** Process-wide singleton shared by both action classes. */
export const poller = new Poller();
