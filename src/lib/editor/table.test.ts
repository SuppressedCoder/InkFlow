import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { prosemirrorJSONToYXmlFragment } from '@tiptap/y-tiptap';
import { expect, test } from 'vitest';
import * as Y from 'yjs';
import { plainText } from '#lib/canvas/page-doc.ts';
import { emptyTable, fitColumns, hasTable, scaleTables, tableNodes } from './table.ts';

const schema = getSchema([StarterKit, ...tableNodes]);

const load = (content: Record<string, unknown>) =>
	prosemirrorJSONToYXmlFragment(schema, content, new Y.Doc().getXmlFragment('body'));
const cell = (type: string, ...lines: string[]) => ({
	type,
	content: lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }))
});
const row = (...content: object[]) => ({ type: 'tableRow', content });

test('search and Claude read a table row by row', () => {
	const body = load({
		type: 'doc',
		content: [
			{ type: 'paragraph', content: [{ type: 'text', text: 'Before' }] },
			{
				type: 'table',
				content: [
					row(cell('tableHeader', 'Stage'), cell('tableHeader', 'ATP')),
					row(cell('tableCell', 'Glycolysis', 'first'), cell('tableCell', '2')),
					row(cell('tableCell', ''), cell('tableCell', ''))
				]
			}
		]
	});
	expect(plainText(body)).toBe('Before\nStage\tATP\nGlycolysis first\t2\n\t');
});

test('resizing a table scales the columns, down to a width that can still be used', () => {
	const body = load(emptyTable(2, 3));
	expect(hasTable(body)).toBe(true);
	const widths = () => [...body.toString().matchAll(/colwidth="([^"]*)"/g)].map((m) => Number(m[1]));
	expect(widths()).toEqual(Array(6).fill(140));
	scaleTables(body, 1.5);
	expect(widths()).toEqual(Array(6).fill(210));
	scaleTables(body, 0.01);
	expect(widths()).toEqual(Array(6).fill(40));
});

test('columns only get narrower where they need more room than there is', () => {
	expect(fitColumns([140, 140], 672)).toEqual([140, 140]);
	expect(fitColumns([140, 280, 420], 420)).toEqual([70, 140, 210]);
	expect(fitColumns([40, 400], 220)).toEqual([40, 200]);
});
