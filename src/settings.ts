import { PluginSettingTab, Setting } from "obsidian";
import type ADHDPlugin from "./main";

// The names, typos included, are those in the saved settings of version 1.0.
export interface ADHDSettings {
	NotePath: string;
	ScoreFolder: string;
	HideScoreFolder: boolean;
	SharpPointValue: number;
	ExclemationmarkPointValue: number;
	QuestionmarkPointValue: number;
	ComplitionStyleString: string;
}

export const DEFAULT_SETTINGS: ADHDSettings = {
	NotePath: "The Plan.md",
	ScoreFolder: "ADHD Score",
	HideScoreFolder: true,
	SharpPointValue: 5,
	ExclemationmarkPointValue: 3,
	QuestionmarkPointValue: 3,
	ComplitionStyleString: "color: rgb(44, 63, 44)",
};

export class ADHDSettingTab extends PluginSettingTab {
	constructor(private plugin: ADHDPlugin) {
		super(plugin.app, plugin);
	}

	display(): void {
		this.containerEl.empty();
		this.points("SharpPointValue", "Points for #");
		this.points("ExclemationmarkPointValue", "Points for !");
		this.points("QuestionmarkPointValue", "Points for ?");

		new Setting(this.containerEl)
			.setName("The Plan")
			.setDesc("Path of the never ending list")
			.addText((text) => text.setValue(this.plugin.settings.NotePath).onChange(async (value) => {
				this.plugin.settings.NotePath = value.trim() || DEFAULT_SETTINGS.NotePath;
				await this.plugin.saveSettings();
			}));

		new Setting(this.containerEl)
			.setName("Score folder")
			.setDesc("Every device keeps its own score log in here. Use the same folder on all devices. If you change it, move the logs too.")
			.addText((text) => {
				text.setValue(this.plugin.settings.ScoreFolder);
				// On leaving the field, so that no half-typed folder is used.
				text.inputEl.addEventListener("change", async () => {
					this.plugin.settings.ScoreFolder = text.getValue().trim().replace(/^\/+|\/+$/g, "") || DEFAULT_SETTINGS.ScoreFolder;
					await this.plugin.saveSettings();
					await this.plugin.score.reload();
				});
			});

		new Setting(this.containerEl)
			.setName("Hide the score folder")
			.setDesc("Leaves it out of the file explorer. The notes are still there and still sync.")
			.addToggle((toggle) => toggle.setValue(this.plugin.settings.HideScoreFolder).onChange(async (value) => {
				this.plugin.settings.HideScoreFolder = value;
				await this.plugin.saveSettings();
			}));
	}

	private points(key: "SharpPointValue" | "ExclemationmarkPointValue" | "QuestionmarkPointValue", name: string) {
		new Setting(this.containerEl).setName(name).setDesc("For each one in the line").addText((text) =>
			text.setValue(String(this.plugin.settings[key])).onChange(async (value) => {
				const number = parseInt(value, 10);
				if (isNaN(number)) return;
				this.plugin.settings[key] = number;
				await this.plugin.saveSettings();
			}));
	}
}
