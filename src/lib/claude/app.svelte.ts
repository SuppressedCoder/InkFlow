import { call, connectClaudeApp, desktop, type Page } from '#lib/ipc.ts';

/** The Claude app on this computer, which can read the library once it is connected. */
class ClaudeApp {
	connected = $state(false);

	async load(): Promise<void> {
		this.connected = 'claude.connected_at' in (await call('settings_load', {}));
	}

	connect = connectClaudeApp;

	/** Starts a chat about a page there. The person can edit the question before sending it. */
	async ask(page: Page, question: string): Promise<void> {
		const title = page.title.trim() || 'Untitled page';
		const prompt = `Read my InkFlow page “${title}” (page_id ${page.id}). ${question}`;
		const link = `claude://claude.ai/new?q=${encodeURIComponent(prompt)}`;
		if (desktop) await (await import('@tauri-apps/plugin-opener')).openUrl(link);
		else window.open(link);
	}
}

export const claudeApp = new ClaudeApp();
