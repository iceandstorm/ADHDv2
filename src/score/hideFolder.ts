/**
 * Leaves the score folder out of the file explorer. The logs stay normal notes, because
 * sync tools can skip real hidden folders, whose names start with a dot.
 */
export function hideFolderCss(folder: string): string {
	const title = `.nav-folder-title[data-path=${JSON.stringify(folder)}]`;
	return `${title}, ${title} + .nav-folder-children { display: none; }`;
}
