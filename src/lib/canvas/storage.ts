import { call } from '#lib/ipc.ts';
import type { Storage } from './page-doc.ts';

const toBase64 = (bytes: Uint8Array) => {
	let text = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(text);
};
function fromBase64(text: string): Uint8Array {
	const raw = atob(text);
	const bytes = new Uint8Array(raw.length);
	for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
	return bytes;
}

const pdfTexts = new Map<string, Promise<Map<number, string>>>();

/** Where a page is kept. */
export function storageFor(id: string): Storage {
	return {
		id,
		async load() {
			return (await call('page_load', { id })).updates.map(fromBase64);
		},
		async append(update, index) {
			await call('page_append', { id, update: toBase64(update), index });
		},
		async pdfText(asset, page) {
			let pages = pdfTexts.get(asset);
			if (!pages) {
				pages = call('asset_text', { hash: asset }).then((rows) => new Map(rows));
				pdfTexts.set(asset, pages);
				// Kept only while one save is asking for many pages of the same file.
				void pages.finally(() => setTimeout(() => pdfTexts.delete(asset), 1000));
			}
			return (await pages).get(page);
		}
	};
}
