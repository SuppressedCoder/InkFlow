import type { Point, Rect } from './geometry.ts';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

/** `x` and `y` are the page coordinates at the top-left corner of the view. */
export interface Camera {
	x: number;
	y: number;
	z: number;
}

export function toPage(camera: Camera, screen: Point): Point {
	return { x: camera.x + screen.x / camera.z, y: camera.y + screen.y / camera.z };
}

export function toScreen(camera: Camera, page: Point): Point {
	return { x: (page.x - camera.x) * camera.z, y: (page.y - camera.y) * camera.z };
}

export function viewRect(camera: Camera, width: number, height: number): Rect {
	return { x: camera.x, y: camera.y, w: width / camera.z, h: height / camera.z };
}

/** Where a click with the Zoom tool stops. */
const ZOOM_STOPS = [0.1, 0.125, 0.17, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8];

/** The next stop above or below this zoom. */
export function zoomStop(zoom: number, out: boolean): number {
	const next = out
		? ZOOM_STOPS.findLast((z) => z < zoom * 0.99)
		: ZOOM_STOPS.find((z) => z > zoom * 1.01);
	return next ?? (out ? MIN_ZOOM : MAX_ZOOM);
}

/** Zooms so that whatever is under `at` (in screen coordinates) stays there. */
export function zoomAt(camera: Camera, at: Point, zoom: number): Camera {
	const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
	const page = toPage(camera, at);
	return { x: page.x - at.x / z, y: page.y - at.y / z, z };
}

export function pan(camera: Camera, dx: number, dy: number): Camera {
	return { ...camera, x: camera.x - dx / camera.z, y: camera.y - dy / camera.z };
}
