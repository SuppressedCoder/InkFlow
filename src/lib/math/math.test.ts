import katex from 'katex';
import { describe, expect, test } from 'vitest';
import { findEquations } from './equations.ts';
import { findTypedMath, isFinished, toLatex, typeset } from './typed.ts';

describe('equations in a text', () => {
	test.each([
		['so $x^2$ and \\(y\\)', ['x^2', 'y']],
		['$$\\frac{1}{2}$$ or \\[a\n+ b\\]', ['\\frac{1}{2}', 'a\n+ b']],
		['It costs $5 today and $x$ later', ['x']],
		['between $5 and $10', []],
		['$5, or maybe 10$ more', []],
		['US$5 and a\\$b$', []],
		['$20 + 5 = 25$', ['20 + 5 = 25']],
		['an open $x and nothing', []]
	])('%s', (text, tex) => {
		expect(findEquations(text).map((e) => e.tex)).toEqual(tex);
	});
});

describe('typed math becomes LaTeX', () => {
	test.each([
		['y = x^2 - 3', '$y = x^{2} - 3$'],
		['The area is A = pi*r^2.', 'The area is $A = \\pi \\cdot r^{2}$.'],
		['x = (-b +- sqrt(b^2 - 4ac))/(2a)', '$x = \\frac{-b \\pm \\sqrt{b^{2} - 4ac}}{2a}$'],
		['E = mc^2 is famous', '$E = mc^{2}$ is famous'],
		['F = ma', '$F = ma$'],
		['dy/dx = 2x', '$\\frac{dy}{dx} = 2x$'],
		['x^10 and x^(n+1) and x^-1', '$x^{10}$ and $x^{n + 1}$ and $x^{-1}$'],
		['v_0 and T_max', '$v_{0}$ and $T_{\\text{max}}$'],
		['f(x) = 2x sin(x)', '$f(x) = 2x\\sin(x)$'],
		["f'(x) = 3x²", "$f'(x) = 3x^{2}$"],
		['x^2 is a curve', '$x^{2}$ is a curve'],
		['a x^2 term', 'a $x^{2}$ term'],
		['x^2 - a parabola', '$x^{2}$ - a parabola'],
		['x >= 5, y != 0', '$x \\ge 5$, $y \\ne 0$'],
		['use \\frac{1}{2} here', 'use $\\frac{1}{2}$ here'],
		['y = 1/2x', '$y = 1/2x$'],
		['2 + 2 = 4', '$2 + 2 = 4$'],
		['5cm^2', '$5\\,\\mathrm{cm}^{2}$'],
		['(x + 1)(x - 2) = 0', '$(x + 1)(x - 2) = 0$'],
		['a^2 + b^2 = c^2', '$a^{2} + b^{2} = c^{2}$'],
		['sin^2(x) + cos^2(x) = 1', '$\\sin^{2}(x) + \\cos^{2}(x) = 1$'],
		['theta = pi/4', '$\\theta = \\frac{\\pi}{4}$']
	])('%s', (typed, stored) => {
		expect(typeset(typed)).toBe(stored);
		for (const { tex } of findEquations(stored)) {
			expect(() => katex.renderToString(tex, { throwOnError: true })).not.toThrow();
		}
	});

	test.each([
		'I need a(n) apple and/or 1/2 of the pie, 24/7.',
		'Open C:/a/b_c or v_2.pdf, my_file and https://x.com/a^2',
		'mitosis -> two cells; the x-axis; vitamin C; 5 - 10 people',
		'Type = A, Q = question, A+ = great, key=value',
		'On 12/22 we go at 5:30 - a guess. Is it so? He is me!',
		'It costs $5 or $10 = a lot',
		'$x^2 + y = 3',
		'see `code` e.g. this, i.e. that',
		'^_^ and 2^nd'
	])('leaves %s', (text) => expect(typeset(text)).toBe(text));

	test('what is already LaTeX stays', () => {
		for (const text of ['$x^2$ and $$y = x^2$$', '\\(x^2\\)']) expect(typeset(text)).toBe(text);
		expect(typeset(typeset('y = x^2 - 3 for x > 0'))).toBe('$y = x^{2} - 3$ for $x > 0$');
	});

	test('waits until the equation is over', () => {
		const done = (text: string) => {
			const [math] = findTypedMath(text);
			return !!math && isFinished(text, math, text.length);
		};
		for (const text of ['x^2', 'x^2 ', 'x^2 - ', 'x^2 - (a ', 'x^2 - sin ', 'x^2 s', 'x^2.']) {
			expect(done(text), text).toBe(false);
		}
		for (const text of ['x^2 is ', 'x^2, ', 'x^2 - 3 when ', 'x^2 - the ', 'x^2. ']) {
			expect(done(text), text).toBe(true);
		}
	});

	test('one marked piece becomes one equation', () => {
		expect(toLatex('1/2')).toBe('\\frac{1}{2}');
		expect(toLatex('\\int_0^1 x dx')).toBe('\\int_0^1 x dx');
	});
});
