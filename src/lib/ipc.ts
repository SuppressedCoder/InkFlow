/**
 * The only way the UI reaches Rust. In the desktop app calls go over Tauri IPC; in a
 * browser (development and UI tests) they go to the `dev-bridge` server instead.
 */
import { convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';

export type TableName = 'notebook' | 'section_group' | 'section' | 'page';

interface Row {
	id: string;
	sort_key: string;
	created_at: number;
	updated_at: number;
}
export interface Notebook extends Row {
	name: string;
	color: string;
	icon: string | null;
}
export interface SectionGroup extends Row {
	notebook_id: string;
	parent_group_id: string | null;
	name: string;
}
export interface Section extends Row {
	notebook_id: string;
	group_id: string | null;
	name: string;
	color: string;
}
export interface Page extends Row {
	section_id: string;
	parent_page_id: string | null;
	title: string;
	template: string;
	paper_size: string | null;
	favorite: number;
}
export interface Tree {
	notebook: Notebook[];
	section_group: SectionGroup[];
	section: Section[];
	page: Page[];
}
export interface RowOf {
	notebook: Notebook;
	section_group: SectionGroup;
	section: Section;
	page: Page;
}
export interface TrashItem {
	table: TableName;
	id: string;
	name: string;
	deleted_at: number;
}
export interface Asset {
	hash: string;
	mime: string;
	name: string;
	bytes: number;
}
export interface SearchHit {
	page_id: string;
	object_id: string;
	kind: 'title' | 'text' | 'pdf';
	title: string;
	section: string;
	notebook: string;
	/** Matches are wrapped in U+0002 and U+0003. */
	snippet: string;
}
export interface IndexChanges {
	put: { object_id: string; kind: string; text: string }[];
	remove: string[];
}
type Fields = Record<string, string | number | null>;

/** Mirrors `Request` in `crates/inkflow-core/src/lib.rs`: arguments, then result. */
interface Commands {
	tree_load: [Record<string, never>, Tree];
	tree_trash: [Record<string, never>, TrashItem[]];
	node_create: [{ table: TableName; fields: Fields }, Row];
	node_patch: [{ table: TableName; id: string; fields: Fields }, Row];
	page_load: [{ id: string }, { updates: string[] }];
	page_append: [{ id: string; update: string; index: IndexChanges }, null];
	page_index: [{ id: string; index: IndexChanges }, null];
	page_close: [{ id: string }, null];
	page_recent: [{ limit: number }, string[]];
	search: [{ query: string; limit: number }, SearchHit[]];
	asset_get: [{ hash: string }, Asset];
	asset_set_text: [{ hash: string; pages: [number, string][] }, null];
	asset_text: [{ hash: string }, [number, string][]];
	settings_load: [Record<string, never>, Record<string, unknown>];
	setting_set: [{ key: string; value: unknown }, null];
}

/** A failure reported by Rust. `message` is written for people. */
export class CoreError extends Error {
	constructor(
		readonly kind: string,
		message: string
	) {
		super(message);
		this.name = 'CoreError';
	}
}

/** UI tests give each page its own bridge through this global. */
const BRIDGE =
	(globalThis as { INKFLOW_BRIDGE?: string }).INKFLOW_BRIDGE ?? 'http://127.0.0.1:4317';
export const desktop = isTauri();

function toError(e: unknown): CoreError {
	if (e && typeof e === 'object' && 'message' in e) {
		return new CoreError('kind' in e ? String(e.kind) : 'unknown', String(e.message));
	}
	return new CoreError('unknown', String(e));
}

async function bridge(path: string, init: RequestInit): Promise<unknown> {
	const response = await fetch(BRIDGE + path, { method: 'POST', ...init });
	if (!response.ok) {
		const body = await response.text();
		let parsed: unknown = body;
		try {
			parsed = JSON.parse(body);
		} catch {
			// Not a structured error; report the text as it is.
		}
		throw parsed;
	}
	return response.json();
}

export async function call<K extends keyof Commands>(
	cmd: K,
	args: Commands[K][0]
): Promise<Commands[K][1]> {
	try {
		const request = { cmd, args };
		const result = desktop
			? await invoke('invoke_core', { request })
			: await bridge('/invoke', {
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(request)
				});
		return result as Commands[K][1];
	} catch (e) {
		throw toError(e);
	}
}

export async function importAsset(name: string, mime: string, data: ArrayBuffer): Promise<Asset> {
	try {
		if (desktop) {
			return await invoke<Asset>('import_asset', data, {
				headers: { 'x-name': encodeURIComponent(name), 'x-mime': mime }
			});
		}
		const query = new URLSearchParams({ name, mime });
		return (await bridge(`/asset?${query}`, { body: data })) as Asset;
	} catch (e) {
		throw toError(e);
	}
}

export function assetUrl(hash: string): string {
	return desktop ? convertFileSrc(hash, 'inkflow') : `${BRIDGE}/asset/${hash}`;
}
