/** Just enough of Obsidian to run the score store and the editor functions. */
export class TAbstractFile { constructor(public path: string) {} }
export class TFile extends TAbstractFile {}
export class Component { registerEvent() {} }
export class Notice {}
export class Plugin {}
export const Platform = { isPhone: false, isTablet: false, isMobile: false };
export const normalizePath = (path: string) => path.replace(/^\/+|\/+$/g, "");

type Pos = { line: number; ch: number };

/** One device: its own copy of the vault, and its own local storage. */
export class FakeDevice {
	files = new Map<string, { text: string; time: number }>();
	private storage = new Map<string, unknown>();
	private listeners: Record<string, ((file: TAbstractFile) => void)[]> = {};
	static clock = 0;

	workspace = { onLayoutReady: (run: () => void) => run() };
	loadLocalStorage = (key: string) => this.storage.get(key) ?? null;
	saveLocalStorage = (key: string, value: unknown) => void this.storage.set(key, value);

	vault = {
		on: (name: string, run: (file: TAbstractFile) => void) => void (this.listeners[name] ??= []).push(run),
		getMarkdownFiles: () => [...this.files.keys()].map((path) => new TFile(path)),
		getAbstractFileByPath: (path: string) => (this.files.has(path) ? new TFile(path) : null),
		read: async (file: TFile) => { await tick(); return this.files.get(file.path)?.text ?? ""; },
		process: async (file: TFile, change: (text: string) => string) => {
			await tick();
			const text = change(this.files.get(file.path)?.text ?? "");
			this.put(file.path, text);
			return text;
		},
		create: async (path: string, text: string) => { await tick(); this.put(path, text); },
		createFolder: async () => {},
	};

	put(path: string, text: string, time = ++FakeDevice.clock) {
		const isNew = !this.files.has(path);
		this.files.set(path, { text, time });
		for (const run of this.listeners[isNew ? "create" : "modify"] ?? []) run(new TFile(path));
	}
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The harshest kind of sync: for every file the newest version wins as a whole. */
export function sync(a: FakeDevice, b: FakeDevice) {
	for (const path of new Set([...a.files.keys(), ...b.files.keys()])) {
		const x = a.files.get(path);
		const y = b.files.get(path);
		if (x && (!y || x.time > y.time)) b.put(path, x.text, x.time);
		else if (y && (!x || y.time > x.time)) a.put(path, y.text, y.time);
	}
}
