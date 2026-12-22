import { App, Component, normalizePath, Platform, TAbstractFile, TFile } from "obsidian";
import { computeScore, Entry, formatEntry, mergeLogs, nextTime, parseLog, readOldScore, shortenLog, Score } from "./ledger";

const DEVICE_KEY = "adhd-score-device";
/** Longer than any device should go without syncing. */
const KEEP = 7 * 24 * 60 * 60 * 1000;
const HEADER = `This note is written by the ADHDv2 plugin on one device. Each line is one change of the score, and the score is the sum of all notes in this folder. Please don't edit or delete it.\n\n`;

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, "0")).join("");

/** Reads the score logs of all devices, and appends to the log of this one. */
export class ScoreStore extends Component {
	private logs = new Map<string, Entry[]>();
	/** All file access runs through here one after the other, so quick clicks can't overtake each other. */
	private queue: Promise<unknown>;

	constructor(
		private app: App,
		private folder: () => string,
		private planPath: () => string,
		private onChange: (score: Score) => void
	) {
		super();
		this.queue = new Promise<void>((resolve) => app.workspace.onLayoutReady(() => resolve()));
	}

	onload() {
		void this.reload();
		const changed = (file: TAbstractFile) => {
			if (file instanceof TFile && this.isLog(file.path)) void this.enqueue(() => this.readLog(file));
		};
		const gone = (path: string) => {
			if (this.logs.has(path)) void this.enqueue(async () => void this.logs.delete(path));
		};
		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(this.app.vault.on("create", changed));
			this.registerEvent(this.app.vault.on("modify", changed));
			this.registerEvent(this.app.vault.on("delete", (file) => gone(file.path)));
			this.registerEvent(this.app.vault.on("rename", (file, oldPath) => { gone(oldPath); changed(file); }));
		});
	}

	/** Reads everything again, for the start and after the folder setting changed. */
	reload(): Promise<void> {
		return this.enqueue(async () => {
			this.logs.clear();
			for (const file of this.app.vault.getMarkdownFiles()) {
				if (this.isLog(file.path)) await this.readLog(file);
			}
			await this.takeOverOldScore();
		});
	}

	add(points: number): Promise<Score> {
		return this.append((time) => ({ kind: "add", time, id: randomId(), points }));
	}

	reset(which: "current" | "total"): Promise<Score> {
		return this.append((time) => ({ kind: `reset-${which}`, time, id: randomId() }));
	}

	score(): Promise<Score> {
		return this.enqueue(async () => computeScore(this.entries()));
	}

	/** Marks the habit reset of a note as done for the day. False if some device did that already. */
	claimHabitReset(path: string, day: string): Promise<boolean> {
		return this.enqueue(async () => {
			if (this.entries().some((e) => e.kind === "habits" && e.day === day && e.path === path)) return false;
			await this.write({ kind: "habits", time: nextTime(this.entries(), Date.now()), id: randomId(), day, path });
			return true;
		});
	}

	/**
	 * Shortens the log of this device only. Rewriting the log of another device could undo
	 * what that device has written in the meantime. Returns how many lines went away.
	 */
	cleanUp(keep = KEEP): Promise<number> {
		return this.enqueue(async () => {
			const path = this.ownPath();
			const file = this.app.vault.getAbstractFileByPath(path);
			if (!(file instanceof TFile)) return 0;
			let removed = 0;
			const text = await this.app.vault.process(file, (before) => {
				const own = parseLog(before);
				const all = mergeLogs(new Map(this.logs).set(path, own));
				const short = shortenLog(own, all, Date.now() - keep, randomId());
				removed = own.length - short.length;
				return removed > 0 ? HEADER + short.map((e) => formatEntry(e) + "\n").join("") : before;
			});
			this.logs.set(path, parseLog(text));
			return removed;
		});
	}

	private append(make: (time: number) => Entry): Promise<Score> {
		return this.enqueue(async () => {
			await this.write(make(nextTime(this.entries(), Date.now())));
			return computeScore(this.entries());
		});
	}

	private enqueue<T>(job: () => Promise<T>): Promise<T> {
		const result = this.queue.then(job);
		this.queue = result.then(
			() => this.onChange(computeScore(this.entries())),
			(error) => console.error("ADHDv2: score log", error)
		);
		return result;
	}

	private entries(): Entry[] {
		return mergeLogs(this.logs);
	}

	private root(): string {
		return normalizePath(this.folder());
	}

	private isLog(path: string): boolean {
		return path.startsWith(this.root() + "/") && path.endsWith(".md");
	}

	private async readLog(file: TFile) {
		this.logs.set(file.path, parseLog(await this.app.vault.read(file)));
	}

	/** Kept in this device's local storage and not in the settings, because settings can be synced. */
	private ownPath(): string {
		let device = this.app.loadLocalStorage(DEVICE_KEY) as string | null;
		if (!device) {
			device = `${Platform.isPhone ? "phone" : Platform.isTablet ? "tablet" : "pc"}-${randomId().slice(0, 6)}`;
			this.app.saveLocalStorage(DEVICE_KEY, device);
		}
		return `${this.root()}/Score ${device}.md`;
	}

	private async write(entry: Entry) {
		const path = this.ownPath();
		const line = formatEntry(entry) + "\n";
		const file = this.app.vault.getAbstractFileByPath(path);
		if (file instanceof TFile) {
			await this.app.vault.process(file, (text) => (text && !text.endsWith("\n") ? text + "\n" : text) + line);
		} else {
			if (!this.app.vault.getAbstractFileByPath(this.root())) await this.app.vault.createFolder(this.root());
			await this.app.vault.create(path, HEADER + line);
		}
		this.logs.set(path, [...(this.logs.get(path) ?? []), entry]);
	}

	private async takeOverOldScore() {
		if (this.entries().some((e) => e.kind === "start")) return;
		const plan = this.app.vault.getAbstractFileByPath(normalizePath(this.planPath()));
		if (!(plan instanceof TFile)) return;
		const old = readOldScore(await this.app.vault.read(plan));
		// Not nextTime(): the old score is older than anything logged so far.
		if (old) await this.write({ kind: "start", time: this.entries().reduce((t, e) => Math.min(t, e.time - 1), Date.now()), id: "start", ...old });
	}
}
