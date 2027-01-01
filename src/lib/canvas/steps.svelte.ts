/** What something that is still open was like before each change, so that changes can be taken back. */
export class Steps<T> {
	private kept: { past: T[]; future: T[] };

	constructor(past: T[] = []) {
		this.kept = $state.raw({ past, future: [] });
	}

	get canRedo(): boolean {
		return this.kept.future.length > 0;
	}

	/** Keeps how it was before a change. */
	add(before: T): void {
		this.kept = { past: [...this.kept.past, before], future: [] };
	}

	/** What `now` was like one step before, or null when there is nothing to take back. */
	back(now: T): T | null {
		const { past, future } = this.kept;
		if (past.length === 0) return null;
		this.kept = { past: past.slice(0, -1), future: [...future, now] };
		return past.at(-1)!;
	}

	/** What `now` was like before the last step back, or null when there was none. */
	forward(now: T): T | null {
		const { past, future } = this.kept;
		if (future.length === 0) return null;
		this.kept = { past: [...past, now], future: future.slice(0, -1) };
		return future.at(-1)!;
	}

	/** Returns a function that forgets what happens from now on. */
	hold(): () => void {
		const { kept } = this;
		return () => (this.kept = kept);
	}

	/** The same steps back for something else that was made from this. */
	as<U>(make: (then: T) => U): Steps<U> {
		return new Steps(this.kept.past.map(make));
	}
}
