import { imageSource } from '#lib/import-files.ts';
import { openPdfFile } from '#lib/pdf/files.ts';
import { textOf } from '#lib/pdf/text.ts';

/** More pages than this make a request slow and costly. */
export const MOST_PAGES = 8;
/** Longest side of a picture. Claude shrinks anything larger. */
const MAX_SIDE = 1500;

/** A file to take questions from. It is only read, not added to the notebook. */
export interface Source {
	file: File;
	/** How many pages a PDF has. 1 for a picture. */
	pages: number;
}

const isPdf = (file: File) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name);

export async function openSource(file: File): Promise<Source> {
	if (!isPdf(file)) {
		(await imageSource(file)).free();
		return { file, pages: 1 };
	}
	const pdf = await openPdfFile(file);
	const pages = pdf.numPages;
	await pdf.loadingTask.destroy();
	return { file, pages };
}

const jpeg = (canvas: HTMLCanvasElement) => canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;

/** The text and pictures of some pages, counted from 1. Pictures keep what text loses, such as formulas. */
export async function readSource({ file }: Source, from: number, to: number): Promise<{ text: string; images: string[] }> {
	if (!isPdf(file)) {
		const { image, w, h, free } = await imageSource(file);
		const k = Math.min(1, MAX_SIDE / Math.max(w, h));
		const canvas = document.createElement('canvas');
		canvas.width = Math.ceil(w * k);
		canvas.height = Math.ceil(h * k);
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#fff';
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		free();
		return { text: '', images: [jpeg(canvas)] };
	}
	const pdf = await openPdfFile(file);
	try {
		const texts: string[] = [];
		const images: string[] = [];
		for (let i = from; i <= to; i++) {
			const page = await pdf.getPage(i);
			const size = page.getViewport({ scale: 1 });
			const viewport = page.getViewport({ scale: MAX_SIDE / Math.max(size.width, size.height) });
			const canvas = document.createElement('canvas');
			canvas.width = Math.round(viewport.width);
			canvas.height = Math.round(viewport.height);
			await page.render({ canvas, viewport }).promise;
			images.push(jpeg(canvas));
			texts.push(`[Page ${i}]\n${await textOf(page)}`);
		}
		return { text: texts.join('\n\n'), images };
	} finally {
		await pdf.loadingTask.destroy();
	}
}
