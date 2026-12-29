// Rendered offline. See ATTRIBUTION.md for source, adaptations and license.
import armchair from "./armchair.webp";
import files from "./files.webp";
import filesOpen from "./filesOpen.webp";
import powerdown from "./powerdown.webp";
import swivel from "./swivel.webp";
import swivelTurn from "./swivelTurn.webp";
import workstation from "./workstation.webp";

// PC imports only URLs. The mobile art builder embeds the same local images.
export function studioFrames(kind: string): [string, string?] | undefined {
	switch (kind) {
		case "workstation":
			return [workstation, powerdown];
		case "swivel":
			return [swivel, swivelTurn];
		case "files":
			return [files, filesOpen];
		case "armchair":
			return [armchair];
	}
}
