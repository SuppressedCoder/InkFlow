/** Notes to look around in. Everything is made with the same code that people's notes are. */
import * as Y from 'yjs';
import type { Preview } from 'web-preview';
import { PageDoc } from '#lib/canvas/page-doc.ts';
import { packPoints, type InkPoint, type InkTool } from '#lib/canvas/stroke.ts';
import type { IndexChanges, Row, TableName } from '#lib/ipc.ts';

const INK = '#1c2230';
const BLUE = '#2459e0';
const RED = '#c62f3b';

type Curve = (t: number) => [x: number, y: number];

/** What a page is drawn with. */
class Sketch {
	constructor(private page: PageDoc) {}

	/** Follows a curve from 0 to 1 with a hand that isn't quite steady. */
	stroke(curve: Curve, color = INK, width = 2.4, tool: InkTool = 'pen'): void {
		const points: InkPoint[] = [];
		for (let i = 0; i <= 60; i++) {
			const t = i / 60;
			const [x, y] = curve(t);
			const shake = tool === 'pen' ? 0.7 : 0;
			const pressure = 0.35 + 0.35 * Math.sin(Math.PI * t) + 0.08 * Math.sin(17 * t);
			points.push([x + shake * Math.sin(23 * t + y), y + shake * Math.cos(19 * t + x), pressure]);
		}
		this.page.add({ t: 'ink', z: this.page.nextZ(), ...packPoints(points), tool, color, width, sim: false, s: 1 });
	}

	line(x0: number, y0: number, x1: number, y1: number, color = INK, width?: number, tool?: InkTool): void {
		this.stroke((t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t], color, width, tool);
	}

	arrow(x0: number, y0: number, x1: number, y1: number, color = INK, curve = 14): void {
		const angle = Math.atan2(y1 - y0, x1 - x0);
		const bend = Math.hypot(x1 - x0, y1 - y0) / curve;
		this.stroke((t) => {
			const off = bend * Math.sin(Math.PI * t);
			return [x0 + (x1 - x0) * t + off * Math.sin(angle), y0 + (y1 - y0) * t - off * Math.cos(angle)];
		}, color);
		for (const side of [-0.5, 0.5]) {
			this.line(x1, y1, x1 - 13 * Math.cos(angle + side), y1 - 13 * Math.sin(angle + side), color);
		}
	}

	label(x: number, y: number, words: string): void {
		const box = this.page.get(this.page.addText(x, y));
		if (box?.t !== 'text') return;
		const paragraph = new Y.XmlElement('paragraph');
		paragraph.insert(0, [new Y.XmlText(words)]);
		box.body.insert(0, [paragraph]);
	}
}

function mitochondrion(s: Sketch): void {
	const [cx, cy] = [850, 270];
	const around =
		(rx: number, ry: number): Curve =>
		(t) => [cx + rx * Math.cos(2 * Math.PI * t - 2), cy + ry * Math.sin(2 * Math.PI * t - 2)];
	s.stroke(around(158, 92), INK, 3);
	// The folds of the inner membrane.
	s.stroke((t) => {
		const [x, y] = around(138, 74)(t);
		const fold = 0.5 - 0.5 * Math.cos(2 * Math.PI * t * 9);
		return [x + (cx - x) * 0.12 * fold, y + (cy - y) * 0.62 * fold];
	}, RED, 2.4);
	s.arrow(690, 150, 738, 196, BLUE);
	s.label(652, 116, 'Pyruvate, O₂');
	s.arrow(972, 336, 1010, 386, BLUE);
	s.label(972, 390, '≈ 30 ATP');
	s.arrow(812, 430, 826, 326, RED);
	s.label(690, 434, 'Folds: more room for the chain');
}

