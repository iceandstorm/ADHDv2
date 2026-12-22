import { expect, test } from "vitest";
import { computeScore, Entry, formatEntry, mergeLogs, parseLog, readOldScore, shortenLog } from "../src/score/ledger";
import { ScoreStore } from "../src/score/store";
import { FakeDevice, sync } from "./fakeObsidian";

function start(device: FakeDevice) {
	const store = new ScoreStore(device as never, () => "ADHD Score", () => "The Plan.md", () => {});
	store.onload();
	return store;
}
const PLAN = "---\nCurrentScore: 12\nTotalScore: 340\ntags:\n  - plan\n---\nbuy milk\n\n---\n\nlater\n";

test("points earned offline on two devices both count after sync", async () => {
	const pc = new FakeDevice(), phone = new FakeDevice();
	const a = start(pc), b = start(phone);
	await a.add(10); sync(pc, phone);
	await a.add(5); await b.add(7); await b.add(-2);
	sync(pc, phone);
	expect(await a.score()).toEqual({ current: 20, total: 20 });
	expect(await b.score()).toEqual({ current: 20, total: 20 });
});

test("quick clicks are not lost", async () => {
	const device = new FakeDevice(), store = start(device);
	await Promise.all(Array.from({ length: 25 }, () => store.add(1)));
	expect((await store.score()).total).toBe(25);
	expect((await start(device).score()).total).toBe(25); // and after a restart
});

test("the old score is taken over once, and The Plan stays as it is", async () => {
	const pc = new FakeDevice(), phone = new FakeDevice();
	pc.put("The Plan.md", PLAN); phone.put("The Plan.md", PLAN);
	const a = start(pc), b = start(phone);
	await a.add(3); await b.add(4);
	sync(pc, phone);
	for (const s of [a, b]) expect(await s.score()).toEqual({ current: 19, total: 347 });
	expect(pc.files.get("The Plan.md")?.text).toBe(PLAN);
});

test("a reset reaches the other device and keeps the total", async () => {
	const pc = new FakeDevice(), phone = new FakeDevice();
	pc.put("The Plan.md", PLAN); phone.put("The Plan.md", PLAN);
	const a = start(pc), b = start(phone);
	await b.add(4); sync(pc, phone);
	await a.score(); await a.reset("current"); sync(pc, phone);
	await b.score(); await b.add(6); sync(pc, phone);
	for (const s of [a, b]) expect(await s.score()).toEqual({ current: 6, total: 350 });
});

test("a reset counts even if the other device's clock runs ahead", async () => {
	const device = new FakeDevice();
	device.put("ADHD Score/Score phone-x.md", formatEntry({ kind: "add", time: Date.now() + 9e6, id: "x", points: 50 }) + "\n");
	const store = start(device);
	await store.reset("current");
	expect(await store.score()).toEqual({ current: 0, total: 50 });
	expect((await store.add(2)).current).toBe(2);
});

test("a duplicated log does not count twice", async () => {
	const device = new FakeDevice(), store = start(device);
	await store.add(8);
	const [path, { text }] = [...device.files][0];
	device.put(path.replace(".md", " (conflicted copy).md"), text);
	expect((await store.score()).total).toBe(8);
});

test("habits of one note are reset once a day across devices", async () => {
	const pc = new FakeDevice(), phone = new FakeDevice();
	const a = start(pc), b = start(phone);
	expect(await a.claimHabitReset("My Plan.md", "2026-12-22")).toBe(true);
	sync(pc, phone);
	expect(await b.claimHabitReset("My Plan.md", "2026-12-22")).toBe(false);
	expect(await b.claimHabitReset("Other.md", "2026-12-22")).toBe(true);
	expect(await b.claimHabitReset("My Plan.md", "2026-12-23")).toBe(true);
});

