/** Completing and undoing one line, its points, and habit streaks. No Obsidian in here. */
export const COMPLETION_MARK = "✔";

export interface PointValues {
	SharpPointValue: number;
	ExclemationmarkPointValue: number;
	QuestionmarkPointValue: number;
}

const WRAPPED = /^(\s*)✔(?:<span style="[^"]*">)?(.*)$/;
const HABIT = /#habit(?:\s*(\d+))?(?![\w/-])/;

const count = (text: string, char: string) => text.split(char).length - 1;

export const isCompleted = (line: string) => line.trimStart().startsWith(COMPLETION_MARK);

function points(openLine: string, values: PointValues): number {
	const indent = openLine.length - openLine.trimStart().length;
	const sum =
		count(openLine, "#") * values.SharpPointValue +
		count(openLine, "!") * values.ExclemationmarkPointValue +
		count(openLine, "?") * values.QuestionmarkPointValue;
	return Math.floor(sum / (indent + 1) + 1);
}

/** Removes the mark and the colour, and leaves the habit streak as it is. */
export function unwrap(line: string): string {
	const m = WRAPPED.exec(line);
	if (!m) return line;
	const end = m[2].lastIndexOf("</span>");
	if (end < 0) return m[1] + m[2];
	const text = m[2].slice(0, end);
	// "run </span> #habit 4" comes from "run #habit": drop the space that wrapping added.
	const rest = m[2].slice(end + "</span>".length);
	return m[1] + text + (/\s$/.test(text) || !rest.trim() ? rest.replace(/^ /, "") : rest);
}

/** The line after a tick or an untick, and the points that this gives or takes. */
export function toggleLine(line: string, style: string, values: PointValues): { line: string; delta: number } {
	if (isCompleted(line)) {
		const open = unwrap(line).replace(HABIT, (_, n) => {
			const streak = parseInt(n ?? "0", 10) - 1;
			return streak > 0 ? `#habit ${streak}` : "#habit";
		});
		return { line: open, delta: -points(open, values) };
	}

	const indent = line.slice(0, line.length - line.trimStart().length);
	let text = line.slice(indent.length);
	let habit = "";
	const m = HABIT.exec(text);
	if (m) {
		text = text.replace(HABIT, "");
		habit = `#habit ${parseInt(m[1] ?? "0", 10) + 1}`;
	}
	return {
		line: `${indent}${COMPLETION_MARK}<span style="${style};">${text}</span> ${habit}`,
		delta: points(line, values),
	};
}

/** A new day for one line: unticks a finished habit, and clears the streak of a missed one. */
export function resetHabitLine(line: string, clearMissed: boolean): string {
	if (!HABIT.test(line)) return line;
	if (isCompleted(line)) return unwrap(line);
	return clearMissed ? line.replace(/#habit\s*\d+/g, "#habit") : line;
}
