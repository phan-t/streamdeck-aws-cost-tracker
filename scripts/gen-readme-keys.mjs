// Generates example key SVGs for the README, reusing the exact layout math from
// src/render.ts so the docs match what the plugin actually draws. Run with:
//   node scripts/gen-readme-keys.mjs
// Emits raw .svg (not data-URIs) under docs/ for both actions, plus a side-by-side
// "deck" image that frames the two keys like real Stream Deck keycaps.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// ---- shared constants, identical to src/render.ts -------------------------
const SIZE = 144;
const FONT = "Helvetica, Arial, sans-serif";
const BG = "#000000";
const WHITE = "#FFFFFF";
const AMBER = "#FFCC00";
const ORANGE = "#FF9900";
const BLUE = "#4DA6FF";
const LOGO_W = 30;
const LOGO_CX = 130;
const LOGO_CY = 9;

const escapeXml = (s) => s.replace(/[&<>]/g, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));
const approxWidth = (text, size) => text.length * size * 0.6;
function fitSize(text, maxW, sizes) {
	for (const size of sizes) if (approxWidth(text, size) <= maxW) return size;
	return sizes[sizes.length - 1] ?? 12;
}
function ellipsize(text, maxW, size) {
	if (approxWidth(text, size) <= maxW) return text;
	const max = Math.max(1, Math.floor(maxW / (size * 0.6)) - 1);
	return `${text.slice(0, max)}…`;
}
const staleDot = (stale) => (stale ? `<circle cx="${SIZE - 12}" cy="12" r="5" fill="${AMBER}"/>` : "");
const text = (x, y, size, weight, fill, anchor, value) =>
	`<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(value)}</text>`;

// ---- AWS logo mark, mirroring src/aws-logo.ts -----------------------------
const logoSvg = readFileSync(`${root}/scripts/aws-logo.svg`, "utf8");
const VIEW = Number(logoSvg.match(/viewBox="[^"]*?(\d+)"/)?.[1] ?? 24);
const fullPath = [...logoSvg.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]).join("");
const smileAt = fullPath.indexOf("M21.698");
const WORDMARK_PATH = fullPath.slice(0, smileAt);
const SMILE_PATH = fullPath.slice(smileAt);
function awsLogoMark({ cx, cy, width }) {
	const scale = width / VIEW;
	const x = cx - width / 2;
	const y = cy - width / 2;
	return `<g transform="translate(${x.toFixed(2)},${y.toFixed(2)}) scale(${scale.toFixed(4)})"><path d="${WORDMARK_PATH}" fill="${WHITE}"/><path d="${SMILE_PATH}" fill="${ORANGE}"/></g>`;
}

// ---- singleCostImage, layout copied verbatim from render.ts ---------------
function singleBody({ profile, amountText, accent = ORANGE, stale = false }) {
	const nameSize = 17;
	const label = ellipsize(profile, 126, nameSize);
	const costSize = fitSize(amountText, 126, [34, 32, 30, 28, 26]);
	const nameToCost = Math.round(nameSize * 0.2 + 8 + costSize * 0.72);
	const nameY = Math.round(SIZE / 2 - (nameToCost - nameSize * 0.72) / 2);
	const costY = nameY + nameToCost;
	const X = 12;
	const body =
		awsLogoMark({ cx: LOGO_CX, cy: LOGO_CY, width: LOGO_W }) +
		text(X, nameY, nameSize, 700, accent, "start", label) +
		text(X, costY, costSize, 700, WHITE, "start", amountText);
	const content = stale ? `<g opacity="0.45">${body}</g>` : body;
	return `${content}${staleDot(stale)}`;
}

