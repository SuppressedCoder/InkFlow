/**
 * Finds math typed the way people type it, such as y = x^2 - 3, and writes it as LaTeX.
 * It would rather miss an equation than change a sentence, so letters and numbers alone
 * never count: there has to be a power, a root, an index, a function, or an equation.
 */
import { findEquations } from './equations.ts';

export interface TypedMath {
	from: number;
	to: number;
	tex: string;
}

const words = (list: string) => new Set(list.split(' '));

const FUNCTIONS = words('sin cos tan sec csc cot arcsin arccos arctan sinh cosh tanh log ln exp det gcd');
const GREEK = words(
	'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau phi chi psi omega ' +
		'Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega'
);
const UNITS = words('cm mm km nm kg mg ml mL dL Hz kHz kJ kW kPa Pa mol');
/** Two letters are a product, as in mx + b, unless they are a word. */
const SHORT_WORDS = words(
	'ah am an as at be by do eg eh go ha he hi ie if in is it me my no of oh ok on or ox so to uh um up us vs we ya yo st nd rd th'
);
const SYMBOLS: Record<string, string> = {
	'∞': '\\infty', α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon', θ: '\\theta',
	λ: '\\lambda', μ: '\\mu', π: '\\pi', ρ: '\\rho', σ: '\\sigma', τ: '\\tau', φ: '\\varphi', ω: '\\omega',
	Δ: '\\Delta', Σ: '\\Sigma', Ω: '\\Omega'
};
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';

const RELATIONS: [string, string][] = [
	['<=', '\\le'], ['>=', '\\ge'], ['!=', '\\ne'], ['~=', '\\approx'], ['≤', '\\le'], ['≥', '\\ge'],
	['≠', '\\ne'], ['≈', '\\approx'], ['=', '='], ['<', '<'], ['>', '>']
];
const SUMS: [string, string][] = [
	['+-', '\\pm'], ['±', '\\pm'], ['+', '+'], ['-', '-'], ['−', '-'], ['*', '\\cdot'], ['·', '\\cdot'], ['×', '\\times']
];

/** One factor. `inner` is what a pair of brackets holds, for places that need no brackets. */
interface Piece {
	tex: string;
	inner?: string;
	number?: boolean;
}

class Reader {
	at: number;
	/** Something that is only ever written in math. */
	sure = false;
	private letter = false;
	private sum = false;
	private relation = false;

	constructor(
		private text: string,
		from: number
	) {
		this.at = from;
	}

	get isMath(): boolean {
		return this.sure || (this.relation && (this.letter || this.sum));
	}

	private match(pattern: RegExp): string | null {
		pattern.lastIndex = this.at;
		const found = pattern.exec(this.text);
		if (!found) return null;
		this.at += found[0].length;
		return found[0];
	}

	/** Runs a rule, and goes back to where it began if the rule finds nothing. */
	private attempt<T>(rule: () => T | null): T | null {
		const { at, sure, letter, sum, relation } = this;
		const found = rule();
		if (found === null) Object.assign(this, { at, sure, letter, sum, relation });
		return found;
	}

	private symbol(list: [string, string][]): string | null {
		for (const [typed, tex] of list) {
			if (!this.text.startsWith(typed, this.at)) continue;
			this.at += typed.length;
			return tex;
		}
		return null;
	}

	expression(): string | null {
		const sign = this.match(/[-−]/y) ? '-' : '';
		const first = this.term();
		if (first === null) return null;
		let tex = sign + first;
		for (;;) {
			const next = this.attempt(() => {
				const spaced = !!this.match(/ +/y);
				const relation = this.symbol(RELATIONS);
				const operator = relation ?? this.symbol(SUMS);
				if (operator === null) return null;
				if (relation) this.relation = true;
				else this.sum = true;
				const after = !!this.match(/ +/y);
				// "x -3" and "x^2 -the" are not differences, but "x-3" and "x - 3" are.
				if (!relation && spaced !== after) return null;
				// In "x^2 - a curve", the letter is a word.
				if (operator === '-' && spaced && /^[aAI] \p{L}{2}/u.test(this.text.slice(this.at))) return null;
				const minus = this.match(/[-−]/y) ? '-' : '';
				const right = this.term();
				return right === null ? null : ` ${operator} ${minus}${right}`;
			});
			if (next === null) return tex;
			tex += next;
		}
	}

