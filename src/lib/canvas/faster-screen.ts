import { fasterScreen } from '#lib/ipc.ts';

/** The screen stays fast for this long after the pen was last near it, in milliseconds. */
const REST = 3000;

let lastNear = 0;
let watching = false;
let taken = false;

/**
 * Call this for every event of a pen. Screens that change their speed show 60 pictures a second
 * to save power, and twice as many only while an app asks for it. The line follows the pen
 * more closely then.
 */
export function penIsNear(): void {
	lastNear = performance.now();
	if (watching) return;
	watching = true;
	void fasterScreen(true).then((done) => (taken = done));
	const check = () => {
		const left = lastNear + REST - performance.now();
		if (left > 0) return void setTimeout(check, left);
		watching = false;
		taken = false;
		void fasterScreen(false);
	};
	setTimeout(check, REST);
}

/** Whether the system has been asked for a faster screen and took it. */
export const screenIsFaster = (): boolean => taken;
