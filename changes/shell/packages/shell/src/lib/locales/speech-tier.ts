// The NVA schema defines a Korean badge and an international product name.
// Resolve this synchronously so manifest validation needs no shell bootstrap.
export function lightSpeechLabel(locale: string): string {
	const code = locale.trim().toLowerCase().split(/[-_]/, 1)[0];
	return code === "ko" ? "축약 발화 (Light)" : "Light Speech";
}