	/** Factors written side by side, and one fraction bar between two groups of them. */
	private term(): string | null {
		const top = this.product();
		if (!top) return null;
		let { tex } = top;
		let count = top.count;
		let inner = top.inner;
		for (;;) {
			const next = this.attempt(() => {
				const spaced = !!this.match(/ +/y);
				if (!this.match(/[/÷]/y)) return null;
				if (!!this.match(/ +/y) !== spaced) return null;
				const bottom = this.product();
				if (!bottom) return null;
				this.sum = true;
				// 1/2x can be read in two ways, so it stays as it was typed.
				if (bottom.count > 1 && bottom.startsWithNumber) return `${tex}/${bottom.tex}`;
				return `\\frac{${count === 1 && inner ? inner : tex}}{${bottom.count === 1 && bottom.inner ? bottom.inner : bottom.tex}}`;
			});
			if (next === null) return tex;
			tex = next;
			count = 2;
			inner = undefined;
		}
	}

	private product(): { tex: string; count: number; inner?: string; startsWithNumber: boolean } | null {
		const first = this.power();
		if (!first) return null;
		let { tex } = first;
		let count = 1;
		for (;;) {
			const next = this.attempt(() => {
				// "2x cos(x)" is one product, but "x^2 a" is not.
				if (this.match(/ +/y) && !this.startsFunction()) return null;
				return this.power();
			});
			if (!next || (next.number && count > 0 && !/[)}]$/.test(tex))) return { tex, count, inner: first.inner, startsWithNumber: !!first.number };
			tex += /\\[a-zA-Z]+$/.test(tex) && /^[a-zA-Z]/.test(next.tex) ? ` ${next.tex}` : next.tex;
			count++;
		}
	}

	private startsFunction(): boolean {
		const word = /^[a-z]+(?=\()/.exec(this.text.slice(this.at, this.at + 12))?.[0];
		return !!word && (FUNCTIONS.has(word) || word === 'sqrt');
	}

	private power(): Piece | null {
		const base = this.factor();
		if (!base) return null;
		let { tex } = base;
		const plain = tex;
		if (/^[a-zA-Z]$|^\\[a-zA-Z]+$/.test(tex)) {
			const index = this.attempt(() => {
				if (!this.match(/_/y)) return null;
				const group = this.group();
				if (group) return group.inner!;
				const name = this.match(/\p{L}+|\d+/uy);
				return name && (/^\p{L}{2,}$/u.test(name) ? `\\text{${name}}` : name);
			});
			if (index !== null) {
				this.sure = true;
				tex += `_{${index}}`;
			}
			const primes = this.match(/['′]+(?=\s*[(=])/y);
			if (primes) tex += "'".repeat(primes.length);
		}
		const raised = this.match(new RegExp(`[${RAISED}]+|ⁿ`, 'y'));
		if (raised) {
			this.sure = true;
			tex += `^{${raised === 'ⁿ' ? 'n' : [...raised].map((c) => RAISED.indexOf(c)).join('')}}`;
		} else {
			const exponent = this.attempt(() => {
				if (!this.match(/\^/y)) return null;
				const minus = this.match(/[-−]/y) ? '-' : '';
				const group = this.group();
				if (group) return minus + group.inner!;
				const factor = this.factor();
				return factor && minus + factor.tex;
			});
			if (exponent !== null) {
				this.sure = true;
				tex += `^{${exponent}}`;
			}
		}
		if (this.match(/!(?=\s*[)/*+^]|\s+=)/y)) tex += '!';
		if (this.match(/%/y)) tex += '\\%';
		return tex === plain ? base : { tex, number: base.number };
	}

	/** (…) or {…} with an expression, or several with commas. */
	private group(): Piece | null {
		return this.attempt(() => {
			const open = this.match(/[({]/y);
			if (!open) return null;
			this.match(/ +/y);
			let inner = this.expression();
			if (inner === null) return null;
			while (this.match(/, */y)) {
				const next = this.expression();
				if (next === null) return null;
				inner += `, ${next}`;
			}
			this.match(/ +/y);
			if (!this.match(open === '(' ? /\)/y : /\}/y)) return null;
			const tall = inner.includes('\\frac');
			return { tex: tall ? `\\left(${inner}\\right)` : `(${inner})`, inner };
		});
	}

	private factor(): Piece | null {
		const number = this.match(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+/y);
		if (number) return { tex: number.replaceAll(',', '{,}'), number: true };
		if (this.text[this.at] === '(') return this.group();
		const symbol = SYMBOLS[this.text[this.at] ?? ''];
		if (symbol) {
			this.at++;
			this.letter = true;
			return { tex: symbol };
		}
		return this.attempt(() => this.command() ?? this.root() ?? this.word());
	}

	/** LaTeX typed without dollar signs, such as \frac{1}{2}. */
	private command(): Piece | null {
		const name = this.match(/\\[a-zA-Z]+/y);
		if (!name) return null;
		let tex = name;
		for (let open = this.text[this.at]; open === '{' || (open === '[' && name === '\\sqrt'); open = this.text[this.at]) {
			const close = open === '{' ? '}' : ']';
			let depth = 0;
			let end = this.at;
			do {
				if (this.text[end] === open) depth++;
				else if (this.text[end] === close) depth--;
				else if (this.text[end] === undefined) return null;
				end++;
			} while (depth > 0);
			tex += this.text.slice(this.at, end);
			this.at = end;
		}
		this.sure = true;
		return { tex };
	}

	private root(): Piece | null {
		const name = this.match(/sqrt(?=\()|cbrt(?=\()|√/y);
		if (!name) return null;
		const group = this.group();
		const under = group ? group.inner! : name === '√' ? this.factor()?.tex : undefined;
		if (under === undefined) return null;
		this.sure = true;
		return { tex: `\\sqrt${name === 'cbrt' ? '[3]' : ''}{${under}}` };
	}

	private word(): Piece | null {
		const name = this.match(/\p{L}+/uy);
		if (!name) return null;
		if (FUNCTIONS.has(name)) {
			const power = this.match(/\^\d/y);
			const raised = power ? `^{${power[1]}}` : '';
			const group = this.group();
			if (group) {
				this.sure = true;
				return { tex: `\\${name}${raised}${group.tex}` };
			}
			if (!this.match(/ /y)) return null;
			const argument = this.product();
			return argument && { tex: `\\${name}${raised} ${argument.tex}` };
		}
		if (UNITS.has(name)) return { tex: `\\,\\mathrm{${name}}` };
		if (GREEK.has(name)) {
			this.letter = true;
			return { tex: `\\${name}` };
		}
		if (!/^[a-zA-Z]{1,2}$/.test(name) || SHORT_WORDS.has(name.toLowerCase())) return null;
		this.letter = true;
		// Only the last letter takes a power or an index, as in mc^2.
		if (name.length === 2) {
			this.at--;
			return { tex: name[0]! };
		}
		return { tex: name };
	}
}

/** Every piece of typed math in a text, outside the equations it already has. */
export function findTypedMath(text: string): TypedMath[] {
	const taken = findEquations(text);
	const found: TypedMath[] = [];
	const starts = /(?<=^|[\s("“:])[\p{L}\p{N}\\(√∞.−-]/gu;
	for (let m = starts.exec(text); m; m = starts.exec(text)) {
		const from = m.index;
		const inside = taken.find((e) => from >= e.from && from < e.to);
		if (inside) {
			starts.lastIndex = inside.to;
			continue;
		}
		const reader = new Reader(text, from);
		const tex = reader.expression();
		const to = reader.at;
		// It has to end where a word would, and "v_2.pdf" has not ended at its dot.
		const ends = /^(?:$|\s|[.,;:?!)"”]+(?:$|\s|[)"”]))/.test(text.slice(to));
		if (tex === null || !ends || !reader.isMath || openDollar(text, from, taken)) continue;
		found.push({ from, to, tex });
		starts.lastIndex = to;
	}
	return found;
}

/** Whether an equation in dollar signs is still being typed around this place. */
function openDollar(text: string, at: number, taken: { from: number; to: number }[]): boolean {
	const start = Math.max(0, ...taken.filter((e) => e.to <= at).map((e) => e.to));
	return /(?<!\\)\$(?!\d)/.test(text.slice(start, at));
}

/** Whether nothing typed after `math` can still become part of it. */
export function isFinished(text: string, math: TypedMath, caret: number): boolean {
	const rest = text.slice(math.to, caret);
	if (/^[.,;:?!)]+\s/.test(rest)) return true;
	if (rest.split('(').length > rest.split(')').length) return false;
	const next = /^\S*\s+(?:[^\p{L}\s]+\s+)*(\S*\p{L}\S*)\s/u.exec(rest);
	return !!next && !FUNCTIONS.has(next[1]!);
}

/** A text with the math in it written as $LaTeX$. */
export function typeset(text: string): string {
	let out = '';
	let at = 0;
	for (const { from, to, tex } of findTypedMath(text)) {
		out += `${text.slice(at, from)}$${tex}$`;
		at = to;
	}
	return out + text.slice(at);
}

/** All of `text` as one equation. Anything that can't be read as typed math is kept as it is. */
export function toLatex(text: string): string {
	const reader = new Reader(text, 0);
	const tex = reader.expression();
	return tex !== null && reader.at === text.length ? tex : text;
}
