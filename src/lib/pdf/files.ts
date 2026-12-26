import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import rendererSrc from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import { asset as inApp } from '$app/paths';
import { call, readAsset } from '#lib/ipc.ts';

const KEEP_OPEN = 3;
const CHUNK = 1 << 18;

type Pdfjs = typeof import('pdfjs-dist');
let library: Promise<Pdfjs> | undefined;

/** pdf.js is large, so it is loaded the first time a page has a PDF on it. */
function load(): Promise<Pdfjs> {
	library ??= import('pdfjs-dist/legacy/build/pdf.mjs').then((pdfjs) => {
		pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
		// Pages are painted in a worker too, so ink never waits for a PDF.
		pdfjs.GlobalWorkerOptions.rendererSrc = rendererSrc;
		return pdfjs;
	});
	return library;
}

/** Open files, least recently used first. */
const files = new Map<string, Promise<PDFDocumentProxy>>();
const inUse = new Map<string, number>();

/** Runs `work` with an open PDF, which stays open for a while afterward. */
export async function withPdf<T>(hash: string, work: (pdf: PDFDocumentProxy) => Promise<T>): Promise<T> {
	inUse.set(hash, (inUse.get(hash) ?? 0) + 1);
	try {
		const file = files.get(hash) ?? open(hash);
		files.delete(hash);
		files.set(hash, file);
		return await work(await file);
	} catch (e) {
		if (!(await isOpen(hash))) files.delete(hash);
		throw e;
	} finally {
		inUse.set(hash, inUse.get(hash)! - 1);
		closeUnused();
	}
}

const isOpen = (hash: string) =>
	files.get(hash)?.then(
		() => true,
		() => false
	) ?? false;

function closeUnused(): void {
	for (const [hash, file] of files) {
		if (files.size <= KEEP_OPEN) return;
		if (inUse.get(hash)) continue;
		files.delete(hash);
		inUse.delete(hash);
		file.then((pdf) => pdf.loadingTask.destroy()).catch(() => {});
	}
}

async function open(hash: string): Promise<PDFDocumentProxy> {
	const [pdfjs, asset] = await Promise.all([load(), call('asset_get', { hash })]);
	// Only the parts of a file that are needed are read from disk.
	const range = new pdfjs.PDFDataRangeTransport(asset.bytes, null);
	range.requestDataRange = (begin, end) => {
		readAsset(hash, begin, end)
			.then((data) => range.onDataRange(begin, data))
			.catch((e) => {
				console.error(e);
				// pdf.js can't retry a read, so the file is opened afresh the next time.
				files.delete(hash);
				void task.destroy();
			});
	};
	const task = pdfjs.getDocument({
		range,
		rangeChunkSize: CHUNK,
		disableAutoFetch: true,
		disableStream: true,
		...extras()
	});
	return opened(task, asset.name);
}

/** Opens a PDF that isn't in the library. Whoever asks closes it. */
export async function openPdfFile(file: File): Promise<PDFDocumentProxy> {
	const [pdfjs, data] = await Promise.all([load(), file.arrayBuffer()]);
	return opened(pdfjs.getDocument({ data: new Uint8Array(data), ...extras() }), file.name);
}

/** Where pdf.js finds its fonts and decoders. */
function extras() {
	// Next to the app's icon, wherever the app is served from.
	const base = new URL('pdfjs/', new URL(inApp('favicon.svg'), location.href)).href;
	return {
		cMapUrl: `${base}cmaps/`,
		cMapPacked: true,
		standardFontDataUrl: `${base}standard_fonts/`,
		wasmUrl: `${base}wasm/`,
		iccUrl: `${base}iccs/`
	};
}

async function opened(task: PDFDocumentLoadingTask, file: string): Promise<PDFDocumentProxy> {
	try {
		return await task.promise;
	} catch (e) {
		const name = e instanceof Error ? e.name : '';
		if (name === 'PasswordException') {
			throw new Error(`${file} is locked with a password. Save a copy without it, then import that.`);
		}
		if (name === 'InvalidPDFException') {
			throw new Error(`${file} is damaged or isn’t a PDF.`);
		}
		throw e;
	}
}

/** Sizes of all pages in CSS pixels, as they would print. */
export function pageSizes(hash: string): Promise<{ w: number; h: number }[]> {
	return withPdf(hash, async (pdf) => {
		const sizes: { w: number; h: number }[] = [];
		const read = async (index: number) => {
			const page = await pdf.getPage(index + 1);
			const { width, height } = page.getViewport({ scale: 96 / 72 });
			sizes[index] = { w: width, h: height };
		};
		for (let i = 0; i < pdf.numPages; i += 16) {
			const batch = Array.from({ length: Math.min(16, pdf.numPages - i) }, (_, k) => read(i + k));
			await Promise.all(batch);
		}
		return sizes;
	});
}
