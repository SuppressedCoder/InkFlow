function parse(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]): number {
	const linear = (v: number) => {
		const c = v / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

const cache = new Map<string, string>();

/**
 * Ink keeps its chosen color in the file. On a dark page, blacks and grays flip to
 * light grays, and colors too dark to read are lightened just far enough.
 */
export function inkOnDark(hex: string): string {
	const known = cache.get(hex);
	if (known) return known;
	const rgb = parse(hex);
	const average = (rgb[0] + rgb[1] + rgb[2]) / 3;
	const gray = Math.max(...rgb) - Math.min(...rgb) < 40;
	let out = rgb;
	if (gray && average < 128) {
		out = rgb.map((v) => Math.round(v + 266 - 2 * average)) as [number, number, number];
	}
	// Page #14171e has a luminance of about 0.008; 0.24 gives a contrast of 5 to 1.
	for (let mix = 0.05; luminance(out) < 0.24 && mix < 1; mix += 0.05) {
		out = rgb.map((v) => Math.round(v + (238 - v) * mix)) as [number, number, number];
	}
	out = out.map((v) => Math.max(0, Math.min(255, v))) as [number, number, number];
	const result = `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
	cache.set(hex, result);
	return result;
}
