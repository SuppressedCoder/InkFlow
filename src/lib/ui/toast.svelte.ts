export interface Toast {
	id: number;
	text: string;
	kind: 'info' | 'error';
	action?: { label: string; run: () => void };
	/** Stays until dismissed, for work still going on. */
	sticky: boolean;
}

let next = 0;

class Toasts {
	list = $state<Toast[]>([]);

	show(text: string, options: Partial<Omit<Toast, 'id' | 'text'>> = {}): number {
		const toast: Toast = { id: ++next, text, kind: 'info', sticky: false, ...options };
		this.list = [...this.list.slice(-3), toast];
		if (!toast.sticky) setTimeout(() => this.dismiss(toast.id), toast.action ? 8000 : 5000);
		return toast.id;
	}

	update(id: number, text: string): void {
		const toast = this.list.find((t) => t.id === id);
		if (toast) toast.text = text;
	}

	dismiss(id: number): void {
		this.list = this.list.filter((t) => t.id !== id);
	}

	error(error: unknown): void {
		const text = error instanceof Error ? error.message : String(error);
		this.show(text, { kind: 'error' });
	}
}

export const toasts = new Toasts();

/** Runs something started by a click, reporting a failure instead of losing it. */
export function attempt(work: Promise<unknown>): void {
	work.catch((e) => toasts.error(e));
}
