import { PageController } from './canvas/controller.svelte.ts';
import { PageDoc } from './canvas/page-doc.ts';
import { storageFor } from './canvas/storage.ts';
import type { Page } from './ipc.ts';
import { library } from './library.svelte.ts';

type Study = typeof import('./study/Dashboard.svelte');

/** The study page in the place of the id of a page. */
export const STUDY = 'study';

/** What fills the window beside the sidebar. `problem` says why it can't be shown. */
type View = { id: string } & (
	| { is: 'page'; page: Page; controller: PageController }
	| { is: 'study'; Dashboard: Study['default']; first: Awaited<ReturnType<Study['read']>> }
	| { is: 'problem'; page: Page | null; problem: string }
);

async function read(id: string): Promise<View> {
	const page = library.getPage(id) ?? null;
	try {
		if (page) {
			const doc = await PageDoc.open(storageFor(id));
			return { id, is: 'page', page, controller: new PageController(doc, id) };
		}
		const { default: Dashboard, read } = await import('./study/Dashboard.svelte');
		return { id, is: 'study', Dashboard, first: await read() };
	} catch (e) {
		return { id, is: 'problem', page, problem: (e as Error).message };
	}
}

/**
 * What is in front of the person. What they pick next takes its place once all of it can be
 * drawn, so that nothing empty shows between two pages.
 */
class Front {
	view = $state.raw<View | null>(null);
	private coming: { id: string | null; done: Promise<void> } = { id: null, done: Promise.resolve() };

	/** The page in front, with the name and the settings it has now. */
	page = $derived(
		this.view?.is === 'page' ? (library.getPage(this.view.id) ?? this.view.page) : null
	);

	/** What the tools, the shortcuts, and the windows at the side work on. */
	controller = $derived(this.view?.is === 'page' ? this.view.controller : null);

	/** Brings a page or the study page to the front. */
	show(id: string | null): Promise<void> {
		if (id === this.coming.id) return this.coming.done;
		const coming = { id, done: Promise.resolve() };
		this.coming = coming;
		// Someone can come back to a page before the next one took its place.
		if (!id) this.view = null;
		else if (id !== this.view?.id) {
			coming.done = read(id).then((view) => {
				if (this.coming === coming) this.view = view;
				else if (view.is === 'page') void view.controller.page.close();
			});
		}
		return coming.done;
	}
}

export const front = new Front();