// ---- dualCostImage, layout copied verbatim from render.ts -----------------
function dualBody({ rows }) {
	const X = 12;
	const maxW = SIZE - X - 6;
	const cells = rows.map((row) => ({
		row,
		isHint: row.amountText === undefined,
		value: row.amountText ?? row.hint ?? "—",
	}));
	const costSize = Math.min(...cells.map((c) => fitSize(c.value, maxW, [34, 32, 30, 28, 26])));
	const nameSize = 17;
	const WITHIN_GAP = 8;
	const nameToCost = Math.round(nameSize * 0.2 + WITHIN_GAP + costSize * 0.72);
	const INTER_GAP = 16;
	const blockH = nameSize * 0.72 + nameToCost + costSize * 0.22;
	const groupTop = (SIZE - (2 * blockH + INTER_GAP)) / 2;
	const firstNameY = Math.round(groupTop + nameSize * 0.72);
	const bottomCostY = firstNameY + Math.round(blockH + INTER_GAP) + nameToCost;
	const LIFT = 3;
	const SHIFT = 136 - bottomCostY - LIFT;
	const body = cells
		.map((c, i) => {
			const drop = i === 0 ? 4 : 0;
			const nameY = firstNameY + Math.round(i * (blockH + INTER_GAP)) + drop + SHIFT;
			const costY = nameY + nameToCost;
			const name = ellipsize(c.row.label, maxW, nameSize);
			const costColor = c.isHint ? AMBER : WHITE;
			const inner =
				`<text x="${X}" y="${nameY}" font-family="${FONT}" font-size="${nameSize}" font-weight="700" fill="${c.row.accent}">${escapeXml(name)}</text>` +
				`<text x="${X}" y="${costY}" font-family="${FONT}" font-size="${costSize}" font-weight="700" fill="${costColor}">${escapeXml(c.value)}</text>`;
			return c.row.stale ? `<g opacity="0.45">${inner}</g>` : inner;
		})
		.join("");
	return `${awsLogoMark({ cx: LOGO_CX, cy: LOGO_CY, width: LOGO_W })}${body}`;
}

// ---- example content ------------------------------------------------------
const single = singleBody({ profile: "Production", amountText: "$1,284" });
const dual = dualBody({
	rows: [
		{ label: "Production", accent: ORANGE, amountText: "$1,284" },
		{ label: "Staging", accent: BLUE, amountText: "$312" },
	],
});

// Two keys framed as rounded keycaps on a dark deck, side by side.
const GAP = 28;
const PAD = 28;
const R = 18;
const deckW = PAD * 2 + SIZE * 2 + GAP;
const deckH = PAD * 2 + SIZE;
// Scale the 144×144 content down within the keycap so it reads with a comfortable
// margin instead of bleeding to the edges; centred about the key's middle.
const CONTENT_SCALE = 0.82;
const c0 = (SIZE * (1 - CONTENT_SCALE)) / 2;
const keycap = (x, inner) =>
	`<g transform="translate(${x},${PAD})"><defs><clipPath id="c${x}"><rect width="${SIZE}" height="${SIZE}" rx="${R}"/></clipPath></defs>` +
	`<rect width="${SIZE}" height="${SIZE}" rx="${R}" fill="${BG}"/>` +
	`<g clip-path="url(#c${x})"><g transform="translate(${c0.toFixed(2)},${c0.toFixed(2)}) scale(${CONTENT_SCALE})">${inner}</g></g>` +
	`<rect x="0.5" y="0.5" width="${SIZE - 1}" height="${SIZE - 1}" rx="${R}" fill="none" stroke="#2A2A2A" stroke-width="1"/></g>`;
const deck =
	`<svg xmlns="http://www.w3.org/2000/svg" width="${deckW}" height="${deckH}" viewBox="0 0 ${deckW} ${deckH}">` +
	`<rect width="${deckW}" height="${deckH}" rx="24" fill="#111315"/>` +
	keycap(PAD, single) +
	keycap(PAD + SIZE + GAP, dual) +
	`</svg>\n`;

// A single keycap as its own 144×144 document — same rounded corners, content scale,
// alignment, and border as a key inside keys.svg, just without the deck around it.
const keyDoc = (inner) =>
	`<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">` +
	`<defs><clipPath id="k"><rect width="${SIZE}" height="${SIZE}" rx="${R}"/></clipPath></defs>` +
	`<rect width="${SIZE}" height="${SIZE}" rx="${R}" fill="${BG}"/>` +
	`<g clip-path="url(#k)"><g transform="translate(${c0.toFixed(2)},${c0.toFixed(2)}) scale(${CONTENT_SCALE})">${inner}</g></g>` +
	`<rect x="0.5" y="0.5" width="${SIZE - 1}" height="${SIZE - 1}" rx="${R}" fill="none" stroke="#2A2A2A" stroke-width="1"/></svg>\n`;

mkdirSync(`${root}/docs`, { recursive: true });
writeFileSync(`${root}/docs/key-single.svg`, keyDoc(single));
writeFileSync(`${root}/docs/key-dual.svg`, keyDoc(dual));
writeFileSync(`${root}/docs/keys.svg`, deck);
console.log("Generated docs/key-single.svg, docs/key-dual.svg, docs/keys.svg");
