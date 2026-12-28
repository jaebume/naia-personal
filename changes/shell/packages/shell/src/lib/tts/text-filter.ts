// Naia Personal · Modified 2026-12-28 from Nextain naia-shell at 1c9edffe9189a4558b33459079dbc34f536e3061 · Apache-2.0
/** Locale-specific extensions applied after the common LLM-to-speech rules. */
import { normalizeKoreanNumbers } from "./ko-number-reading";
import { wordBoundaryForRemovedMarker } from "../text-boundary";

export interface TtsTextRule {
	readonly locale: "fallback" | "ko" | "en" | "ja" | "zh";
	transformInlineCode(content: string): string;
	/** 숫자를 그 locale의 자연 발화 표기로 바꾼다 (#540). 기본은 무변환. */
	normalizeNumbers(text: string): string;
}

const identity = (text: string) => text;

const makeRule = (
	locale: TtsTextRule["locale"],
	normalizeNumbers: (text: string) => string = identity,
): TtsTextRule =>
	Object.freeze({
		locale,
		// Inline code is meaningful prose in every currently supported locale.
		// Providers should receive its content, never the Markdown backticks.
		transformInlineCode: (content: string) => content,
		normalizeNumbers,
	});

export const ttsTextRuleRegistry = Object.freeze({
	// 로컬 음성은 voice 이름이 BCP-47이 아니어서 fallback으로 온다. 본문에
	// 한글이 있으면 한국어 문장이므로 한국어 숫자 읽기를 적용한다 (#540).
	fallback: makeRule("fallback", (text) =>
		/[가-힣]/.test(text) ? normalizeKoreanNumbers(text) : text,
	),
	ko: makeRule("ko", normalizeKoreanNumbers),
	en: makeRule("en"),
	ja: makeRule("ja"),
	zh: makeRule("zh"),
});

export function resolveTtsTextRule(locale?: string): TtsTextRule {
	const language = locale?.trim().toLowerCase().split(/[-_]/, 1)[0];
	if (language && language in ttsTextRuleRegistry) {
		return ttsTextRuleRegistry[language as keyof typeof ttsTextRuleRegistry];
	}
	return ttsTextRuleRegistry.fallback;
}

export function isLocalPulip(
	config: { ttsProvider?: string; vllmHost?: string } | null,
): boolean {
	return (
		config?.ttsProvider === "vllm" &&
		/^http:\/\/(?:127\.0\.0\.1|localhost):18243\/?$/i.test(config.vllmHost ?? "")
	);
}

// Never forward credentials, paths or query parameters to speech diagnostics.
function spokenHost(raw: string): string {
	const tail = raw.match(/[.,!?]+$/)?.[0] ?? "";
	const url = raw.slice(0, raw.length - tail.length);
	const particle = url.match(/(?:입니다|이에요|예요|에서는|에서|으로|에는|에|를|을|은|는|로|와|과|의|도)$/)?.[0] ?? "";
	try {
		const target = url.slice(0, url.length - particle.length);
		const host = new URL(/^https?:\/\//i.test(target) ? target : "https://" + target).hostname;
		return host.replace(/^www\./i, "") + particle + tail;
	} catch {
		return " ";
	}
}

/** The canonical TTS payload normalizer shared by every voice provider. */
export const ttsTextFilter = Object.freeze({
	filter(input: string, locale?: string, pulip = false): string {
		const rule = resolveTtsTextRule(locale);
		const structural = input
			.replace(/```[\s\S]*?(?:```|$)/g, " ")
			// 대답 속 근거/출처 줄(예: "근거: ...", "- 출처: ...")과 괄호 속 출처 표기를 발화에서 제외한다.
			.replace(
				/(^|\n)[ \t]*(?:[-+*•>]+[ \t]*)?[*_~`[(（]*[ \t]*(?:근거|출처)[ \t]*[*_~`]*[ \t]*[:：][^\n]*/g,
				"$1",
			)
			.replace(
				/([.!?。]\s+)[*_~`]*\s*(?:근거|출처)\s*[*_~`]*\s*[:：][^\n]*/g,
				"$1",
			)
			.replace(
				/[(（\[][^()（）\[\]\n]*(?:(?:근거|출처)\s*[:：\-—]|(?:[a-zA-Z0-9_./-]+\/)?[a-zA-Z0-9_-]+\.md\b)[^()（）\[\]\n]*[)）\]]/gi,
				" ",
			)
			.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
			.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
			// Preserve newlines and restore a space if stripping this inline tag joins words.
			.replace(
				/\[(?:HAPPY|SAD|ANGRY|SURPRISED|NEUTRAL|THINK)][ \t]*/gi,
				(match, offset: number, source: string) =>
					wordBoundaryForRemovedMarker(source, offset, offset + match.length),
			)
			.replace(/`([^`]*)`/g, (_match, content: string) =>
				rule.transformInlineCode(content),
			)
			.replace(pulip
				? /(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+[a-z]{2,}[/#?])[^\s<>()]*/gi
				: /(?:https?:\/\/|www\.)[^\s<>()]+/gi, (url) =>
				pulip ? spokenHost(url) : " ",
			)
			// knowledge/...md 및 *.md 파일 이름은 음성으로 읽지 않는다.
			.replace(
				/(?:opfs:\/\/[^\s)`'"\],;:]+\.md|(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_-]+\.md)(?=$|[^a-zA-Z0-9_.-])/gi,
				" ",
			)
			.replace(/(^|\n)\s{0,3}(?:#{1,6}|>|[-+*])\s+/g, "$1");
		// 숫자 읽기는 %·℃ 같은 기호 단위를 소비하므로 기호 제거보다 먼저 온다.
		// Pulip needs the original date, phone, version and range delimiters.
		const speech = pulip
			? structural.replace(/℃/g, "도").replace(/°C/gi, "도")
			: rule.normalizeNumbers(structural);
		return speech
			.replace(
				/(?:^|\s)(?:[:;=8xX]-?[)(DPp/\\]|\^_\^|[TtㅠㅜoO]_[TtㅠㅜoO])(?=\s|$)/g,
				" ",
			)
			.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, "")
			// 카오모지 구성 문자 — IPA·발음기호 확장, 수식·결합 기호, 이체 선택자 (#540).
			.replace(
				/[ɐ-ʯᴀ-ᶿʰ-˿̀-ͯ︀-️⃐-⃿]/gu,
				"",
			)
			// 반각 가나 구두점·문자와 불릿 (#540). 정상 한·영·일·중 본문은 여기 없음.
			.replace(/[｡-･ｰﾞﾟ•‣⁃◦·∙]/g, " ")
			.replace(/[ｦ-ﾝ]/g, "")
			.replace(/[★☆◆◇■□●○◎※▶▷◀◁✓✔✕✖✦✧]/g, " ")
			// 남은 기타 기호(♥·→·▽ 등 \p{So})와 수식 기호(´ ﾟ 등 \p{Sk})는 발화 대상이 아니다 (#540).
			.replace(/[\p{So}\p{Sk}]/gu, " ")
			// 조각 자모 나열(ㅋㅋ·ㅠㅠ)은 음절이 아니어서 발화할 수 없다 (#540).
			.replace(/[ㄱ-ㅎㅏ-ㅣ]+/g, " ")
			.replace(pulip ? /[*_]/g : /[*_~]/g, "")
			// 장식 문자를 걷어낸 뒤 남는 빈 괄호 잔재 (#540).
			.replace(/[(（[]\s*[)）\]]/g, " ")
			.replace(/\s+([.,!?。])/g, "$1")
			.replace(/\s+/g, " ")
			.trim();
	},
});
