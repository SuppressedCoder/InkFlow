/** An equation inside a text, with its dollar signs or brackets. */
export interface Equation {
	from: number;
	to: number;
	tex: string;
	display: boolean;
}

const EQUATION =
	/\$\$((?:\\[^]|[^$\\])+?)\$\$|(?<![\p{L}\p{N}\\$])\$(?![\s$])((?:\\[^\n]|[^$\\\n])+?)(?<!\s)\$(?![\p{L}\p{N}$])|\\\(([^\n]+?)\\\)|\\\[([^]+?)\\\]/gu;

/** Such as "5, or maybe 10" between the dollar signs of two prices. */
const PRICE = /^\d[\d.,]*[\s,;]+(?:\p{L}+\s+)*\p{L}{2,}[^\\^_=]*$/u;

/** Every equation in a text: $...$ and \(...\) in a line, $$...$$ and \[...\] on their own. */
export function findEquations(text: string): Equation[] {
	const found: Equation[] = [];
	EQUATION.lastIndex = 0;
	for (let m = EQUATION.exec(text); m; m = EQUATION.exec(text)) {
		const tex = (m[1] ?? m[2] ?? m[3] ?? m[4])!.trim();
		if (!tex || (m[2] !== undefined && PRICE.test(tex))) {
			EQUATION.lastIndex = m.index + 1;
			continue;
		}
		const display = m[1] !== undefined || m[4] !== undefined;
		found.push({ from: m.index, to: m.index + m[0].length, tex, display });
	}
	return found;
}

/** A text cut into words and equations. */
export function splitEquations(text: string): (string | Equation)[] {
	const parts: (string | Equation)[] = [];
	let at = 0;
	for (const equation of findEquations(text)) {
		if (equation.from > at) parts.push(text.slice(at, equation.from));
		parts.push(equation);
		at = equation.to;
	}
	if (at < text.length) parts.push(text.slice(at));
	return parts;
}
