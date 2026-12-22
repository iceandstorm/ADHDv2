import { expect, test } from "vitest";
import { computeScore, Entry, formatEntry, mergeLogs, parseLog, readOldScore } from "../src/score/ledger";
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
		{ kind: "reset-total", time: 4000, id: "r" },
	];
	expect(parseLog("Hello\n\n" + entries.map(formatEntry).join("\r\n") + "\n- [ ] no entry")).toEqual(entries);
	expect(computeScore(mergeLogs([entries, entries]))).toEqual({ current: -10, total: 0 });
	expect(readOldScore("no properties")).toBeNull();
});
