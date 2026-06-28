import { awsLogoMark } from "./aws-logo";

const escapeXml = (s: string): string =>
	s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

const toDataUri = (svg: string): string => `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

// Key canvas is rendered at 144x144 (the @2x size); Stream Deck scales it down.
const SIZE = 144;
const FONT = "Helvetica, Arial, sans-serif";
const BG = "#000000";
const WHITE = "#FFFFFF";
const MUTED = "#9AA0A6";
const AMBER = "#FFCC00";
/** AWS-ish accent, used for the single key and the first row of the dual key. */
export const ORANGE = "#FF9900";
/** Second accent, used for the second row of the dual key. */
export const BLUE = "#4DA6FF";
/** AWS logo size and top-right x on the live keys, kept the same on both so they match. */
const LOGO_W = 30;
const LOGO_CX = 118;
const LOGO_CY = 9; // top-right y, identical on both keys

// Rough advance width of Helvetica at a given font size — good enough to pick a size
// that fits and to ellipsize long profile names without measuring real glyphs.
const approxWidth = (text: string, size: number): number => text.length * size * 0.6;

/** Largest size from `sizes` (descending) whose text fits `maxW`, else the smallest. */
function fitSize(text: string, maxW: number, sizes: number[]): number {
	for (const size of sizes) {
		if (approxWidth(text, size) <= maxW) return size;
	}
	return sizes[sizes.length - 1] ?? 12;
}

/** Trim with an ellipsis if `text` wouldn't fit `maxW` at `size`. */
function ellipsize(text: string, maxW: number, size: number): string {
	if (approxWidth(text, size) <= maxW) return text;
	const max = Math.max(1, Math.floor(maxW / (size * 0.6)) - 1);
	return `${text.slice(0, max)}…`;
}

const staleDot = (stale: boolean): string =>
	stale ? `<circle cx="${SIZE - 12}" cy="12" r="5" fill="${AMBER}"/>` : "";

function frame(inner: string): string {
	return toDataUri(
		`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${BG}"/>${inner}</svg>`,
	);
}

