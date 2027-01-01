import type { PageController } from '#lib/canvas/controller.svelte.ts';
import type { Point } from '#lib/canvas/geometry.ts';
import { fitOnSheet, roomOn, TOP } from '#lib/canvas/paper.ts';
import { importAsset } from '#lib/ipc.ts';
import { library } from '#lib/library.svelte.ts';
import { pageSizes } from '#lib/pdf/files.ts';
import { readUnreadText } from '#lib/pdf/text.ts';
import { tools } from '#lib/tools.svelte.ts';
import { toasts } from '#lib/ui/toast.svelte.ts';

const TYPES: Record<string, string> = {
	pdf: 'application/pdf',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	webp: 'image/webp',
	gif: 'image/gif',
	svg: 'image/svg+xml',
	avif: 'image/avif'
};
export const ACCEPT = Object.keys(TYPES)
	.map((ending) => `.${ending}`)
	.join(',');

const PAGE_GAP = 20;
/** Leaves room for the page title. */
const FIRST_Y = 96;
/** A page of a PDF has margins of its own, so it may come this close to the end of a sheet. */
const BELOW = 28;

const typeOf = (file: File) =>
	file.type || TYPES[file.name.split('.').pop()!.toLowerCase()] || 'application/octet-stream';

/**
 * Adds files to the open page. Images go around `at`, or in free room if no place is given; PDFs go
 * below everything else.
 */
export function importFiles(
	files: readonly File[],
	controller: PageController,
	at?: Point
): Promise<void> {
	// The page has its content now, so the keys are for that and not for the title.
	const field = document.activeElement;
	if (field instanceof HTMLInputElement && field.closest('[role="application"]')) field.blur();
	// Held for all of the files, so leaving the page partway loses none of them.
	return controller.page.hold(addFiles(files, controller, at));
}

async function addFiles(files: readonly File[], controller: PageController, at?: Point): Promise<void> {
	const { page, pageId, empty } = controller;
	const images: string[] = [];
	for (const file of files) {
		const name = file.name || 'Pasted image';
		const progress = toasts.show(`Adding ${name}…`, { sticky: true });
		try {
			const mime = typeOf(file);
			if (mime === 'application/pdf') {
				await addPdf(file, name, controller);
				readUnreadText(pageId, page);
				if (empty && !library.getPage(pageId)?.title && !library.naming) {
					await library.patch('page', pageId, { title: titleFrom(name) });
				}
			} else {
				const offset = images.length * 24;
				const place = at && { x: at.x + offset, y: at.y + offset };
				images.push(await addImage(file, name, mime, controller, place, images.at(-1)));
			}
		} catch (e) {
			toasts.error(e);
		} finally {
			toasts.dismiss(progress);
		}
	}
	const [first] = images;
	if (!first) return;
	// Whoever pasted them while typing goes on below.
	if (!at && controller.textEditor?.isFocused) return controller.typeNext(images.at(-1));
	tools.current = 'select';
	controller.select(images);
	if (!at) controller.bringIntoSight(controller.scene.bounds(first)!);
}

/** "Unit_3_worksheet.pdf" makes the title "Unit 3 worksheet". */
const titleFrom = (file: string) => file.replace(/\.\w+$/, '').replace(/[_\s]+/g, ' ').trim();

async function addPdf(file: File, name: string, controller: PageController): Promise<void> {
	const asset = await importAsset(name, 'application/pdf', await file.arrayBuffer());
	const sizes = await pageSizes(asset.hash);
	const { page, scene, paper } = controller;
	const widest = paper ? roomOn(paper) : 960;
	// Every page fits on a sheet, also under the title.
	const tallest = paper ? paper.h - (FIRST_Y - TOP) - BELOW : Infinity;
	const extent = scene.extent;
	let y = extent ? Math.max(FIRST_Y, extent.y + extent.h + 48) : FIRST_Y;
	const ids = page.step(() =>
		sizes.map(({ w, h }, index) => {
			const scale = Math.min(w > widest ? widest / w : w < 480 ? 640 / w : 1, tallest / h);
			const size = { w: w * scale, h: h * scale };
			y = fitOnSheet(paper, y, size.h, BELOW);
			const id = page.add({ t: 'pdf', z: page.nextZ(), asset: asset.hash, page: index, x: 0, y, ...size });
			y += size.h + PAGE_GAP;
			return id;
		})
	);
	if (ids[0] && extent) controller.reveal(ids[0]);
}

async function addImage(
	file: File,
	name: string,
	mime: string,
	controller: PageController,
	at?: Point,
	last?: string
): Promise<string> {
	const asset = await importAsset(name, mime, await file.arrayBuffer());
	const size = await imageSize(file, name, mime, Math.min(640, controller.widest));
	const { page } = controller;
	const place = at
		? { x: at.x - size.w / 2, y: at.y - size.h / 2 }
		: controller.placeFor(size, { after: last });
	return page.step(() =>
		page.add({ t: 'image', z: page.nextZ(), asset: asset.hash, ...place, ...size })
	);
}

async function imageSize(
	file: File,
	name: string,
	mime: string,
	widest: number
): Promise<{ w: number; h: number }> {
	const { w, h, free } = await imageSource(file, name, mime);
	free();
	const scale = Math.min(1 / devicePixelRatio, widest / w, 800 / h);
	return { w: w * scale, h: h * scale };
}

/** Opens a picture. `free` lets go of it. */
export async function imageSource(
	file: File,
	name = file.name,
	mime = typeOf(file)
): Promise<{ image: HTMLImageElement; w: number; h: number; free: () => void }> {
	const image = new Image();
	image.src = URL.createObjectURL(file.type ? file : new Blob([file], { type: mime }));
	const free = () => URL.revokeObjectURL(image.src);
	try {
		await image.decode();
	} catch {
		free();
		throw new Error(`${name} is damaged or isn’t an image.`);
	}
	return { image, w: image.naturalWidth || 300, h: image.naturalHeight || 300, free };
}
