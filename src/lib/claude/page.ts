import type { PageController } from '#lib/canvas/controller.svelte.ts';
import { grow } from '#lib/canvas/geometry.ts';
import { plainText } from '#lib/canvas/page-doc.ts';
import { call, type Ask } from '#lib/ipc.ts';
import { pageItems, snapshot, viewArea } from './snapshot.ts';

const fileNames = new Map<string, Promise<string>>();
function fileName(hash: string): Promise<string> {
	let name = fileNames.get(hash);
	if (!name) {
		name = call('asset_get', { hash }).then(
			(asset) => asset.name || 'a PDF',
			() => 'a PDF'
		);
		fileNames.set(hash, name);
	}
	return name;
}

/** When this month began here, for the spending limit. */
export function monthStart(): number {
	const now = new Date();
	return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
}

/** What Claude gets to see: the whole page and the view, or only what is selected. */
export async function pageForClaude(
	controller: PageController
): Promise<Pick<Ask, 'items' | 'image' | 'selection' | 'month_start'>> {
	// Search holds the page's text, so whatever was typed last has to be there first.
	await controller.page.save();
	const { selection, selectionBox } = controller;
	const selected = selection.size > 0 && selectionBox;
	const area = selected ? grow(selectionBox, 12) : viewArea(controller);
	return {
		items: await pageItems(controller, fileName),
		image: snapshot(controller, area) ?? undefined,
		selection: selected ? selectedText(controller) : undefined,
		month_start: monthStart()
	};
}

function selectedText(controller: PageController): string {
	return [...controller.selection]
		.map((id) => controller.scene.get(id))
		.map((o) => (o?.t === 'text' ? plainText(o.body) : ''))
		.filter(Boolean)
		.join('\n\n');
}
