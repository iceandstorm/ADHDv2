import { Editor, MarkdownView, normalizePath, Notice, Platform, Plugin, TFile } from "obsidian";
import { hideFolderCss } from "./score/hideFolder";
import type { Score } from "./score/ledger";
import { showScoreOverlay } from "./score/overlay";
import { ScoreStore } from "./score/store";
import { ADHDSettings, ADHDSettingTab, DEFAULT_SETTINGS } from "./settings";
import { resetHabitLine, toggleLine } from "./tasks/line";

export default class ADHDPlugin extends Plugin {
	settings: ADHDSettings;
	score: ScoreStore;
	private debugMode = false;
	private hideStyle: HTMLStyleElement;
	private lastClick: { path: string; line: number } | null = null;

	async onload() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		this.addSettingTab(new ADHDSettingTab(this));

		const statusBar = Platform.isMobile ? null : this.addStatusBarItem();
		this.score = this.addChild(new ScoreStore(
			this.app,
			() => this.settings.ScoreFolder,
			() => this.settings.NotePath,
			(score) => statusBar?.setText(`Score ${score.current} / ${score.total}`)
		));

		this.hideStyle = document.head.createEl("style");
		this.register(() => this.hideStyle.remove());
		this.applyHiding();

		this.registerPlan();
		this.registerTasks();
	}

	async saveSettings() {
		await this.saveData(this.settings);
		this.applyHiding();
	}

	/** A style of its own and not styles.css, because the folder can be changed in the settings. */
	private applyHiding() {
		this.hideStyle.textContent = this.settings.HideScoreFolder ? hideFolderCss(normalizePath(this.settings.ScoreFolder)) : "";
	}

	private registerPlan() {
		this.addRibbonIcon("compass", "Open The Plan", () => this.openPlan());
		// As a command it can also go into the toolbar above the phone keyboard.
		this.addCommand({ id: "open-the-plan", name: "Open The Plan", icon: "compass", callback: () => this.openPlan() });
	}

	private registerTasks() {
		// The ids are those of version 1.0, so that hotkeys keep working.
		this.addCommand({
			id: "ToggleLineCompletionState",
			name: "Toggle line completion state",
			editorCallback: (editor) => this.toggleCurrentLine(editor),
		});
		this.addCommand({
			id: "RestoreRepeatingAndUpdateStreaks",
			name: "Reset habits for a new day and update streaks",
			editorCallback: (editor, view) => this.resetHabits(editor, view.file),
		});
		this.addCommand({ id: "ADHD_IncreaseScoreByOne", name: "Increase score by one", callback: () => this.changeScore(1) });
		this.addCommand({ id: "ShowScore", name: "Show score", callback: async () => showScoreOverlay(0, await this.score.score()) });
		for (const id of ["SetCurrentScorePropertytoZero", "ResetCurrentScoreCounter"]) {
			this.addCommand({ id, name: "Reset current score", callback: () => this.resetScore("current") });
		}
		this.addCommand({ id: "SetTotalScorePropertytoZero", name: "Reset total score", callback: () => this.resetScore("total") });
		this.addCommand({ id: "clean-up-score", name: "Clean up the score note of this device", callback: () => this.cleanUpScore() });
		this.addCommand({
			id: "ADHD_ToggleDebugMode",
			name: "Toggle debug mode",
			callback: () => {
				this.debugMode = !this.debugMode;
				new Notice(`Debugmode: ${this.debugMode}`);
			},
		});

		this.registerDomEvent(window, "click", (evt) => {
			if (evt.target instanceof Element && evt.target.classList.contains("cm-line")) this.clickLine();
		}, { capture: true });
	}

	/** A click at the end of the line that was also clicked last ticks or unticks it. */
	private clickLine() {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view?.file) return;
		const { line, ch } = view.editor.getCursor();
		const path = view.file.path;
		const again = this.lastClick?.path === path && this.lastClick.line === line;
		this.lastClick = { path, line };
		if (again && ch >= view.editor.getLine(line).length) void this.toggleCurrentLine(view.editor);
	}

	private async toggleCurrentLine(editor: Editor) {
		const { line } = editor.getCursor();
		const before = editor.getLine(line);
		if (!before.trim()) return;
		const after = toggleLine(before, this.settings.ComplitionStyleString, this.settings);
		editor.replaceRange(after.line, { line, ch: 0 }, { line, ch: before.length });
		editor.setCursor({ line, ch: after.line.length });
		await this.changeScore(after.delta);
	}

	private async changeScore(delta: number) {
		let score: Score;
		try {
			score = await this.score.add(delta);
		} catch (error) {
			new Notice(`The score could not be saved: ${error}`);
			return;
		}
		if (this.debugMode) new Notice(`Debug: ${delta} points, now ${score.current} of ${score.total}`);
		showScoreOverlay(delta, score);
	}

	private async resetScore(which: "current" | "total") {
		const before = await this.score.score();
		await this.score.reset(which);
		new Notice(`${which === "current" ? "Current" : "Total"} score was: ${before[which]}`);
	}

	private async cleanUpScore() {
		const removed = await this.score.cleanUp();
		new Notice(removed > 0
			? `Score note of this device cleaned up: ${removed} lines less. The score is the same.`
			: "Nothing to clean up yet. The changes of the last 7 days always stay.");
	}

	private async resetHabits(editor: Editor, file: TFile | null) {
		if (!file) return;
		const firstToday = await this.score.claimHabitReset(file.path, window.moment().format("YYYY-MM-DD"));
		if (!firstToday) new Notice("Habits were already reset today, so no streak was cleared.");
		const changes = [];
		for (let line = 0; line < editor.lineCount(); line++) {
			const before = editor.getLine(line);
			const text = resetHabitLine(before, firstToday);
			if (text !== before) changes.push({ from: { line, ch: 0 }, to: { line, ch: before.length }, text });
		}
		if (changes.length) editor.transaction({ changes });
	}

	private async openPlan() {
		const path = normalizePath(this.settings.NotePath);
		if (!(await this.app.vault.adapter.exists(path))) {
			const folder = path.split("/").slice(0, -1).join("/");
			if (folder && !(await this.app.vault.adapter.exists(folder))) await this.app.vault.createFolder(folder);
			await this.app.vault.create(path, "");
		}
		await this.app.workspace.openLinkText(path, "", false);
	}
}
