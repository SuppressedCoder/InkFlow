import { SvelteMap } from 'svelte/reactivity';
import type { PageController } from '#lib/canvas/controller.svelte.ts';
import { WHOLE } from '#lib/canvas/crop.ts';
import { grow, union } from '#lib/canvas/geometry.ts';
import { plainText, type PageObject } from '#lib/canvas/page-doc.ts';
import { fillInk } from '#lib/canvas/grain.ts';
import { inkLayers } from '#lib/canvas/stroke.ts';
import { monthStart } from '#lib/claude/page.ts';
import { assetUrl, checkWork, CoreError, tidyWork, type OnWork, type Work } from '#lib/ipc.ts';
import { measured } from './measure.ts';
import { answerArea, type Part, type QuestionObject } from './question.ts';

/** Longest side of a picture. Claude shrinks anything larger. */
const MAX_SIDE = 1500;

/** What Claude is doing to a question, or why it couldn't. Kept while the question is off screen. */
export const working = new SvelteMap<string, { job: Job; busy: boolean; problem: CoreError | null }>();
type Job = 'check' | 'tidy';

type Found = [id: string, object: PageObject][];

/** Handwriting and pictures in one answer space as a JPEG in base64, or null if there are none. */
async function picture(controller: PageController, q: QuestionObject, part: number, work: Found): Promise<string | null> {
	const drawn = work.filter(([, o]) => o.t === 'ink' || o.t === 'image');
	if (drawn.length === 0) return null;
	const boxes = work.map(([id]) => controller.scene.bounds(id)!);
	const area = grow(union([answerArea(q, part), ...boxes])!, 8);
	const k = Math.min(2, MAX_SIDE / Math.max(area.w, area.h));
	const canvas = document.createElement('canvas');
	canvas.width = Math.ceil(area.w * k);
	canvas.height = Math.ceil(area.h * k);
	const context = canvas.getContext('2d')!;
	context.fillStyle = '#fff';
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.setTransform(k, 0, 0, k, -area.x * k, -area.y * k);
	// Ink lies on top of pictures, and highlighter under every other ink, as on the page.
	const layer = (o: PageObject) => (o.t === 'image' ? 0 : o.t === 'ink' && o.tool === 'highlighter' ? 1 : 2);
	drawn.sort(([, a], [, b]) => layer(a) - layer(b) || a.z - b.z);
	for (const [, object] of drawn) {
		if (object.t === 'ink') {
			fillInk(context, inkLayers(object), object.color, object.grain ? object : null);
		} else if (object.t === 'image') {
			const image = new Image();
			image.crossOrigin = 'anonymous';
			image.src = assetUrl(object.asset);
			// A picture that can't be loaded can't be scored, and must not stop the rest.
			if (!(await image.decode().then(() => true, () => false))) continue;
			const { x, y, w, h } = object.crop ?? WHOLE;
			const [iw, ih] = [image.naturalWidth, image.naturalHeight];
			context.globalAlpha = 1;
			context.drawImage(image, x * iw, y * ih, w * iw, h * ih, object.x, object.y, object.w, object.h);
		}
	}
	return canvas.toDataURL('image/jpeg', 0.85).split(',')[1]!;
}

const typed = (work: Found) =>
	work
		.map(([, object]) => object)
		.filter((o) => o.t === 'text')
		.sort((a, b) => a.y - b.y || a.x - b.x)
		.map((o) => plainText(o.body))
		.filter(Boolean)
		.join('\n');

/** Has Claude look at the work on a question, then changes each part by what it found. */
async function run<T>(
	job: Job,
	controller: PageController,
	id: string,
	ask: (request: OnWork) => Promise<{ parts: T[] }>,
	change: (part: Part, found: T, key: string) => Part
): Promise<boolean> {
	const { scene, page } = controller;
	const q = scene.get(id);
	if (q?.t !== 'question' || working.get(id)?.busy) return false;
	const keys = controller.workKeys(q);
	if (keys.every((key) => !key)) {
		const problem = new CoreError('empty', 'Write your work in the boxes first, by hand or typed.');
		working.set(id, { job, busy: false, problem });
		return false;
	}
	working.set(id, { job, busy: true, problem: null });
	try {
		const answers: Work['answers'] = [];
		const images: string[] = [];
		for (const i of q.parts.keys()) {
			const work = controller.workIn(q, i);
			const image = await picture(controller, q, i, work);
			if (image) images.push(image);
			answers.push({ text: typed(work), picture: !!image });
		}
		const { parts } = await ask({
			page_id: page.id,
			title: `Question ${q.number}`,
			items: [],
			images,
			existing: [],
			month_start: monthStart(),
			tier: 'hard',
			work: { number: q.number, exam: q.exam, question: q, answers }
		});
		const changed = (now: QuestionObject): QuestionObject => ({
			...now,
			parts: now.parts.map((part, i) => change(part, parts[i]!, keys[i]!))
		});
		const { heights } = await measured(changed(q));
		const roomy = (part: Part, i: number) => ({
			...part,
			space: part.tidy ? Math.max(part.space, (heights[`tidy${i}`] ?? 0) + 2) : part.space
		});
		// Someone may have gone on writing meanwhile, so this starts from the question as it is now.
		controller.changeQuestion(id, (now) => {
			const { parts, ...rest } = changed(now);
			return { ...rest, parts: parts.map(roomy), heights: { ...heights, ...firstOf(now) } };
		});
		working.delete(id);
		return true;
	} catch (e) {
		working.set(id, { job, busy: false, problem: e as CoreError });
		return false;
	}
}

/** What the question itself says keeps the room it got when it was laid out. */
const firstOf = ({ heights }: QuestionObject) =>
	Object.fromEntries(Object.entries(heights).filter(([key]) => /^(stem|prompt|choices|why)/.test(key)));

/** Scores the work and writes the feedback under each part. */
export const check = (controller: PageController, id: string) =>
	controller.page.hold(
		run('check', controller, id, checkWork, (part, marks, of) => ({ ...part, marks: { ...marks, of } }))
	);

/** Makes a clean copy of the work and shows it. The work itself stays as it is, one press away. */
export const tidy = (controller: PageController, id: string) =>
	controller.page.hold(
		run('tidy', controller, id, tidyWork, (part, copy, of) => ({
			...part,
			tidy: copy.text ? { ...copy, of } : undefined
		})).then((done) => {
			if (done) controller.showEdited(id, true);
		})
	);