function parabola(s: Sketch): void {
	const [x0, y0] = [700, 400];
	s.arrow(x0 - 20, y0, x0 + 360, y0, INK, 90);
	s.arrow(x0, y0 + 20, x0, y0 - 290, INK, 90);
	s.stroke((t) => [x0 + 310 * t, y0 - 265 * t * t], BLUE, 3);
	// The slope at t = 0.6 is 2 · 265 · 0.6 / 310.
	const [px, py] = [x0 + 186, y0 - 95.4];
	s.stroke((t) => [px - 100 + 230 * t, py + 102.6 - 236 * t], RED);
	s.stroke((t) => [px + 5 * Math.cos(6.6 * t), py + 5 * Math.sin(6.6 * t)], INK, 4);
	s.label(px + 18, py - 6, '(a, f(a))');
	s.label(x0 + 120, y0 - 222, 'slope f ′(a)');
}

const START = `Everything here is the real app: write, draw, search, and move things around. Your changes stay in this browser.

## Try this
- Pick a pen above the page and draw. A pen writes at once; a mouse works too.
- Drag the dots at the left end of the tools to put them anywhere you like. Double-click the dots to bring them back.
- Drop a PDF or a picture anywhere on the page, then write on it.
- Move or resize a picture with the Select tool (the arrow): press it and drag, or pull its corner. Lasso is for drawing a loop around handwriting.
- Select a picture and press Crop to keep only a part of it.
- Draw a rough circle, box, triangle, line, or arrow and rest the pen at the end. It becomes a clean one.
- Press Shift+~ and click a few points to draw a smooth curve through them.
- Press P for the Pen tool, which works like Illustrator's: click for a corner, drag for a curve with handles. It snaps to the points of other drawings and lights them up.
- Select a drawing and press Size to type its exact width, height, place, turn, or line thickness. Pull a side to stretch it.
- Press Shift+G to add a table. Tab goes to the next cell, and the lines between columns can be dragged.
- Switch tools with one key: V for Select, V again for Lasso, B for your next pen, T to type. They match Illustrator's where they can, and Settings has the full list.
- Press Z and click to zoom in, or Alt+click to zoom out. Ctrl and the mouse wheel zoom too, and Ctrl+1 goes back to 100%.
- Click any empty spot and type. Math such as y = x^2 - 3 turns into an equation.
- Press Ctrl+F and search for a word, even one inside your PDF.
- Open the Biology notebook and press an icon in the top right corner, such as Flashcards or Ask Claude.
- Press Practice for AP-style questions: name a topic, paste a question, or attach a PDF. Then write your work in the box under each part.

## Only in the desktop app
- Notes as files on your computer, sync, and automatic updates
- The speed of the pen: a browser adds its own delay, so judge that with the installer
- A few shortcuts, such as Ctrl+N, which browsers keep for themselves`;

const RESPIRATION = `Cells break glucose down step by step and store the energy in **ATP**.

C₆H₁₂O₆ + 6 O₂ → 6 CO₂ + 6 H₂O + energy

## Three stages
1. **Glycolysis**, in the cytoplasm. Glucose becomes two pyruvate. Gains 2 ATP and needs no oxygen.
2. **Citric acid cycle**, in the matrix. Releases CO₂ and loads electrons onto NADH and FADH₂.
3. **Electron transport chain**, on the inner membrane. Pumps protons out; ATP synthase lets them back in and makes most of the ATP.

## Without oxygen
The chain stops, because nothing takes the electrons at its end. Fermentation frees NAD⁺ again so that glycolysis can go on.`;

const PHOTOSYNTHESIS = `Plants turn light into sugar in the **chloroplast**.

## Light reactions
In the thylakoid membrane. Water is split, oxygen leaves, and the cell gets ATP and NADPH.

## Calvin cycle
In the stroma. Rubisco adds CO₂ to RuBP. Three turns make one G3P, the start of glucose.

| | Respiration | Photosynthesis |
| --- | --- | --- |
| Place | Mitochondrion | Chloroplast |
| Takes in | O₂ | CO₂ |
| Gives off | CO₂ | O₂ |`;

const DERIVATIVES = String.raw`The derivative is the slope of the tangent: how fast $f$ changes at one point.

$$f'(a) = \lim_{h \to 0} \frac{f(a + h) - f(a)}{h}$$

## Rules
- Power: $(x^n)' = n x^{n-1}$
- Product: $(uv)' = u'v + uv'$
- Chain: $(f(g(x)))' = f'(g(x)) \cdot g'(x)$

For $f(x) = x^2$ the slope at $a$ is $2a$, so the curve gets steeper to the right.

Click an equation to change it, or type one of your own, such as y = x^2 - 3, and go on writing.`;

