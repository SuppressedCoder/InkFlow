import { saveOpenPages } from '#lib/canvas/page-doc.ts';
import { toasts } from '#lib/ui/toast.svelte.ts';

/** What Chrome, Edge, and Android browsers offer when a web app can be installed. */
interface InstallPrompt extends Event {
	prompt(): Promise<unknown>;
}

const CHECK_EVERY_MS = 60 * 60 * 1000;

/** The web app as something to install and to open without a connection. */
class Install {
	private offer = $state.raw<InstallPrompt | null>(null);
	/** Whether the browser promised not to clear the notes when it runs out of room. */
	kept = $state(false);
	readonly installed =
		matchMedia('(display-mode: standalone)').matches || !!(navigator as { standalone?: boolean }).standalone;
	/** iPhones and iPads. Those that ask for desktop pages say they are a Mac with a touch screen. */
	readonly apple =
		/iPhone|iPad/.test(navigator.userAgent) ||
		(navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

	get offered(): boolean {
		return this.offer !== null;
	}

	start(): void {
		addEventListener('beforeinstallprompt', (e) => {
			e.preventDefault();
			this.offer = e as InstallPrompt;
		});
		addEventListener('appinstalled', () => (this.offer = null));
		void navigator.storage?.persisted?.().then((kept) => (this.kept = kept));
		void this.keepFiles().catch((e: unknown) => console.error(e));
	}

	async install(): Promise<void> {
		await this.offer?.prompt();
		this.offer = null;
	}

	/** Asks the browser to keep the notes. Browsers decide by how much the app is used. */
	async keep(): Promise<void> {
		this.kept = (await navigator.storage?.persist?.()) ?? false;
	}

	/** Stores the app for use without a connection, and offers new versions. */
	private async keepFiles(): Promise<void> {
		if (!navigator.serviceWorker) return;
		const updating = !!navigator.serviceWorker.controller;
		const worker = await navigator.serviceWorker.register('/sw.js');
		const offer = (next: ServiceWorker) =>
			toasts.show('A new version of InkFlow is ready.', {
				sticky: true,
				action: {
					label: 'Update',
					run: () => {
						navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
						void saveOpenPages().then(() => next.postMessage('take over'));
					}
				}
			});
		if (worker.waiting && updating) offer(worker.waiting);
		worker.addEventListener('updatefound', () => {
			const next = worker.installing;
			next?.addEventListener('statechange', () => {
				if (next.state === 'installed' && navigator.serviceWorker.controller) offer(next);
			});
		});
		setInterval(() => void worker.update().catch(() => {}), CHECK_EVERY_MS);
	}
}

export const install = new Install();
