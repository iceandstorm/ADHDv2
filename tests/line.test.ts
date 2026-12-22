import { expect, test } from "vitest";
import { resetHabitLine, toggleLine } from "../src/tasks/line";

const STYLE = "color: rgb(44, 63, 44)";
const VALUES = { SharpPointValue: 5, ExclemationmarkPointValue: 3, QuestionmarkPointValue: 3 };
const toggle = (line: string) => toggleLine(line, STYLE, VALUES);

test.each([
	["task !!", 7], ["\ttask !!", 4], ["    task !!", 2], ["why? #home", 9],
	["run #habit", 6], ["run #habit 3", 6], ["run #habit 3 now", 6],
	['say <span class="Speech">hi</span> loud', 1],
])("undo takes back exactly what %j gave", (line, points) => {
	const done = toggle(line);
	expect(done.delta).toBe(points);
	expect(done.line.trimStart().startsWith("✔")).toBe(true);
	const undone = toggle(done.line);
	expect(undone.delta).toBe(-points);
	expect(undone.line.replace(/\s+/g, " ").trim().split(" ").sort()).toEqual(line.replace(/\s+/g, " ").trim().split(" ").sort());
	expect(undone.line.search(/\S/)).toBe(line.search(/\S/));
});

test("a completed line looks as in version 1.0", () => {
	expect(toggle("\trun #habit 3").line).toBe(`\t✔<span style="${STYLE};">run </span> #habit 4`);
	// Written by 1.0, with the indent inside the colour.
	expect(toggle(`✔<span style="${STYLE};">    task !!</span> `)).toEqual({ line: "    task !!", delta: -2 });
});

test("a new day keeps finished habits and clears missed ones", () => {
	expect(resetHabitLine(toggle("run #habit 3").line, true)).toBe("run #habit 4");
	expect(resetHabitLine("read #habit 7", true)).toBe("read #habit");
	expect(resetHabitLine("read #habit 7", false)).toBe("read #habit 7");
	expect(resetHabitLine("my #habits 7", true)).toBe("my #habits 7");
});
