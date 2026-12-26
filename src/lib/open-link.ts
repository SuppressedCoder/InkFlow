import { desktop } from './ipc.ts';

/** Opens a web address in the person's own browser. */
export async function openLink(href: string): Promise<void> {
	if (!/^(https?|mailto):/i.test(href)) return;
	if (desktop) {
		const { openUrl } = await import('@tauri-apps/plugin-opener');
		await openUrl(href);
		return;
	}
	const link = document.createElement('a');
	Object.assign(link, { href, target: '_blank', rel: 'noopener' });
	link.click();
}
