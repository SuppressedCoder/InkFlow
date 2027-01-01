import type { PDFPageProxy } from 'pdfjs-dist';
import { union, type Rect } from '#lib/canvas/geometry.ts';
import { withPdf } from '#lib/pdf/files.ts';
import type { Places } from './in-text.ts';
import { closest, wordsIn } from './words.ts';

/**
 * Where the words that someone searched for are on a page of a PDF. The boxes are parts of the
 * page's width and height.
 */
export function findInPdf(asset: string, page: number, query: string): Promise<Places | null> {
	return withPdf(asset, async (pdf) => findOn(await pdf.getPage(page + 1), query));
}

async function findOn(page: PDFPageProxy, query: string): Promise<Places | null> {
	const { items, styles } = await page.getTextContent();
	const view = page.getViewport({ scale: 1 });
	page.cleanup();
	const pieces: { item: Extract<(typeof items)[number], { str: string }>; from: number }[] = [];
	let text = '';
	for (const item of items) {
		if (!('str' in item)) continue;
		pieces.push({ item, from: text.length });
		text += item.str + (item.hasEOL ? '\n' : '');
	}
	const found = wordsIn(text, query);
	if (found.length === 0) return null;

	const ruler = document.createElement('canvas').getContext('2d')!;
	/** The box of some letters of a piece of text. Its whole width is known, but not that of each letter. */
	const boxOf = ({ item }: (typeof pieces)[number], from: number, to: number): Rect => {
		const { ascent, descent, fontFamily } = styles[item.fontName] ?? {};
		ruler.font = `20px ${fontFamily || 'sans-serif'}`;
		const width = (letters: string) => ruler.measureText(letters).width;
		const all = width(item.str) || 1;
		const [start, end] = [from, to].map((i) => (item.width * width(item.str.slice(0, i))) / all) as [number, number];
		const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
		const along = Math.hypot(a, b) || 1;
		const size = Math.hypot(c, d) || 1;
		const corner = (x: number, y: number) => {
			const [left, top] = view.convertToViewportPoint(
				e + (a / along) * x + (c / size) * y,
				f + (b / along) * x + (d / size) * y
			) as [number, number];
			return { x: left / view.width, y: top / view.height, w: 0, h: 0 };
		};
		const [low, high] = [(descent || -0.22) * size, (ascent || 0.8) * size];
		return union([corner(start, low), corner(end, low), corner(start, high), corner(end, high)])!;
	};
	const places = found.map(({ from, to }) =>
		pieces
			.filter((p) => p.item.str && p.from < to && p.from + p.item.str.length > from)
			.map((p) => boxOf(p, Math.max(0, from - p.from), Math.min(p.item.str.length, to - p.from)))
	);
	return { boxes: places.flat(), best: places[closest(found)]![0]! };
}
