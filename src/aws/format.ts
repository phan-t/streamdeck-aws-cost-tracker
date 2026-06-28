const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Format a cost for a tiny Stream Deck key. Precision scales with magnitude so the
 * string stays short: cents below $100, whole dollars up to $100k, then compact
 * (e.g. "$1.2M"). Uses the reported currency for the symbol/grouping via Intl.
 */
export function formatCurrency(amount: number, currency: string): string {
	const cur = currency || "USD";
	const abs = Math.abs(amount);

	let options: Intl.NumberFormatOptions;
	if (abs >= 100_000) {
		options = { style: "currency", currency: cur, notation: "compact", maximumFractionDigits: 1 };
	} else if (abs >= 100) {
		options = { style: "currency", currency: cur, maximumFractionDigits: 0 };
	} else {
		options = { style: "currency", currency: cur, minimumFractionDigits: 2, maximumFractionDigits: 2 };
	}

	try {
		return new Intl.NumberFormat(undefined, options).format(amount);
	} catch {
		// Unknown / non-ISO currency code → plain number with the code appended.
		return `${amount.toFixed(2)} ${cur}`;
	}
}

/** Turn a "YYYY-MM-DD" month start into a key caption like "Jun 2026". */
export function formatMonthLabel(startDate: string): string {
	const month = Number(startDate.slice(5, 7));
	const year = startDate.slice(0, 4);
	const name = MONTHS[month - 1] ?? "";
	return `${name} ${year}`.trim();
}
