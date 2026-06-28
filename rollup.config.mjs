import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import nodeResolve from "@rollup/plugin-node-resolve";
import terser from "@rollup/plugin-terser";
import typescript from "@rollup/plugin-typescript";
import path from "node:path";
import url from "node:url";

const isWatching = !!process.env.ROLLUP_WATCH;
const sdPlugin = "tphan.awscost.sdPlugin";

/** @type {import("rollup").RollupOptions} */
const config = {
	input: "src/plugin.ts",
	output: {
		file: `${sdPlugin}/bin/plugin.js`,
		format: "es",
		sourcemap: isWatching,
		// The AWS SDK lazily `import()`s sub-clients (SSO etc.); inline them so the
		// whole plugin stays a single bin/plugin.js with no sibling chunks.
		inlineDynamicImports: true,
		sourcemapPathTransform: (relativeSourcePath, sourcemapPath) =>
			url.pathToFileURL(path.resolve(path.dirname(sourcemapPath), relativeSourcePath)).href,
	},
	plugins: [
		{
			// Rebuild whenever the manifest changes while watching.
			name: "watch-manifest",
			buildStart() {
				this.addWatchFile(`${sdPlugin}/manifest.json`);
			},
		},
		typescript({ mapRoot: isWatching ? "./" : undefined }),
		json(), // some @aws-sdk packages import .json data
		nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true }),
		commonjs(),
		// Minify production builds; keep watch/dev output readable for debugging.
		!isWatching && terser(),
		{
			// Stream Deck loads the bundle as ESM; the bin/ folder needs its own type marker
			// because the installed .sdPlugin folder has no package.json above it.
			name: "emit-module-package-file",
			generateBundle() {
				this.emitFile({ type: "asset", fileName: "package.json", source: `{ "type": "module" }` });
			},
		},
	],
	// The AWS SDK is large and trips Rollup's circular-dependency / `this` heuristics;
	// those warnings are benign here, so quiet them and surface everything else.
	onwarn(warning, warn) {
		if (warning.code === "CIRCULAR_DEPENDENCY") return;
		if (warning.code === "THIS_IS_UNDEFINED") return;
		warn(warning);
	},
};

export default config;
