import type { PDFPageProxy } from 'pdfjs-dist';
import type { PageDoc } from '#lib/canvas/page-doc.ts';
import { call } from '#lib/ipc.ts';
import { withPdf } from './files.ts';

const BATCH = 20;
/** Files being read, and whether more of their pages were added meanwhile. */
const reading = new Map<string, boolean>();

/**
 * Reads the text of PDFs on a page so search and Claude can use it. Runs in the
 * background after an import, and picks up where it stopped if InkFlow was closed.
 */
export function readUnreadText(pageId: string, doc: PageDoc): void {
	const byFile = new Map<string, { id: string; page: number }[]>();
	for (const [id, object] of doc.entries()) {
		if (object.t !== 'pdf') continue;
		const list = byFile.get(object.asset) ?? [];
		list.push({ id, page: object.page });
		byFile.set(object.asset, list);
	}
	for (const [asset, objects] of byFile) {
		const key = `${pageId}/${asset}`;
		if (reading.has(key)) {
			reading.set(key, true);
			continue;
		}
		reading.set(key, false);
		read(pageId, asset, objects)
			.then(() => (reading.get(key) ? indexAll(pageId, asset, doc) : undefined))
			.catch((e) => console.error('Reading the text of a PDF failed.', e))
			.finally(() => reading.delete(key));
	}
}

async function read(pageId: string, asset: string, objects: { id: string; page: number }[]) {
	const known = new Set((await call('asset_text', { hash: asset })).map(([index]) => index));
	const unread = objects.filter((o) => !known.has(o.page)).sort((a, b) => a.page - b.page);
	if (unread.length === 0) return;
	await withPdf(asset, async (pdf) => {
		for (let i = 0; i < unread.length; i += BATCH) {
			const pages: [number, string][] = [];
			const batch = unread.slice(i, i + BATCH);
			for (const { page } of batch) pages.push([page, await textOf(await pdf.getPage(page + 1))]);
			const put = batch.map((o, k) => ({ object_id: o.id, kind: 'pdf', text: pages[k]![1] }));
			await call('page_index', { id: pageId, index: { put, remove: [] } });
			await call('asset_set_text', { hash: asset, pages });
		}
	});
}

/** Adds every copy of a file on a page to search, once its text is known. */
async function indexAll(pageId: string, asset: string, doc: PageDoc) {
	const texts = new Map(await call('asset_text', { hash: asset }));
	const put = [];
	for (const [object_id, object] of doc.entries()) {
		if (object.t !== 'pdf' || object.asset !== asset) continue;
		const text = texts.get(object.page);
		if (text !== undefined) put.push({ object_id, kind: 'pdf', text });
	}
	await call('page_index', { id: pageId, index: { put, remove: [] } });
}

export async function textOf(page: PDFPageProxy): Promise<string> {
	const { items } = await page.getTextContent();
	let text = '';
	for (const item of items) {
		if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
	}
	page.cleanup();
	return text.trim();
}
