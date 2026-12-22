import { baseFeedback, commonCelebration, rareCelebration } from "../sounds";
import { Score } from "./ledger";

type Mood = "loss" | "base" | "common" | "rare";

const MOODS: Record<Mood, { duration: number; sound?: string; volume?: number }> = {
	loss: { duration: 1000 },
	base: { duration: 2000, sound: baseFeedback, volume: 0.6 },
	common: { duration: 3000, sound: commonCelebration, volume: 0.8 },
	rare: { duration: 4000, sound: rareCelebration, volume: 1.0 },
};

const players = new Map<string, HTMLAudioElement>();

function play(sound: string, volume: number) {
	let player = players.get(sound);
	if (!player) players.set(sound, (player = new Audio(sound)));
	player.volume = volume;
	player.currentTime = 0;
	player.play().catch(() => { /* A phone may refuse sound. The overlay still shows. */ });
}

/** 9% rare, 21% common, otherwise the normal feedback. */
function pickMood(delta: number): Mood {
	if (delta < 0) return "loss";
	if (delta === 0) return "base";
	const roll = Math.random() * 100;
	return roll < 9 ? "rare" : roll < 30 ? "common" : "base";
}

/** Shows the score, and the change if there was one. The looks are in styles.css. */
export function showScoreOverlay(delta: number, score: Score) {
	const mood = pickMood(delta);
	const overlay = document.body.createDiv({ cls: ["adhd-overlay", `adhd-${mood}`] });
	if (delta !== 0) overlay.createDiv().createSpan({ cls: "adhd-delta", text: String(delta) });
	overlay.createSpan({ cls: "adhd-score", text: `Score: ${score.current} / ${score.total}` });

	const { duration, sound, volume } = MOODS[mood];
	if (delta > 0 && sound) play(sound, volume ?? 1);
	window.setTimeout(() => overlay.remove(), duration);
}
