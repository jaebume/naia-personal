import { describe, expect, it } from "vitest";
import { sharedMembers } from "../house-share";

describe("mobile house", () => {
	it("sends only unique catalog ids and keeps the speaker first", () => {
		expect(
			sharedMembers("C:\\users\\test\\Moonwhite", [
				"Moonwhite",
				"RoseArc3D",
				"naia-anime",
				"Starfall",
			]),
		).toEqual(["Moonwhite", "RoseArc3D", "naia-anime", "Starfall"]);
		expect(sharedMembers("Moonwhite", ["a", "b", "c", "d"])).toEqual([
			"Moonwhite",
			"a",
			"b",
			"c",
		]);
	});
	it("drops paths and unrelated state from stored invitations", () => {
		expect(
			sharedMembers("/a/b/lead", ["../name", "/a/chat", 5, { text: "draft" }]),
		).toEqual(["lead"]);
		expect(sharedMembers("", null)).toEqual([]);
	});
});
