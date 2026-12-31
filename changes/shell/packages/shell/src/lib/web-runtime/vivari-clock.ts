// A fixed English timestamp for the model, independent of terminal commands and the display language.
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function formatVivariCurrentTime(
	timestampMs: number = Date.now(),
): string {
	const d = new Date(timestampMs);
	const yyyy = d.getFullYear();
	const mm = String(d.getMonth() + 1).padStart(2, "0");
	const dd = String(d.getDate()).padStart(2, "0");
	const hh = String(d.getHours()).padStart(2, "0");
	const mi = String(d.getMinutes()).padStart(2, "0");
	const ss = String(d.getSeconds()).padStart(2, "0");
	const offsetMin = -d.getTimezoneOffset();
	const sign = offsetMin >= 0 ? "+" : "-";
	const absMin = Math.abs(offsetMin);
	const offH = String(Math.floor(absMin / 60)).padStart(2, "0");
	const offM = String(absMin % 60).padStart(2, "0");
	const weekday = WEEKDAYS_EN[d.getDay()] ?? "Sun";
	let tzName = "";
	try {
		tzName = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
	} catch {
		tzName = "";
	}
	const meta = tzName ? `${weekday}, ${tzName}` : weekday;
	return `Current local time: ${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss} (${sign}${offH}:${offM}) [${meta}]`;
}
