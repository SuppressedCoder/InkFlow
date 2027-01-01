import { canReadStrokes } from '#lib/ipc.ts';

/** Whether this computer reads handwriting without Claude. Asked once, as it stays the same. */
class OwnReader {
	on = $state(false);
	private asked = false;

	ask(): void {
		if (this.asked) return;
		this.asked = true;
		canReadStrokes().then(
			(can) => (this.on = can === true),
			// Without it, Claude can still read.
			(e: unknown) => console.warn(e)
		);
	}
}
export const ownReader = new OwnReader();
