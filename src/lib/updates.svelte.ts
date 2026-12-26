import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { saveOpenPages } from './canvas/page-doc.ts';
import { desktop, fetchUpdate, installUpdate, updatesOn } from './ipc.ts';
import { attempt, toasts } from './ui/toast.svelte.ts';

const FIRST_CHECK_MS = 15_000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** Keeps the desktop app on the newest version without interrupting anyone. */
class Updates {
	/** The running version, or null in a browser. */
	version = $state<string | null>(null);
	/** Whether this build updates itself. */
	on = $state(false);
	/** The version that a restart would install. */
	ready = $state<string | null>(null);
	checking = $state(false);

	async start(): Promise<void> {
		if (!desktop) return;
		this.version = await getVersion();
		this.on = await updatesOn();
		if (!this.on) return;
		// Being offline is normal, so checks nobody asked for fail quietly.
		const quietly = () => void this.check().catch(() => {});
		setTimeout(quietly, FIRST_CHECK_MS);
		setInterval(quietly, CHECK_EVERY_MS);
	}

	async check(): Promise<void> {
		if (this.checking) return;
		this.checking = true;
		try {
			const found = await fetchUpdate();
			if (found && found !== this.ready) {
				toasts.show(`InkFlow ${found} is ready.`, {
					action: { label: 'Restart to update', run: () => attempt(this.restart()) }
				});
			}
			this.ready = found;
		} finally {
			this.checking = false;
		}
	}

	async restart(): Promise<void> {
		if (!(await saveOpenPages())) {
			throw new Error('InkFlow will update once your latest changes are saved.');
		}
		try {
			await installUpdate();
		} catch (e) {
			this.ready = null;
			throw e;
		}
	}
}

export const updates = new Updates();

/**
 * Saves the last strokes before the window closes. If they can't be saved, the window
 * stays open once so the message about it can be read.
 */
export async function saveBeforeClosing(): Promise<void> {
	if (!desktop) return;
	let warned = false;
	await getCurrentWindow().onCloseRequested(async (event) => {
		const late = new Promise<boolean>((done) => setTimeout(() => done(false), 3000));
		const saved = await Promise.race([saveOpenPages(), late]);
		if (saved || warned) return;
		warned = true;
		event.preventDefault();
		toasts.show('Your latest changes aren’t saved. Close InkFlow again to leave without them.', {
			kind: 'error',
			sticky: true
		});
	});
}
