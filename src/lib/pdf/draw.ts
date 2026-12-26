import type { RenderTask } from 'pdfjs-dist';
import type { Rect } from '#lib/canvas/geometry.ts';
import { withPdf } from './files.ts';

export interface Drawing {
	/** Resolves to the finished canvas, or null if the drawing was cancelled. */
	done: Promise<HTMLCanvasElement | null>;
	cancel(): void;
}

interface Job {
	cancelled: boolean;
	task?: RenderTask;
	run(): Promise<void>;
}

const waiting: Job[] = [];
let busy = false;

async function next(): Promise<void> {
	if (busy) return;
	busy = true;
	for (let job = waiting.shift(); job; job = waiting.shift()) await job.run();
	busy = false;
}

/**
 * Draws a PDF page `width` device pixels wide, or only `area` of it, given in the same
 * pixels. Drawings run one at a time; the ones still waiting can be cancelled for free.
 */
export function drawPdf(hash: string, index: number, width: number, area?: Rect): Drawing {
	const { promise, resolve, reject } = Promise.withResolvers<HTMLCanvasElement | null>();
	const job: Job = {
		cancelled: false,
		async run() {
			if (job.cancelled) return resolve(null);
			try {
				resolve(await withPdf(hash, (pdf) => paint(pdf.getPage(index + 1))));
			} catch (e) {
				if (job.cancelled) resolve(null);
				else reject(e);
			}
		}
	};
	async function paint(opening: ReturnType<import('pdfjs-dist').PDFDocumentProxy['getPage']>) {
		const page = await opening;
		if (job.cancelled) return null;
		const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(area?.w ?? viewport.width);
		canvas.height = Math.round(area?.h ?? viewport.height);
		job.task = page.render({
			canvas,
			viewport,
			transform: area ? [1, 0, 0, 1, -area.x, -area.y] : undefined
		});
		await job.task.promise;
		page.cleanup();
		return canvas;
	}
	waiting.push(job);
	void next();
	return {
		done: promise,
		cancel() {
			job.cancelled = true;
			job.task?.cancel();
		}
	};
}

const KEEP_PIXELS = 12e6;
const recent = new Map<string, HTMLCanvasElement>();
const pixels = (canvas: HTMLCanvasElement) => canvas.width * canvas.height;

/** Hands over the picture of a page that was on screen a moment ago. */
export function takeRecent(key: string): HTMLCanvasElement | undefined {
	const canvas = recent.get(key);
	recent.delete(key);
	return canvas;
}

export function keepRecent(key: string, canvas: HTMLCanvasElement): void {
	recent.delete(key);
	recent.set(key, canvas);
	let total = [...recent.values()].reduce((sum, c) => sum + pixels(c), 0);
	for (const [old, c] of recent) {
		if (total <= KEEP_PIXELS) break;
		total -= pixels(c);
		recent.delete(old);
	}
}