test("entries survive writing and reading, other text is ignored", () => {
	const entries: Entry[] = [
		{ kind: "start", time: 1000, id: "start", current: -3, total: 40 },
		{ kind: "add", time: 2000, id: "a", points: -7 },
		{ kind: "habits", time: 3000, id: "h", day: "2026-12-22", path: "a folder/The Plan.md" },
		{ kind: "sum", time: 2500, id: "s", current: 2, total: -9 },
		{ kind: "reset-total", time: 4000, id: "r" },
	];
	expect(parseLog("Hello\n\n" + entries.map(formatEntry).join("\r\n") + "\n- [ ] no entry")).toEqual(entries);
	expect(computeScore(mergeLogs(new Map([["a", entries], ["b", entries]])))).toEqual({ current: -1, total: 0 }); // the -7 is already in the sum
	expect(readOldScore("no properties")).toBeNull();
});

const later = () => new Promise((resolve) => setTimeout(resolve, 2));
const logs = (device: FakeDevice) => [...device.files].filter(([path]) => path.startsWith("ADHD Score/"));

test("a cleanup makes one short log and keeps the score", async () => {
	const pc = new FakeDevice(), phone = new FakeDevice();
	pc.put("The Plan.md", PLAN); phone.put("The Plan.md", PLAN);
	const a = start(pc), b = start(phone);
	for (let i = 0; i < 20; i++) { await a.add(5); await b.add(3); }
	await a.reset("current"); await a.add(4); await a.add(-1);
	sync(pc, phone); await later();
	const before = await b.score();
	expect(before).toEqual({ current: 3, total: 340 + 160 + 3 });
	expect(await a.cleanUp()).toBe(0); // everything is from this week
	expect(await a.cleanUp(0)).toBe(21);
	expect(parseLog(logs(pc).find(([p]) => p.includes("Score pc"))?.[1].text ?? "").map((e) => e.kind).sort()).toEqual(["reset-current", "start", "sum"]);
	sync(pc, phone);
	for (const s of [a, b, start(pc)]) expect(await s.score()).toEqual(before);
	await b.reset("current"); await a.score(); sync(pc, phone);
	for (const s of [a, b]) expect(await s.score()).toEqual({ current: 0, total: 503 });
});

test("an old copy of a log does not count again after a cleanup", async () => {
	const device = new FakeDevice(), store = start(device);
	await store.add(8); await store.add(9);
	const [path, { text }] = logs(device)[0];
	device.put(path.replace(".md", " (conflicted copy).md"), text);
	await later(); await store.cleanUp(0);
	expect((await store.score()).total).toBe(17);
	await store.add(1); await later(); await store.cleanUp(0); // sums an earlier sum
	expect((await store.score()).total).toBe(18);
});

test("cleaning up at any moment gives the same score as never cleaning up", () => {
	let seed = 7;
	const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
	for (let round = 0; round < 300; round++) {
		const paths = ["S/Score pc-a.md", "S/Score phone-b.md"];
		const full = new Map<string, Entry[]>(paths.map((p) => [p, [{ kind: "start", time: 1, id: "start", current: 5, total: 50 }]]));
		const short = new Map([...full].map(([p, log]) => [p, [...log]]));
		for (let time = 2; time < 60; time++) {
			const path = paths[random(2)];
			const dice = random(12);
			if (dice === 0) short.set(path, shortenLog(short.get(path)!, mergeLogs(short), time - random(20), `s${time}`));
			else {
				const e: Entry = dice === 1 ? { kind: "reset-current", time, id: `${time}` }
					: dice === 2 && random(3) === 0 ? { kind: "reset-total", time, id: `${time}` }
					: { kind: "add", time, id: `${time}`, points: random(20) - 5 };
				full.get(path)!.push(e);
				short.get(path)!.push(e);
			}
			expect(computeScore(mergeLogs(short))).toEqual(computeScore(mergeLogs(full)));
		}
	}
});

test("a reset that syncs late still counts right if it is newer than the sum", () => {
	const add = (time: number, points: number): Entry => ({ kind: "add", time, id: `${time}`, points });
	const own = [add(1, 10), add(2, 20), add(8, 1), add(9, 2)];
	const short = shortenLog(own, own, 5, "s");
	const late: Entry = { kind: "reset-current", time: 8.5, id: "r" };
	expect(computeScore(mergeLogs(new Map([["a", short], ["b", [late]]])))).toEqual({ current: 2, total: 33 });
});
