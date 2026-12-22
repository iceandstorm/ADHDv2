/**
 * The score as a set of entries instead of a stored number.
 *
 * Every device only ever writes its own log note, so a sync tool never has two
 * versions of one file to choose between. The score is the sum over all logs.
 * Entries have ids, so an entry that shows up twice (a "conflicted copy", a
 * merge that repeats lines) still counts once.
 *
 * Nothing in this file touches Obsidian, which is what makes it testable.
 */
export type Entry =
	| { kind: "add"; time: number; id: string; points: number }
	| { kind: "reset-current"; time: number; id: string }
	| { kind: "reset-total"; time: number; id: string }
	/** Score taken over from the note properties of version 1.0. Same id on every device. */
	| { kind: "start"; time: number; id: "start"; current: number; total: number }
	/** The daily habit reset ran for a note. */
	| { kind: "habits"; time: number; id: string; day: string; path: string };

export interface Score {
	current: number;
	total: number;
}

const LINE = /^- (\S+Z) (add|reset-current|reset-total|start|habits) (\S+) (\S+)(?: (.*))?$/;

export function formatEntry(e: Entry): string {
	const time = new Date(e.time).toISOString();
	switch (e.kind) {
		case "add":
			return `- ${time} add ${e.points > 0 ? "+" : ""}${e.points} ${e.id}`;
		case "start":
			return `- ${time} start ${e.current}/${e.total} start`;
		case "habits":
			return `- ${time} habits ${e.day} ${e.id} ${e.path}`;
		default:
			return `- ${time} ${e.kind} 0 ${e.id}`;
	}
}

/** Reads the entries of one log note. Lines that are not entries are ignored. */
export function parseLog(text: string): Entry[] {
	const entries: Entry[] = [];
	for (const raw of text.split("\n")) {
		const m = LINE.exec(raw.trimEnd());
		if (!m) continue;
		const time = Date.parse(m[1]);
		if (isNaN(time)) continue;
		const [, , kind, value, id, rest] = m;
		if (kind === "add") {
			if (/^[+-]?\d+$/.test(value)) entries.push({ kind, time, id, points: parseInt(value, 10) });
		} else if (kind === "start") {
			const n = /^(-?\d+)\/(-?\d+)$/.exec(value);
			if (n) entries.push({ kind, time, id: "start", current: parseInt(n[1], 10), total: parseInt(n[2], 10) });
		} else if (kind === "habits") {
			entries.push({ kind, time, id, day: value, path: rest ?? "" });
		} else {
			entries.push({ kind: kind as "reset-current" | "reset-total", time, id });
		}
	}
	return entries;
}

/** Joins the logs of all devices. The result does not depend on their order. */
export function mergeLogs(logs: Iterable<Entry[]>): Entry[] {
	const byId = new Map<string, Entry>();
	for (const log of logs) {
		for (const e of log) {
			const known = byId.get(e.id);
			if (known?.kind === "start" && e.kind === "start") {
				// Two devices took over the old score. Count it once.
				byId.set(e.id, {
					...e,
					time: Math.min(known.time, e.time),
					current: Math.max(known.current, e.current),
					total: Math.max(known.total, e.total),
				});
			} else if (!known) {
				byId.set(e.id, e);
			}
		}
	}
	return [...byId.values()];
}

export function computeScore(entries: Entry[]): Score {
	let currentFrom = -Infinity;
	let totalFrom = -Infinity;
	for (const e of entries) {
		if (e.kind === "reset-current") currentFrom = Math.max(currentFrom, e.time);
		if (e.kind === "reset-total") totalFrom = Math.max(totalFrom, e.time);
	}
	const score = { current: 0, total: 0 };
	for (const e of entries) {
		if (e.kind !== "add" && e.kind !== "start") continue;
		if (e.time > currentFrom) score.current += e.kind === "add" ? e.points : e.current;
		if (e.time > totalFrom) score.total += e.kind === "add" ? e.points : e.total;
	}
	return score;
}

/** A time that is later than everything known, even if another device's clock runs ahead. */
export function nextTime(entries: Entry[], now: number): number {
	return entries.reduce((t, e) => Math.max(t, e.time + 1), now);
}

/** The score that version 1.0 kept in the properties of The Plan, or null if there is none. */
export function readOldScore(note: string): Score | null {
	const properties = /^---\r?\n([\s\S]*?)\r?\n---/.exec(note)?.[1];
	if (!properties) return null;
	const read = (key: string) => {
		const m = new RegExp(`^${key}:[ \\t]*["']?(-?\\d+)`, "m").exec(properties);
		return m ? parseInt(m[1], 10) : 0;
	};
	const score = { current: read("CurrentScore"), total: read("TotalScore") };
	return score.current || score.total ? score : null;
}
