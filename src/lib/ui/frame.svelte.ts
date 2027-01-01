/** What the page has to know about the window around it. */
export const frame = $state({
	/** Whether there is only room for the page, with the tools below it and buttons along the top. */
	phone: false,
	/** How tall the page and the tools above it are together. */
	height: 0
});

/** Below this width, the window is laid out as on a phone. */
export const PHONE = 560;
