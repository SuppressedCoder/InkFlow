/** A tab that the browser has put to sleep can't answer. */
const PATIENCE_MS = 4000;
const NAME = 'inkflow-library';

/**
 * Lets one tab at a time have the notes. Each tab holds the whole library in memory, so
 * two of them would overwrite what the other one saved.
 */
class Tab {
	/** Whether another tab has the notes now. */
	elsewhere = $state(false);

	/**
	 * Waits until the notes belong to this tab. The tab that had them saves them first.
	 * `leave` does that here, once another tab asks.
	 */
	take(leave: () => Promise<void>): Promise<void> {
		const channel = new BroadcastChannel(NAME);
		const waiting = new AbortController();
		return new Promise((ready) => {
			const own = (options: LockOptions) =>
				void navigator.locks.request(NAME, options, hold).catch(() => {
					// Another tab didn't wait for this one.
					if (!options.signal?.aborted) this.elsewhere = true;
				});
			const asleep = setTimeout(() => {
				waiting.abort();
				own({ steal: true });
			}, PATIENCE_MS);
			const hold = () => {
				clearTimeout(asleep);
				ready();
				return new Promise<void>((letGo) => {
					channel.onmessage = async () => {
						channel.onmessage = null;
						await leave().catch((e: unknown) => console.error(e));
						this.elsewhere = true;
						letGo();
					};
				});
			};
			channel.postMessage('hand over');
			own({ signal: waiting.signal });
		});
	}
}

export const tab = new Tab();
