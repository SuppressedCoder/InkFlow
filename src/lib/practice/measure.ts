import { flushSync, mount, unmount } from 'svelte';
import Question from './Question.svelte';
import { heightOf, type QuestionObject } from './question.ts';

const FONTS = ['17px "Source Serif 4 Variable"', '17px KaTeX_Main', 'italic 17px KaTeX_Math', '17px "Inter Variable"'];

/** Lays a question out where nobody sees it, and notes how tall each text is. */
export async function measured(question: QuestionObject): Promise<QuestionObject> {
	// Text set in a stand-in font would wrap at other places.
	await Promise.all(FONTS.map((font) => document.fonts.load(font).catch(() => [])));
	const host = document.createElement('div');
	host.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;width:${question.w}px`;
	host.inert = true;
	document.body.append(host);
	const view = mount(Question, { target: host, props: { object: { ...question, heights: {} } } });
	flushSync();
	const heights: Record<string, number> = {};
	for (const block of host.querySelectorAll<HTMLElement>('[data-block]')) {
		heights[block.dataset.block!] = Math.ceil(block.getBoundingClientRect().height);
	}
	void unmount(view);
	host.remove();
	const done = { ...question, heights };
	return { ...done, h: heightOf(done) };
}
