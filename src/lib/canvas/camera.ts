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

/** Whether two views look the same, give or take a rounding. */
export const isSameView = (a: Camera, b: Camera): boolean =>
	Math.abs(a.z / b.z - 1) < 0.001 && Math.hypot(a.x - b.x, a.y - b.y) * a.z < 0.5;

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

/**
 * A view on the way from one to another, where `t` goes from 0 to 1. While the zoom changes, one
 * point of the page keeps its place, as if someone pinched there.
 */
export function between(from: Camera, to: Camera, t: number): Camera {
	if (t >= 1) return to;
	const z = from.z * (to.z / from.z) ** t;
	const grown = 1 / from.z - 1 / to.z;
	// How much of the way is done. Without zooming, every part of it takes the same time.
	const done = Math.abs(to.z / from.z - 1) < 0.001 ? t : (1 / from.z - 1 / z) / grown;
	return { x: from.x + (to.x - from.x) * done, y: from.y + (to.y - from.y) * done, z };
}
