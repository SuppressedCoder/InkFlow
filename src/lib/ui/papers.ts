import type { Template } from '#lib/settings.svelte.ts';

export const PAPERS: { id: Template; name: string }[] = [
	{ id: 'blank', name: 'Blank' },
	{ id: 'lined', name: 'Lined' },
	{ id: 'grid', name: 'Grid' },
	{ id: 'dotted', name: 'Dotted' }
];
