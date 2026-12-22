import esbuild from "esbuild";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// "npm run dev" rebuilds on every change. If the file .vault-path holds the path
// of a vault, the result is also copied into that vault's plugin folder.
const prod = process.argv[2] === "production";
const vault = !prod && existsSync(".vault-path") ? readFileSync(".vault-path", "utf8").trim() : "";

const copyToVault = {
	name: "copy-to-vault",
	setup(build) {
		build.onEnd((result) => {
			if (!vault || result.errors.length) return;
			if (!existsSync(join(vault, ".obsidian"))) {
				console.error(`No Obsidian vault at ${vault}, so nothing was copied`);
				return;
			}
			const target = join(vault, ".obsidian", "plugins", JSON.parse(readFileSync("manifest.json", "utf8")).id);
			mkdirSync(target, { recursive: true });
			for (const file of ["main.js", "manifest.json", "styles.css"]) copyFileSync(file, join(target, file));
			writeFileSync(join(target, ".hotreload"), ""); // for the "Hot Reload" plugin
			console.log(`Copied to ${target}`);
		});
	},
};

const context = await esbuild.context({
	entryPoints: ["src/main.ts"],
	bundle: true,
	external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
	format: "cjs",
	target: "es2020",
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	minify: prod,
	treeShaking: true,
	outfile: "main.js",
	plugins: [copyToVault],
});

if (prod) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
