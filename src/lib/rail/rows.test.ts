import { describe, expect, test } from 'vitest';
import type { Page, Section } from '#lib/ipc.ts';
import { buildRows, dropOn, nextAfter, type Row, type Tree } from './rows.ts';

const at = { created_at: 0, updated_at: 0 };
const page = (id: string, parent: string | null = null) =>
	({ id, sort_key: id, section_id: 's1', parent_page_id: parent, title: id, template: 'blank', paper_size: null, favorite: 0, ...at }) satisfies Page;
const section = (id: string, group: string | null = null) =>
	({ id, sort_key: id, notebook_id: 'n1', group_id: group, name: id, color: 'blue', ...at }) satisfies Section;

const tree: Tree = {
	notebooks: [{ id: 'n1', sort_key: 'a', name: 'n1', color: 'blue', icon: null, ...at }],
	groupsOf: () => [{ id: 'g1', sort_key: 'a', notebook_id: 'n1', parent_group_id: null, name: 'g1', ...at }],
	sectionsIn: (_, group) => (group ? [section('s3', 'g1')] : [section('s1'), section('s2')]),
	pagesOf: () => [
		{ page: page('p1'), depth: 0 },
		{ page: page('p2', 'p1'), depth: 1 },
		{ page: page('p3'), depth: 0 }
	]
};
const open = new Set(['s1']);
const rows = buildRows(tree, open, new Set());
const row = (id: string) => rows.find((r) => r.id === id) as Row;

describe('the rail', () => {
	test('lists only the open section’s pages and hides what is folded', () => {
		expect(rows.map((r) => r.id)).toEqual(['n1', 's1', 'p1', 'p2', 'p3', 's2', 'g1', 's3']);
		expect(buildRows(tree, open, new Set(['g1'])).map((r) => r.id)).not.toContain('s3');
		expect(buildRows(tree, open, new Set(['n1'])).map((r) => r.id)).toEqual(['n1']);
	});

	test('knows where each open section ends', () => {
		const ends = (tree: Tree, ...sections: string[]) =>
			buildRows(tree, new Set(sections), new Set()).flatMap((r) => (r.ends ? [[r.ends.id, r.id]] : []));
		expect(ends(tree, 's1')).toEqual([['s1', 'p3']]);
		expect(ends({ ...tree, pagesOf: () => [] }, 's1', 's3')).toEqual([['s1', 's1'], ['s3', 's3']]);
	});

	test('a page drops beside a page, under it, or into another section', () => {
		expect(dropOn(rows, row('p3'), row('p1'), 0.2, false)?.edge).toBe('before');
		expect(dropOn(rows, row('p3'), row('p1'), 0.8, true)?.edge).toBe('inside');
		expect(dropOn(rows, row('p3'), row('s2'), 0.8, false)?.edge).toBe('inside');
		expect(dropOn(rows, row('p3'), row('n1'), 0.8, false)).toBeNull();
	});

	test('nothing drops into itself', () => {
		expect(dropOn(rows, row('p1'), row('p2'), 0.8, false)).toBeNull();
		expect(dropOn(rows, row('s1'), row('p1'), 0.8, false)).toBeNull();
	});

	test('the item after the last one is the end of the list', () => {
		expect(nextAfter([{ id: 'a' }, { id: 'b' }], 'a')).toBe('b');
		expect(nextAfter([{ id: 'a' }, { id: 'b' }], 'b')).toBeNull();
	});
});
