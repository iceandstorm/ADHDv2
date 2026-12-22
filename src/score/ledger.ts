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
	/** All points of one device up to this time, put together by a cleanup. */
	| { kind: "sum"; time: number; id: string; current: number; total: number }
	/** The daily habit reset ran for a note. */
	| { kind: "habits"; time: number; id: string; day: string; path: string };

export interface Score {
	current: number;
	total: number;
}

const LINE = /^- (\S+Z) (add|reset-current|reset-total|start|sum|habits) (\S+) (\S+)(?: (.*))?$/;

export function formatEntry(e: Entry): string {
	const time = new Date(e.time).toISOString();
	switch (e.kind) {
		case "add":
			return `- ${time} add ${e.points > 0 ? "+" : ""}${e.points} ${e.id}`;
		case "start":
		case "sum":
			return `- ${time} ${e.kind} ${e.current}/${e.total} ${e.id}`;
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
		} else if (kind === "start" || kind === "sum") {
			const n = /^(-?\d+)\/(-?\d+)$/.exec(value);
			if (!n) continue;
			const points = { current: parseInt(n[1], 10), total: parseInt(n[2], 10) };
			entries.push(kind === "start" ? { kind, time, id: "start", ...points } : { kind, time, id, ...points });
		} else if (kind === "habits") {
			entries.push({ kind, time, id, day: value, path: rest ?? "" });
		} else {
			entries.push({ kind: kind as "reset-current" | "reset-total", time, id });
		}
	}
	return entries;
}

/** "ADHD Score/Score pc-1a2b3c (conflicted copy).md" belongs to pc-1a2b3c. */
const deviceOf = (path: string) => /Score ((?:pc|phone|tablet)-[a-z0-9]+)[^/]*$/.exec(path)?.[1] ?? path;

/** Drops what a cleanup already put into a sum, in case an old copy of the log is still around. */
function withoutSummed(logs: Map<string, Entry[]>): Entry[][] {
	const sums = new Map<string, Entry>();
	for (const [path, log] of logs) {
		for (const e of log) {
			const known = sums.get(deviceOf(path));
			if (e.kind === "sum" && (!known || e.time > known.time)) sums.set(deviceOf(path), e);
		}
	}
	return [...logs].map(([path, log]) => {
		const sum = sums.get(deviceOf(path));
		if (!sum) return log;
		return log.filter((e) => (e.kind !== "add" && e.kind !== "sum") || e.time > sum.time || e.id === sum.id);
	});
}

/** Joins the logs of all devices, by path. The result does not depend on their order. */
export function mergeLogs(logs: Map<string, Entry[]>): Entry[] {
	const byId = new Map<string, Entry>();
	for (const log of withoutSummed(logs)) {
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

const lastTime = (entries: Entry[], kind: Entry["kind"]) =>
	entries.reduce((t, e) => (e.kind === kind ? Math.max(t, e.time) : t), -Infinity);

/** @param counted The entries to add up, if not all. Resets always apply from everywhere. */
export function computeScore(entries: Entry[], counted = entries): Score {
	const currentFrom = lastTime(entries, "reset-current");
	const totalFrom = lastTime(entries, "reset-total");
	const score = { current: 0, total: 0 };
	for (const e of counted) {
		if (e.kind !== "add" && e.kind !== "start" && e.kind !== "sum") continue;
		if (e.time > currentFrom) score.current += e.kind === "add" ? e.points : e.current;
		if (e.time > totalFrom) score.total += e.kind === "add" ? e.points : e.total;
	}
	return score;
}

/**
 * Shortens the log of one device: its points from before the given time become one sum.
 *
 * What has to stay apart: the start score, because every device has that line and it
 * counts once, and the last resets, because they apply to the other devices too.
 * Newer entries stay as they are. A reset from another device that has not synced yet
 * may fall between them, and a sum could not be split any more.
 *
 * @param own The log to shorten.
 * @param all The merged entries of all devices, for the resets.
 */
export function shortenLog(own: Entry[], all: Entry[], before: number, id: string): Entry[] {
	const [clean] = withoutSummed(new Map([["own", own]]));
	const old = clean.filter((e) => (e.kind === "add" || e.kind === "sum") && e.time < before);
	const lastResets = [lastTime(own, "reset-current"), lastTime(own, "reset-total")];
	const kept = clean.filter((e) => {
		if (e.kind === "add" || e.kind === "sum") return e.time >= before;
		if (e.kind === "reset-current") return e.time === lastResets[0];
		if (e.kind === "reset-total") return e.time === lastResets[1];
		return e.kind === "start" || e.time >= before;
	});
	if (old.length > 1) {
		const time = old.reduce((t, e) => Math.max(t, e.time), -Infinity);
		kept.push({ kind: "sum", time, id, ...computeScore(all, old) });
	} else {
		kept.push(...old);
	}
	return kept.sort((a, b) => a.time - b.time);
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