const CARDS = [
	['Where does glycolysis happen?', 'In the cytoplasm'],
	['What takes the electrons at the end of the transport chain?', 'Oxygen, which becomes water'],
	['What drives ATP synthase?', 'Protons flowing back across the inner membrane'],
	['Why do cells ferment without oxygen?', 'To free NAD⁺ so that glycolysis can go on']
];

const QUIZ = [
	{
		question: 'Which stage makes most of the ATP?',
		choices: ['Glycolysis', 'Citric acid cycle', 'Electron transport chain', 'Fermentation'],
		answer: 'Electron transport chain',
		why: 'The proton gradient it builds drives ATP synthase. The other stages make about 4 ATP directly.',
		source: ''
	},
	{
		question: 'A poison lets protons leak through the inner membrane. What happens?',
		choices: [
			'Glycolysis stops at once',
			'Oxygen is still used, but little ATP is made',
			'The cell makes more ATP than before',
			'Oxygen use stops, but ATP is still made'
		],
		answer: 'Oxygen is still used, but little ATP is made',
		why: 'Electrons keep moving to oxygen, but without a gradient nothing drives ATP synthase.',
		source: ''
	},
	{
		question: 'Why does a mitochondrion have a folded inner membrane?',
		choices: [],
		answer: 'The folds give more surface, so more transport chains and ATP synthase fit in.',
		why: 'The last stage happens in the membrane itself, so its area limits how much ATP can be made.',
		source: ''
	}
];

export async function fillWithSamples(core: Preview): Promise<void> {
	const call = <T>(cmd: string, args: unknown) => JSON.parse(core.invoke(JSON.stringify({ cmd, args }))) as T;
	const create = (table: TableName | 'card' | 'quiz', fields: Record<string, string>) =>
		call<Row>('node_create', { table, fields }).id;
	const section = (name: string, notebook_id: string, color: string, sort_key: string) =>
		create('section', { name, notebook_id, color, sort_key });
	const write = (where: string, title: string, text: string) =>
		JSON.parse(core.write_page(where, title, text)) as string;

	async function draw(id: string, sketch: (s: Sketch) => void): Promise<void> {
		const page = await PageDoc.open({
			id,
			load: async () =>
				call<{ updates: string[] }>('page_load', { id }).updates.map((u) =>
					Uint8Array.from(atob(u), (c) => c.charCodeAt(0))
				),
			append: async (update: Uint8Array, index: IndexChanges) => {
				const text = Array.from(update, (b) => String.fromCharCode(b)).join('');
				call('page_append', { id, update: btoa(text), index });
			},
			pdfText: async () => undefined
		});
		sketch(new Sketch(page));
		await page.close();
	}

	const welcome = create('notebook', { name: 'Welcome', color: 'blue', sort_key: 'a0' });
	const start = write(section('Start here', welcome, 'blue', 'a0'), 'Try InkFlow', START);

	const biology = create('notebook', { name: 'Biology', color: 'green', sort_key: 'a1' });
	const cells = section('Cells and energy', biology, 'green', 'a0');
	const respiration = write(cells, 'Cellular respiration', RESPIRATION);
	await draw(respiration, mitochondrion);
	write(cells, 'Photosynthesis', PHOTOSYNTHESIS);
	for (const [front, back] of CARDS) create('card', { page_id: respiration, front: front!, back: back! });
	create('quiz', { page_id: respiration, title: 'Cellular respiration', questions: JSON.stringify(QUIZ) });

	const calculus = create('notebook', { name: 'Calculus', color: 'violet', sort_key: 'a2' });
	const derivatives = write(section('Derivatives', calculus, 'violet', 'a0'), 'What a derivative is', DERIVATIVES);
	await draw(derivatives, parabola);
	call('setting_set', { key: 'page.last', value: start });
}
