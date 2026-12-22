/** Questions as Claude would return them. */
const none = { figure: '', missing: '', calculator: '', choices: [], answer: '', why: '', sourced: false, parts: [] };

export const CONE = {
	...none,
	kind: 'frq',
	stem: 'Water drains from a conical tank with height 12 feet and radius 4 feet. The depth $h$ of the water changes at the rate $\\frac{dh}{dt} = -\\frac{1}{4}\\sqrt{h}$ feet per minute, where $t$ is measured in minutes. At time $t = 0$ the depth is 9 feet.\n\n| $t$ (minutes) | 0 | 2 | 5 |\n| --- | --- | --- | --- |\n| $h(t)$ (feet) | 9 | 7.56 | 5.64 |',
	calculator: 'no',
	figure: '<svg viewBox="0 0 240 120"><path d="M40 10H200L120 110Z" fill="none" stroke="#000" stroke-width="2"/><text x="130" y="60">h</text></svg>',
	parts: [
		{
			label: 'a',
			prompt: 'Write an expression for the volume $V$ of the water in terms of $h$ only.',
			rubric: ['Uses $r = \\frac{h}{3}$', 'Correct expression'],
			solution: '$V = \\frac{\\pi}{27}h^3$'
		},
		{
			label: 'b',
			prompt: 'Find $\\frac{dV}{dt}$ at the moment when $h = 4$ feet. Show the work that leads to your answer, and indicate units of measure.',
			rubric: ['Chain rule', 'Answer with units'],
			solution: '$\\frac{dV}{dt} = \\frac{\\pi}{9}h^2\\frac{dh}{dt} = -\\frac{8\\pi}{9}$ cubic feet per minute'
		}
	]
};

export const LIMIT = {
	...none,
	kind: 'mcq',
	stem: 'What is $\\displaystyle\\lim_{x \\to 0} \\frac{\\sin 3x}{x}$ ?',
	choices: ['0', '$\\frac{1}{3}$', '3', 'The limit does not exist.'],
	answer: 'C',
	why: '$\\frac{\\sin 3x}{x} = 3 \\cdot \\frac{\\sin 3x}{3x}$, and the fraction goes to 1.'
};

export const reply = (...questions: object[]) => ({ text: [JSON.stringify({ questions, note: '' })] });

const points = (...earned: boolean[]) =>
	earned.map((e) => ({ earned: e, note: e ? 'The first line shows this.' : 'The last line leaves out $\\frac{dh}{dt}$.' }));

/** Feedback on `CONE`. */
export const MARKS = {
	parts: [
		{ points: points(true, true), comment: 'Clear setup.', unsure: '' },
		{ points: points(true, false), comment: 'You differentiated $h^3$ but forgot the chain rule.', unsure: 'the exponent, read as 3' }
	]
};

/** A clean copy of the work on `CONE`, with its mistake kept. */
export const COPY = {
	parts: [
		{ text: '$$V = \\frac{1}{3}\\pi r^2 h$$\n\n$$r = \\frac{h}{3}$$\n\n$$V = \\frac{\\pi}{27}h^3$$', unsure: '' },
		{ text: 'made up', unsure: '' }
	]
};
