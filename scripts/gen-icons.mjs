// Generates the plugin's PNG icons. Run with: npm run gen:icons
//  - Plugin + category icon: the white AWS "smile" logo.
//  - Default key images: the colored AWS logo (white wordmark + orange smile),
//    matching the live key art.
//  - Action-list icons: a white "$" (single) and two overlapping "$" (two-account),
//    so the two actions stay easy to tell apart in the Stream Deck action list.
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sdPlugin = `${root}/tphan.awscost.sdPlugin`;

const WHITE = "#FFFFFF";
const ORANGE = "#FF9900"; // AWS brand orange (the smile)

// Read the committed AWS logo and split its single path into the "aws" wordmark and
// the orange smile (the final two subpaths), so they can be coloured independently.
const logoSvg = readFileSync(`${root}/scripts/aws-logo.svg`, "utf8");
const viewBox = logoSvg.match(/viewBox="([^"]+)"/)?.[1] ?? "0 0 24 24";
const [vx, vy, vw, vh] = viewBox.split(/\s+/).map(Number);
const fullPath = [...logoSvg.matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]).join("");
const smileAt = fullPath.indexOf("M21.698");
const wordmarkPath = fullPath.slice(0, smileAt);
const smilePath = fullPath.slice(smileAt);

const PAD = 0.12;
const side = Math.max(vw, vh) * (1 + PAD * 2);
const tx = (side - vw) / 2 - vx;
const ty = (side - vh) / 2 - vy;
const awsLogo = (wordmark, smile) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}"><g transform="translate(${tx},${ty})"><path d="${wordmarkPath}" fill="${wordmark}"/><path d="${smilePath}" fill="${smile}"/></g></svg>`;

const whiteLogoSvg = awsLogo(WHITE, WHITE); // plugin + category (monochrome)
const colorLogoSvg = awsLogo(WHITE, ORANGE); // default key images (brand colours)

// MDI "currency-usd" (24x24) for the action-list icons.
const USD =
	"M7,15H9C9,16.08 10.37,17 12,17C13.63,17 15,16.08 15,15C15,13.9 13.96,13.5 11.76,12.97C9.64,12.44 7,11.78 7,9C7,7.21 8.47,5.69 10.5,5.18V3H13.5V5.18C15.53,5.69 17,7.21 17,9H15C15,7.92 13.63,7 12,7C10.37,7 9,7.92 9,9C9,10.1 10.04,10.5 12.24,11.03C14.36,11.56 17,12.22 17,15C17,16.79 15.53,18.31 13.5,18.82V21H10.5V18.82C8.47,18.31 7,16.79 7,15Z";
const singleUsdSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 30 30"><path d="${USD}" fill="${WHITE}"/></svg>`;
const dualUsdSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><g fill="${WHITE}"><path transform="translate(-1,-1) scale(0.64)" d="${USD}"/><path transform="translate(11,10) scale(0.64)" d="${USD}"/></g></svg>`;

const toPng = (svg, size) => new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();

function emit(svg, relPath, size) {
	const path = `${sdPlugin}/${relPath}`;
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(`${path}.png`, toPng(svg, size)); // @1x
	writeFileSync(`${path}@2x.png`, toPng(svg, size * 2)); // @2x
}

emit(whiteLogoSvg, "imgs/plugin/icon", 28);
emit(whiteLogoSvg, "imgs/plugin/category-icon", 28);
emit(singleUsdSvg, "imgs/actions/single/icon", 20); // "$" in the action list
emit(colorLogoSvg, "imgs/actions/single/key", 72); // colored AWS logo placeholder
emit(dualUsdSvg, "imgs/actions/dual/icon", 20); // "$$" in the action list
emit(colorLogoSvg, "imgs/actions/dual/key", 72); // colored AWS logo placeholder

console.log("Generated icons under", sdPlugin.replace(`${root}/`, ""));
