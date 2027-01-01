/**
 * The Ink API of Chromium, which TypeScript doesn't know. Windows 11 itself draws the line on
 * from the last point the app has drawn to where the pen is now, without waiting for the app.
 * https://developer.mozilla.org/en-US/docs/Web/API/Ink_API
 */
interface Presenter {
	updateInkTrailStartPoint(event: PointerEvent, style: { color: string; diameter: number }): void;
}
type WithInk = Navigator & {
	ink?: { requestPresenter(options: { presentationArea: Element }): Promise<Presenter> };
};

export class InkTrail {
	private presenter: Presenter | null = null;

	/** `area` is what gets the pen's events. */
	constructor(area: Element) {
		const { ink } = navigator as WithInk;
		ink?.requestPresenter({ presentationArea: area }).then(
			(presenter) => (this.presenter = presenter),
			() => {}
		);
	}

	get works(): boolean {
		return !!this.presenter;
	}

	/** Lets the line go on from the point of this event, until the next frame. */
	from(event: PointerEvent, color: string, diameter: number): void {
		if (!this.presenter || !event.isTrusted || !(diameter > 0)) return;
		try {
			this.presenter.updateInkTrailStartPoint(event, { color, diameter });
		} catch {
			// The line is drawn without it too, only a little later.
			this.presenter = null;
		}
	}
}
