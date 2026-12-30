import type { PageController } from '#lib/canvas/controller.svelte.ts';
import { fitOnSheet } from '#lib/canvas/paper.ts';
import type { ExamSet } from '#lib/ipc.ts';
import { measured } from './measure.ts';
import { FIRST_SPACE, WIDTH, type QuestionObject } from './question.ts';

/** Leaves room for the page title. */
const FIRST_Y = 96;
/** Lines the text up with the page title. */
const LEFT = -20;
const GAP = 48;

/** Puts questions below everything on the page, as one step to undo, and shows the first. */
export async function placeQuestions(controller: PageController, set: ExamSet, exam: string): Promise<void> {
	const laid: QuestionObject[] = [];
	for (const question of set.questions) {
		laid.push(
			await measured({
				...question,
				t: 'question', z: 0, x: LEFT, y: 0, w: WIDTH, h: 0,
				number: 0,
				exam,
				parts: question.parts.map((part) => ({ ...part, space: FIRST_SPACE })),
				picked: '',
				shown: false,
				heights: {}
			})
		);
	}
	const { page, scene } = controller;
	const before = [...scene.all()].map(([, o]) => (o.t === 'question' ? o.number : 0));
	let number = Math.max(0, ...before);
	const { extent } = scene;
	let y = extent ? Math.max(FIRST_Y, extent.y + extent.h + GAP) : FIRST_Y;
	const ids = page.step(() =>
		laid.map((question) => {
			y = fitOnSheet(controller.paper, y, question.h);
			const id = page.add({ ...question, z: page.nextZ(), y, number: ++number });
			y += question.h + GAP;
			return id;
		})
	);
	if (ids[0]) controller.reveal(ids[0]);
}
