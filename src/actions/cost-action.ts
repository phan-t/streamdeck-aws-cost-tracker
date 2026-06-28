import streamDeck, {
	type DidReceiveSettingsEvent,
	type JsonObject,
	type JsonValue,
	type KeyDownEvent,
	type SendToPluginEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import { listProfiles } from "../aws/profiles";
import type { ProfileState } from "../aws/types";
import { type KeySpec, poller } from "./poller";

/** Default when no interval is set: 6 hours — billing data only updates a few times a day. */
const DEFAULT_REFRESH_MINUTES = 360;

/** The bit of a Stream Deck action we need to paint a key (structural, settings-agnostic). */
type RenderTarget = { readonly id: string; setImage(image: string): Promise<void> };

/**
 * Base for both cost actions. Wires the Stream Deck lifecycle to the shared
 * {@link poller} and serves the profile list to the Property Inspector. Subclasses
 * only say which profiles a key needs and how to draw it.
 */
export abstract class CostAction<S extends JsonObject> extends SingletonAction<S> {
	/** Last image pushed to each visible key, so we skip redundant setImage calls. */
	private readonly lastImage = new Map<string, string>();

	/** The distinct, non-empty profiles a key with these settings needs. */
	protected abstract profilesOf(settings: S): string[];

	/** Build the key image from the current per-profile states + settings. */
	protected abstract draw(states: Map<string, ProfileState>, settings: S): string;

	/** Read the refresh interval (minutes) from settings, tolerating the PI's string values. */
	protected refreshMinutesOf(settings: S): number {
		const raw = (settings as { refreshMinutes?: unknown }).refreshMinutes;
		const n = typeof raw === "string" ? Number(raw) : raw;
		return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : DEFAULT_REFRESH_MINUTES;
	}

	private specFor(action: RenderTarget, settings: S): KeySpec {
		const profiles = this.profilesOf(settings);
		// Nothing to fetch until a profile is chosen — no timer either.
		const intervalMs = profiles.length === 0 ? 0 : this.refreshMinutesOf(settings) * 60_000;
		return {
			id: action.id,
			profiles,
			intervalMs,
			render: async (states) => {
				const image = this.draw(states, settings);
				if (this.lastImage.get(action.id) === image) return;
				this.lastImage.set(action.id, image);
				try {
					await action.setImage(image);
				} catch {
					// A key can vanish mid-render (page switch); ignore.
				}
			},
		};
	}

	override onWillAppear(ev: WillAppearEvent<S>): void {
		void ev.action.setTitle(""); // labels are baked into the image
		poller.upsert(this.specFor(ev.action, ev.payload.settings));
	}

	override onWillDisappear(ev: WillDisappearEvent<S>): void {
		this.lastImage.delete(ev.action.id);
		poller.remove(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<S>): void {
		this.lastImage.delete(ev.action.id); // force a repaint with the new settings
		poller.upsert(this.specFor(ev.action, ev.payload.settings));
	}

	override onKeyDown(ev: KeyDownEvent<S>): void {
		poller.press(ev.action.id);
	}

	/** Answer the Property Inspector's `getProfiles` data-source request. */
	override async onSendToPlugin(ev: SendToPluginEvent<JsonValue, S>): Promise<void> {
		const payload = ev.payload as { event?: string } | undefined;
		if (payload?.event !== "getProfiles") return;

		let items: { label: string; value: string }[] = [];
		try {
			items = (await listProfiles()).map((p) => ({ label: p, value: p }));
		} catch {
			items = [];
		}
		// Reply to the current property inspector (the action object can't send to the PI).
		await streamDeck.ui.current?.sendToPropertyInspector({ event: "getProfiles", items });
	}
}
