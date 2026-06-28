import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Config sections that are not selectable profiles (sso-session [name], services [name], …). */
const NON_PROFILE = /^(sso-session|services|preview|plugins)\b/i;

/** Pull the profile names out of one ini file. Config files prefix profiles with "profile ". */
async function sectionsOf(file: string, isConfig: boolean): Promise<string[]> {
	const text = await readFile(file, "utf8").catch(() => "");
	const names: string[] = [];
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*\[([^\]]+)\]\s*$/.exec(line);
		const raw = match?.[1]?.trim();
		if (!raw) continue;

		let name = raw;
		if (isConfig) {
			// ~/.aws/config uses "[profile foo]" and a bare "[default]"; anything else
			// ("[sso-session x]", "[services x]") isn't a usable credentials profile.
			if (name === "default") {
				// keep
			} else if (name.startsWith("profile ")) {
				name = name.slice("profile ".length).trim();
			} else {
				continue;
			}
		}
		if (!name || NON_PROFILE.test(name)) continue;
		names.push(name);
	}
	return names;
}

/**
 * List the AWS profiles available on this machine, merged from the shared
 * credentials and config files (honouring the standard env overrides for their
 * locations). "default" sorts first, then alphabetical.
 */
export async function listProfiles(): Promise<string[]> {
	const home = homedir();
	const credentialsFile = process.env.AWS_SHARED_CREDENTIALS_FILE || join(home, ".aws", "credentials");
	const configFile = process.env.AWS_CONFIG_FILE || join(home, ".aws", "config");

	const [fromCredentials, fromConfig] = await Promise.all([
		sectionsOf(credentialsFile, false),
		sectionsOf(configFile, true),
	]);

	const unique = [...new Set([...fromCredentials, ...fromConfig])];
	unique.sort((a, b) => (a === "default" ? -1 : b === "default" ? 1 : a.localeCompare(b)));
	return unique;
}
