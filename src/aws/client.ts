import { CostExplorerClient, GetCostAndUsageCommand } from "@aws-sdk/client-cost-explorer";
import { fromIni } from "@aws-sdk/credential-providers";
import type { CostReading } from "./types";

// Cost Explorer is only reachable through its us-east-1 endpoint, regardless of
// where your resources actually live.
const CE_REGION = "us-east-1";
// UnblendedCost matches the "Month-to-date cost" the AWS console shows by default.
const METRIC = "UnblendedCost";

/** Errors with a short, user-facing `hint` safe to show on a key / log. */
export class AwsCostError extends Error {
	/** Short tag for the key: "creds" | "login" | "profile" | "access" | "busy" | "offline" | "error". */
	readonly hint: string;
	/** Whether a quick automatic retry makes sense (network/throttle) vs. needing the user to fix config. */
	readonly transient: boolean;
	/** Server-advised wait before retrying, in millis, if known. */
	readonly retryAfterMs?: number;

	constructor(message: string, opts: { hint: string; transient: boolean; retryAfterMs?: number }) {
		super(message);
		this.name = "AwsCostError";
		this.hint = opts.hint;
		this.transient = opts.transient;
		this.retryAfterMs = opts.retryAfterMs;
	}
}

// A fresh, one-shot client per fetch — deliberately NOT cached. The SDK memoizes
// resolved credentials per client and treats file-based credentials as non-expiring,
// even temporary ones (an `ASIA…` key + `aws_session_token` from SSO or an assumed
// role). A long-lived cached client would therefore keep using credentials that have
// since rotated on disk, failing with "expired" until the plugin restarts. `ignoreCache`
// re-reads the ini files each time, and the one-shot client avoids that memoization.
// At an hours-long refresh interval, the per-fetch client cost is negligible.
function clientFor(profile: string): CostExplorerClient {
	return new CostExplorerClient({
		region: CE_REGION,
		credentials: fromIni({ profile, ignoreCache: true }),
		// The poller owns the real (per-profile) backoff; keep SDK retries minimal so a
		// throttled request surfaces quickly instead of silently multiplying our spend.
		maxAttempts: 2,
	});
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** This UTC month as Cost Explorer's [Start inclusive, End exclusive) bounds. Exported for tests. */
export function monthToDateRange(now = new Date()): { start: string; end: string } {
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth(); // 0–11
	const start = `${year}-${pad(month + 1)}-01`;
	const nextYear = month === 11 ? year + 1 : year;
	const nextMonth = month === 11 ? 0 : month + 1;
	const end = `${nextYear}-${pad(nextMonth + 1)}-01`;
	return { start, end };
}

/** Map an SDK / credential error to a short hint + whether it's worth auto-retrying. */
function classify(err: unknown): { message: string; hint: string; transient: boolean } {
	const e = err as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
	const name = e?.name ?? "";
	const message = e?.message ?? String(err);
	const status = e?.$metadata?.httpStatusCode;
	const blob = `${name} ${message}`;

	if (name === "ThrottlingException" || status === 429) {
		return { message: "Rate limited by Cost Explorer.", hint: "busy", transient: true };
	}
	if (name === "AccessDeniedException" || status === 403) {
		return { message: "Access denied — profile needs ce:GetCostAndUsage.", hint: "access", transient: false };
	}
	if (name === "ExpiredTokenException" || name === "ExpiredToken" || (/expired/i.test(message) && /(token|sso|session)/i.test(message))) {
		return { message: "Credentials/SSO session expired — refresh them.", hint: "login", transient: false };
	}
	if (/profile/i.test(message) && /(could not be found|not found|does not exist)/i.test(message)) {
		return { message: "Profile not found in ~/.aws.", hint: "profile", transient: false };
	}
	if (name === "CredentialsProviderError") {
		return { message: "No usable credentials for this profile.", hint: "creds", transient: false };
	}
	if (name === "UnrecognizedClientException" || name === "InvalidClientTokenId" || name === "SignatureDoesNotMatch") {
		return { message: "Credentials rejected by AWS.", hint: "creds", transient: false };
	}
	if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ENETUNREACH|ECONNRESET|TimeoutError/i.test(blob)) {
		return { message: "Network error reaching AWS.", hint: "offline", transient: true };
	}
	return { message: message || "Unknown error.", hint: "error", transient: true };
}

/**
 * Fetch the month-to-date cost for one profile. Resolves to a {@link CostReading}
 * or throws an {@link AwsCostError} with a key-friendly hint.
 */
export async function fetchMonthToDateCost(profile: string): Promise<CostReading> {
	const { start, end } = monthToDateRange();
	const client = clientFor(profile);
	try {
		const out = await client.send(
			new GetCostAndUsageCommand({
				TimePeriod: { Start: start, End: end },
				Granularity: "MONTHLY",
				Metrics: [METRIC],
			}),
		);

		// MONTHLY granularity over the current month yields exactly one bucket.
		const total = out.ResultsByTime?.[0]?.Total?.[METRIC];
		const amount = Number(total?.Amount ?? "0");
		const currency = total?.Unit ?? "USD";
		return {
			profile,
			amount: Number.isFinite(amount) ? amount : 0,
			currency,
			start,
			fetchedAt: Date.now(),
		};
	} catch (err) {
		const { message, hint, transient } = classify(err);
		throw new AwsCostError(message, { hint, transient });
	} finally {
		client.destroy(); // release the one-shot client's sockets
	}
}
