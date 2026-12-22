import { refreshOpenPages } from './canvas/page-doc.ts';
import { syncSoon, syncStatus, watchSync, type SyncEvent, type SyncStatus } from './ipc.ts';
import { library } from './library.svelte.ts';
import { cards } from './study/cards.svelte.ts';
import { attempt } from './ui/toast.svelte.ts';

/** Sync between devices, which runs in Rust. This shows how it goes and what it brings. */
class Sync {
	/** Null in a build that can't sync. */
	status = $state.raw<SyncStatus | null>(null);

	async start(): Promise<void> {
		if (!(await syncStatus())) return;
		void watchSync((event) => this.receive(event)).catch(() => {
			// The development bridge stopped; there is nothing left to watch.
		});
		this.status = await syncStatus();
	}

	private receive(event: SyncEvent): void {
		if (event.type === 'status') {
			this.status = event;
			return;
		}
		if (event.tree) attempt(library.reload());
		if (event.study || event.tree) attempt(cards.reload());
		if (event.pages.length > 0) attempt(refreshOpenPages(event.pages));
	}

	/** Looks for changes now, such as when the person comes back to the window. */
	soon(): void {
		if (this.status?.email) void syncSoon().catch(() => {});
	}
}

export const sync = new Sync();