const text = (x: number, y: number, size: number, weight: number, fill: string, anchor: string, value: string): string =>
	`<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;

/** Single-account key: logo top-right; profile name and cost centred in the middle. */
export function singleCostImage(o: {
	profile: string;
	amountText: string;
	accent?: string;
	stale?: boolean;
}): string {
	const accent = o.accent ?? ORANGE;
	const stale = !!o.stale;

	// Same name/cost sizes and within-row gap as the dual key, but centred.
	const nameSize = 17;
	const label = ellipsize(o.profile, 126, nameSize);
	const costSize = fitSize(o.amountText, 126, [34, 32, 30, 28, 26]);
	const nameToCost = Math.round(nameSize * 0.2 + 8 + costSize * 0.72);
	const nameY = Math.round(SIZE / 2 - (nameToCost - nameSize * 0.72) / 2);
	const costY = nameY + nameToCost;

	// AWS logo top-right; the profile name above its cost, left-aligned like the dual
	// key (same x=12), vertically centred in the middle.
	const X = 12;
	const body =
		awsLogoMark({ cx: LOGO_CX, cy: LOGO_CY, width: LOGO_W }) +
		text(X, nameY, nameSize, 700, accent, "start", label) +
		text(X, costY, costSize, 700, WHITE, "start", o.amountText);

	const content = stale ? `<g opacity="0.45">${body}</g>` : body;
	return frame(`${content}${staleDot(stale)}`);
}

/** One row of the dual key: a profile and either its amount or a short error hint. */
export type DualRow = {
	label: string;
	accent: string;
	/** The formatted amount; omit to show `hint` instead (in amber). */
	amountText?: string;
	hint?: string;
	stale?: boolean;
};

/**
 * Two-account key: each row is the full profile name (in its accent colour) above its
 * cost (white), left-aligned, with the AWS logo in the top-right corner. The two costs
 * share one size, and the two account blocks are centred as a group with a 16px gap
 * between them (matching the claude tracker's spacing).
 */
export function dualCostImage(o: { rows: [DualRow, DualRow] }): string {
	const X = 12; // left margin for the left-aligned text
	const maxW = SIZE - X - 6; // 126 full content width

	const cells = o.rows.map((row) => ({
		row,
		isHint: row.amountText === undefined,
		value: row.amountText ?? row.hint ?? "—",
	}));

	// One cost size that fits both rows, so the two amounts match.
	const costSize = Math.min(...cells.map((c) => fitSize(c.value, maxW, [34, 32, 30, 28, 26])));
	const nameSize = 17; // matches the claude tracker's "Session" label (17 / 700)
	// Space the name above its cost for a clear visual gap. The cost is large, so the
	// baseline offset accounts for its cap height plus the gap we actually want to see.
	const WITHIN_GAP = 8;
	const nameToCost = Math.round(nameSize * 0.2 + WITHIN_GAP + costSize * 0.72);
	const INTER_GAP = 16; // gap between the two accounts, matching the claude tracker

	// Centre the two name/cost blocks vertically as one group.
	const blockH = nameSize * 0.72 + nameToCost + costSize * 0.22;
	const groupTop = (SIZE - (2 * blockH + INTER_GAP)) / 2;
	const firstNameY = Math.round(groupTop + nameSize * 0.72);
	// Drop the whole group uniformly (gaps unchanged) so the bottom cost lands on the
	// claude tracker's bottom line — its value baseline at y=136 (row top 80 + 56).
	const bottomCostY = firstNameY + Math.round(blockH + INTER_GAP) + nameToCost;
	// Anchor near the claude tracker's bottom (y=136), lifted a touch up from the very
	// bottom. The logo lifts by the same amount so the name keeps its clearance.
	const LIFT = 3;
	const SHIFT = 136 - bottomCostY - LIFT;

	const body = cells
		.map((c, i) => {
			// Profile 1 is offset down a little from profile 2; a smaller offset lifts
			// profile 1 up and widens the gap between the two profiles (bottom row stays).
			const drop = i === 0 ? 4 : 0;
			const nameY = firstNameY + Math.round(i * (blockH + INTER_GAP)) + drop + SHIFT;
			const costY = nameY + nameToCost;
			// After the downward shift the names sit below the logo, so the top row can use
			// the full width too — nothing to crop to clear the logo.
			const nameMaxW = maxW;
			const name = ellipsize(c.row.label, nameMaxW, nameSize);
			const costColor = c.isHint ? AMBER : WHITE;
			const inner =
				`<text x="${X}" y="${nameY}" font-family="${FONT}" font-size="${nameSize}" font-weight="700" fill="${c.row.accent}">${escapeXml(name)}</text>` +
				`<text x="${X}" y="${costY}" font-family="${FONT}" font-size="${costSize}" font-weight="700" fill="${costColor}">${escapeXml(c.value)}</text>`;
			return c.row.stale ? `<g opacity="0.45">${inner}</g>` : inner;
		})
		.join("");

	// Logo in the top-right corner, vertically aligned with the top row's name.
	const logo = awsLogoMark({ cx: LOGO_CX, cy: LOGO_CY, width: LOGO_W });
	return frame(`${logo}${body}`);
}

const errorCache = new Map<string, string>();

/** Fallback image when there's no reading yet: label, a ⚠, and a short hint. */
export function errorImage(label = "AWS", hint = "set up"): string {
	const key = `${label}|${hint}`;
	let image = errorCache.get(key);
	if (image === undefined) {
		const labelSize = fitSize(label, 128, [24, 22, 20, 18]);
		const clipped = ellipsize(label, 128, labelSize);
		image = frame(
			text(SIZE / 2, 40, labelSize, 700, WHITE, "middle", clipped) +
				text(SIZE / 2, 90, 40, 400, AMBER, "middle", "⚠") +
				text(SIZE / 2, 122, 20, 400, MUTED, "middle", hint),
		);
		errorCache.set(key, image);
	}
	return image;
}
