import type { PageController } from '#lib/canvas/controller.svelte.ts';
import {
	askClaude,
	call,
	CoreError,
	stopClaude,
	type Ask,
	type ChatMessage
} from '#lib/ipc.ts';
import { pageForClaude } from './page.ts';

export const MODEL_NAMES: Record<string, string> = {
	'claude-haiku-5-5': 'Haiku',
	'claude-sonnet-5-6': 'Sonnet',
	'claude-opus-5-6': 'Opus'
};
export const BEST_MODEL = 'claude-opus-5-6';

/** The conversation about one page. It lives on while the person looks at other pages. */
export class PageChat {
	messages = $state.raw<ChatMessage[]>([]);
	/** The answer being written, or null when Claude isn't answering. */
	writing = $state<{ text: string; model: string } | null>(null);
	error = $state.raw<CoreError | null>(null);
	draft = $state('');

	constructor(readonly pageId: string) {
		void this.load();
	}

	async load(fresh = false): Promise<void> {
		try {
			this.messages = (await call('chat_load', { page_id: this.pageId, fresh })).messages;
			this.error = null;
		} catch (e) {
			this.error = e as CoreError;
		}
	}

	async ask(
		question: string,
		title: string,
		controller: PageController,
		tier: Ask['tier'] = 'everyday'
	): Promise<void> {
		if (this.writing || !question.trim()) return;
		this.writing = { text: '', model: '' };
		this.error = null;
		this.draft = '';
		try {
			const ask: Ask = {
				page_id: this.pageId,
				title,
				question,
				tier,
				...(await pageForClaude(controller))
			};
			await askClaude(ask, (event) => {
				if (event.type === 'started') this.messages = [...this.messages, event.question];
				else if (event.type === 'model') this.writing = { text: '', model: event.model };
				else if (event.type === 'text' && this.writing) this.writing.text += event.text;
				else if (event.type === 'done') {
					this.messages = [...this.messages, event.answer];
					this.writing = null;
				}
			});
		} catch (e) {
			this.error = e instanceof CoreError ? e : new CoreError('ai', String(e));
			// Nothing was stored, so the question goes back where it can be sent again.
			if (this.messages.at(-1)?.role === 'user') this.messages = this.messages.slice(0, -1);
			this.draft ||= question;
		} finally {
			this.writing = null;
		}
	}

	stop(): void {
		void stopClaude(this.pageId);
	}
}

const chats = new Map<string, PageChat>();
export function chatFor(pageId: string): PageChat {
	let chat = chats.get(pageId);
	if (!chat) {
		chat = new PageChat(pageId);
		chats.set(pageId, chat);
	}
	return chat;
}
