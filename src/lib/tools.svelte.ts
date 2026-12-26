import { settings, type PenPreset } from './settings.svelte.ts';

export type ToolName = 'select' | 'text' | 'ink' | 'curve' | 'path' | 'eraser' | 'lasso' | 'pan' | 'zoom';

const STARTER_PENS: PenPreset[] = [
	{ tool: 'pen', color: '#1c2230', width: 2.4 },
	{ tool: 'pen', color: '#2459e0', width: 2.4 },
	{ tool: 'pen', color: '#c62f3b', width: 2.4 },
	{ tool: 'pencil', color: '#5b6272', width: 2 },
	{ tool: 'highlighter', color: '#f2c400', width: 18 }
];

export const INK_COLORS = [
	{ name: 'Ink', hex: '#1c2230' },
	{ name: 'Slate', hex: '#5b6272' },
	{ name: 'Blue', hex: '#2459e0' },
	{ name: 'Teal', hex: '#0a7f83' },
	{ name: 'Green', hex: '#2b8a3e' },
	{ name: 'Yellow', hex: '#f2c400' },
	{ name: 'Orange', hex: '#e8710a' },
	{ name: 'Red', hex: '#c62f3b' },
	{ name: 'Pink', hex: '#d6479b' },
	{ name: 'Violet', hex: '#7a4fd0' }
];

export const INK_WIDTHS: Record<PenPreset['tool'], number[]> = {
	pen: [1.2, 1.8, 2.4, 3.6, 5.5],
	pencil: [1.2, 2, 3, 4.5, 7],
	highlighter: [10, 14, 18, 26, 36]
};

/** The tool in hand, shared by the toolbar, the page, and keyboard shortcuts. */
class Tools {
	current = $state<ToolName>('text');
	penIndex = $state(0);
	/** The tool that the Curve button takes up: the automatic curve or the Pen tool. */
	line = $state<'curve' | 'path'>('curve');

	get pens(): PenPreset[] {
		return settings.get('ink.pens') ?? STARTER_PENS;
	}

	get pen(): PenPreset {
		return this.pens[this.penIndex] ?? this.pens[0] ?? STARTER_PENS[0]!;
	}

	pickLine(line: 'curve' | 'path'): void {
		this.line = line;
		this.current = line;
	}

	pickPen(index: number): void {
		this.penIndex = index;
		this.current = 'ink';
	}

	/** Takes up a pen of this kind. With one already in hand, takes the next one. */
	pickKind(kind: PenPreset['tool']): void {
		const { pens } = this;
		const from = this.current === 'ink' ? this.penIndex + 1 : this.penIndex;
		for (let i = 0; i < pens.length; i++) {
			const index = (from + i) % pens.length;
			if (pens[index]!.tool === kind) return this.pickPen(index);
		}
	}

	/** Makes the pen in hand one step thinner or thicker. */
	stepWidth(step: 1 | -1): void {
		const { tool, width } = this.pen;
		const widths = INK_WIDTHS[tool];
		const next = step > 0 ? widths.find((w) => w > width) : widths.findLast((w) => w < width);
		if (next) this.changePen(this.penIndex, { width: next });
	}

	changePen(index: number, change: Partial<PenPreset>): void {
		const pens = this.pens.map((p, i) => (i === index ? { ...p, ...change } : { ...p }));
		settings.set('ink.pens', pens);
	}

	addPen(): void {
		settings.set('ink.pens', [...this.pens.map((p) => ({ ...p })), { ...this.pen }]);
		this.pickPen(this.pens.length - 1);
	}

	removePen(index: number): void {
		if (this.pens.length < 2) return;
		settings.set(
			'ink.pens',
			this.pens.filter((_, i) => i !== index).map((p) => ({ ...p }))
		);
		this.penIndex = Math.max(0, Math.min(this.penIndex, this.pens.length - 1));
	}
}

export const tools = new Tools();
