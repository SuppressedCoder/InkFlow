/**
 * Keeps the app in the room that an on-screen keyboard leaves. Android shrinks the page
 * itself. Safari covers it instead and scrolls it away, so there the app shrinks here.
 */
export function makeRoomForKeyboard(): () => void {
	const view = window.visualViewport;
	if (!view) return () => {};
	const root = document.documentElement;
	const fit = () => {
		// While someone magnifies the page, its size says nothing about a keyboard.
		const covered = view.scale < 1.01 && innerHeight - view.height > 80;
		if (covered) {
			root.style.setProperty('--free-height', `${view.height}px`);
			window.scrollTo(0, 0);
		} else root.style.removeProperty('--free-height');
	};
	view.addEventListener('resize', fit);
	view.addEventListener('scroll', fit);
	return () => {
		view.removeEventListener('resize', fit);
		view.removeEventListener('scroll', fit);
		root.style.removeProperty('--free-height');
	};
}
