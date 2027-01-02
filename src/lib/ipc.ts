/**
 * The only way the UI reaches Rust. In the desktop app calls go over Tauri IPC; in a
 * browser (development and UI tests) they go to the `dev-bridge` server instead. The
 * web app and the preview have the core inside the page.
 */
import { Channel, convertFileSrc, invoke, isTauri } from '@tauri-apps/api/core';
import { missing, urls } from './preview/urls.ts';

export type TableName = 'notebook' | 'section_group' | 'section' | 'page';

export interface Row {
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
export interface ChatMessage {
	id: string;
	role: 'user' | 'assistant';
	content: string;
	model: string;
	created_at: number;
}
export interface Chat {
	id: string;
	messages: ChatMessage[];
}
export interface Card {
	id: string;
	page_id: string;
	object_id: string | null;
	front: string;
	back: string;
	due: number;
	/** 0 new, 1 learning, 2 in review, 3 relearning. */
	state: number;
	reps: number;
	lapses: number;
	page: string;
	notebook: string;
	/** Milliseconds until the card would return, for each rating from again to easy. */
	next: [number, number, number, number];
}
export interface Question {
	question: string;
	/** Empty when the answer is written in the student's own words. */
	choices: string[];
	/** The right choice word for word, or a model answer. */
	answer: string;
	why: string;
	/** The object it came from, or empty. */
	source: string;
}
export interface QuizDraft {
	title: string;
	questions: Question[];
}
export interface Quiz extends QuizDraft {
	id: string;
	page_id: string;
	page: string;
	created_at: number;
	/** Right answers out of all, the last time. */
	last: [number, number] | null;
	taken_at: number | null;
}
export interface StudyStats {
	/** Answers given on each past day. */
	answers: number[];
	/** Cards coming due on each day from today. */
	ahead: number[];
	/** Reviews of learned cards in the past 30 days: remembered, and all. */
	recalled: [number, number];
	notebooks: { id: string; name: string; color: string; due: number; cards: number; ms: number }[];
}
type Fields = Record<string, string | number | null>;

/** Mirrors `Request` in `crates/inkflow-core/src/lib.rs`: arguments, then result. */
interface Commands {
	tree_load: [Record<string, never>, Tree];
	tree_trash: [Record<string, never>, TrashItem[]];
	node_create: [{ table: TableName | 'card' | 'quiz'; fields: Fields }, Row];
	node_patch: [{ table: TableName | 'card' | 'quiz'; id: string; fields: Fields }, Row];
	page_load: [{ id: string }, { updates: string[] }];
	page_append: [{ id: string; update: string; index: IndexChanges }, null];
	page_index: [{ id: string; index: IndexChanges }, null];
	page_close: [{ id: string }, null];
	page_recent: [{ limit: number }, string[]];
	search: [{ query: string; limit: number }, SearchHit[]];
	asset_get: [{ hash: string }, Asset];
	asset_set_text: [{ hash: string; pages: [number, string][] }, null];
	asset_text: [{ hash: string }, [number, string][]];
	card_list: [{ page_id: string }, Card[]];
	card_due: [{ until: number; notebook_id?: string; page_id?: string }, Card[]];
	card_due_count: [{ until: number }, number];
	card_review: [{ id: string; rating: number; elapsed_ms: number }, Card];
	card_unreview: [{ id: string }, Card];
	quiz_list: [{ page_id?: string }, Quiz[]];
	quiz_finish: [{ id: string; answers: boolean[] }, null];
	study_time: [{ page_id: string; day: string; ms: number }, null];
	/** `past` and `ahead` are the moments days begin, with one more at the end. */
	study_stats: [{ past: number[]; ahead: number[]; since_day: string }, StudyStats];
	chat_load: [{ page_id: string; fresh?: boolean }, Chat];
	/** Changes when another program has written to the library. */
	outside_changes: [Record<string, never>, number];
	/** Millionths of a dollar spent on Claude since a moment. */
	ai_cost: [{ since: number }, number];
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
/** Whether this is the preview, which has no computer around it. */
export const preview = import.meta.env.MODE === 'preview';

/** Whether this is the web app, which keeps notes in the browser. */
export const web = import.meta.env.MODE === 'web';

async function send(path: string, init: RequestInit): Promise<Response> {
	if (import.meta.env.MODE === 'preview' || import.meta.env.MODE === 'web') {
		return (await import('./preview/in-tab.ts')).answer(path, init);
	}
	return fetch(BRIDGE + path, init);
}
/** Throws the preview's notes away and brings the sample notes back. */
export async function startOver(): Promise<void> {
	if (import.meta.env.MODE === 'preview') await (await import('./preview/in-tab.ts')).startOver();
}

function toError(e: unknown): CoreError {
	if (e && typeof e === 'object' && 'message' in e) {
		return new CoreError('kind' in e ? String(e.kind) : 'unknown', String(e.message));
	}
	return new CoreError('unknown', String(e));
}

async function bridge(path: string, init: RequestInit): Promise<unknown> {
	const response = await send(path, { method: 'POST', ...init });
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

/** Part of a file, from one byte up to another. */
export async function readAsset(hash: string, begin: number, end: number): Promise<Uint8Array> {
	const init = { headers: { Range: `bytes=${begin}-${end - 1}` } };
	const response = desktop ? await fetch(assetUrl(hash), init) : await send(`/asset/${hash}`, init);
	if (!response.ok) throw new Error(`The file couldn’t be read (${response.status}).`);
	return new Uint8Array(await response.arrayBuffer());
}

export function assetUrl(hash: string): string {
	if (preview || web) {
		const url = urls.get(hash);
		if (url === undefined) missing.fetch(hash);
		return url ?? '';
	}
	return desktop ? convertFileSrc(hash, 'inkflow') : `${BRIDGE}/asset/${hash}`;
}

/** Mirrors `Ask` in `crates/inkflow-ai/src/lib.rs`. */
export interface Ask {
	page_id: string;
	title: string;
	question: string;
	items: { id: string; label: string; visible: boolean }[];
	image?: string;
	selection?: string;
	tier: 'everyday' | 'hard' | 'best';
	month_start: number;
}
export type AskEvent =
	| { type: 'started'; question: ChatMessage }
	| { type: 'model'; model: string }
	| { type: 'text'; text: string }
	| { type: 'done'; answer: ChatMessage; cost: number };

/** Reads one JSON event per line from the development bridge. */
async function stream<T>(path: string, body: unknown, onevent: (event: T) => void): Promise<void> {
	const response = await send(path, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
	if (!response.body) return;
	let rest = '';
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
	for (let part = await reader.read(); !part.done; part = await reader.read()) {
		const lines = (rest + part.value).split('\n');
		rest = lines.pop()!;
		for (const line of lines) {
			const event = JSON.parse(line) as T | { error: unknown };
			if (event && typeof event === 'object' && 'error' in event) throw event.error;
			onevent(event as T);
		}
	}
}

/** Asks Claude, reporting the answer as it is written. */
export async function askClaude(ask: Ask, onevent: (event: AskEvent) => void): Promise<void> {
	try {
		if (desktop) {
			await invoke('ai_ask', { ask, onEvent: new Channel<AskEvent>(onevent) });
			return;
		}
		await stream('/ai/ask', ask, onevent);
	} catch (e) {
		throw toError(e);
	}
}

async function claude<T>(name: string, args: Record<string, unknown>): Promise<T> {
	try {
		if (desktop) return await invoke<T>(`ai_${name}`, args);
		const body = JSON.stringify(Object.values(args)[0] ?? null);
		return (await bridge(`/ai/${name}`, {
			headers: { 'content-type': 'application/json' },
			body
		})) as T;
	} catch (e) {
		throw toError(e);
	}
}

export const stopClaude = (page: string) => claude<null>('stop', { page });
export const hasClaudeKey = () => claude<boolean>('has_key', {});
/** Mirrors `Make` in `crates/inkflow-ai/src/make.rs`. */
export interface Make extends Pick<Ask, 'page_id' | 'title' | 'items' | 'image' | 'selection' | 'month_start'> {
	/** More pictures, such as the pages of an attached file. */
	images?: string[];
	existing: string[];
	tier?: Ask['tier'];
}
export interface CardDraft {
	front: string;
	back: string;
	source: string;
}
export const makeCards = (make: Make) => claude<CardDraft[]>('make_cards', { make });
export const makeQuiz = (make: Make) => claude<QuizDraft>('make_quiz', { make });
export interface HandMath {
	/** LaTeX for each line, without dollar signs. */
	equations: string[];
	/** What Claude could not read for certain, or empty. */
	unsure: string;
}
/** Reads the handwriting in `image` as LaTeX. */
export const readMath = (make: Make) => claude<HandMath>('read_math', { make });
export interface HandText {
	/** Plain text, with math between dollar signs. */
	text: string;
	/** What Claude could not read for certain, or empty. */
	unsure: string;
}
/** Reads the handwriting in `image` as words. */
export const readText = (make: Make) => claude<HandText>('read_text', { make });
/** Mirrors `Wanted` in `crates/inkflow-core/src/exam.rs`. */
export interface Wanted {
	/** A topic, or a whole question that was pasted. */
	request: string;
	exam: string;
	kinds: 'frq' | 'mcq' | 'both';
	count: number;
	/** Lays out the questions that were given instead of writing new ones. */
	keep: boolean;
	file_name: string;
	file_text: string;
	from_page: boolean;
}
export interface ExamPart {
	/** Such as "a" or "b(i)", or empty for a question without parts. */
	label: string;
	prompt: string;
	/** What each point is given for. */
	rubric: string[];
	solution: string;
}
/** Mirrors `Question` in `crates/inkflow-core/src/exam.rs`. */
export interface ExamQuestion {
	kind: 'frq' | 'mcq';
	/** Everything before the choices or part (a). */
	stem: string;
	/** A drawing as SVG, or empty. */
	figure: string;
	/** What the source shows that could not be carried over, or empty. */
	missing: string;
	calculator: 'yes' | 'no' | '';
	choices: string[];
	/** The letter of the right choice, or empty if it isn't known. */
	answer: string;
	why: string;
	/** Whether the answer or the rubric came from the student's source, not from Claude. */
	sourced: boolean;
	parts: ExamPart[];
}
export interface ExamSet {
	questions: ExamQuestion[];
	/** What was left out, or empty. */
	note: string;
}
export const makePractice = (make: Practice) => claude<ExamSet>('make_practice', { make });
export interface Practice extends Make {
	wanted: Wanted;
}
/** Mirrors `Work` in `crates/inkflow-core/src/exam.rs`. */
export interface Work {
	number: number;
	exam: string;
	question: ExamQuestion;
	/** One for each part. The pictures of handwriting come in the same order. */
	answers: { text: string; picture: boolean }[];
}
export interface OnWork extends Make {
	work: Work;
}
export interface PartMarks {
	/** One for each entry of the rubric. */
	points: { earned: boolean; note: string }[];
	comment: string;
	/** What Claude could not read for certain, or empty. */
	unsure: string;
}
/** Scores the work on a free-response question against its rubric. */
export const checkWork = (make: OnWork) => claude<{ parts: PartMarks[] }>('check_work', { make });
export interface TidyPart {
	/** The same work, typed and in order, or empty where nothing was written. */
	text: string;
	unsure: string;
}
/** Copies messy work as clean text, mistakes and all. */
export const tidyWork = (make: OnWork) => claude<{ parts: TidyPart[] }>('tidy_work', { make });
/** Checks a key with Claude and stores it, or forgets the stored one. */
export const setClaudeKey = (key: string | null) => claude<null>('set_key', { key });

async function handwriting<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
	try {
		if (desktop) return await invoke<T>(`handwriting_${name}`, args);
		return (await bridge(`/handwriting/${name}`, {
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(args)
		})) as T;
	} catch (e) {
		throw toError(e);
	}
}
/** Whether this computer can read handwriting by itself, as Windows can. */
export const canReadStrokes = () => handwriting<boolean | null>('on');
/** The words in pen strokes, read without Claude and without a network. */
export const readStrokes = (strokes: [x: number, y: number][][]) =>
	handwriting<string>('read', { strokes });

/** Asks the system for the screen's fastest rate, or ends that. Tells whether it can do this. */
export const fasterScreen = (on: boolean): Promise<boolean> =>
	desktop ? invoke<boolean>('faster_screen', { on }).catch(() => false) : Promise.resolve(false);

/** Runs a command that only the desktop app has. */
async function native<T>(name: string): Promise<T> {
	try {
		return await invoke<T>(name);
	} catch (e) {
		throw toError(e);
	}
}

/** Mirrors `Status` in `crates/inkflow-sync/src/lib.rs`. */
export interface SyncStatus {
	/** The address signed in with, if any. */
	email: string | null;
	busy: boolean;
	synced_at: number | null;
	problem: string | null;
	/** Whether the problem goes away by signing in again. */
	signed_out: boolean;
	too_large: number;
}
export type SyncEvent =
	| ({ type: 'status' } & SyncStatus)
	| { type: 'changed'; tree: boolean; study: boolean; pages: string[] };

async function sync<T>(name: string, args: Record<string, string> = {}): Promise<T> {
	try {
		if (desktop) return await invoke<T>(`sync_${name}`, args);
		return (await bridge(`/sync/${name}`, {
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(args)
		})) as T;
	} catch (e) {
		throw toError(e);
	}
}
/** Null in a build that can't sync. */
export const syncStatus = () => sync<SyncStatus | null>('status');
/** Mails a link and a code to sign in with. */
export const sendSignIn = (email: string) => sync<null>('send_mail', { email });
export const signIn = (email: string, code: string) => sync<null>('sign_in', { email, code });
export const signOut = () => sync<null>('sign_out');
export const syncSoon = () => sync<null>('nudge');
export async function watchSync(onevent: (event: SyncEvent) => void): Promise<void> {
	if (desktop) await invoke('sync_watch', { onEvent: new Channel<SyncEvent>(onevent) });
	else await stream('/sync/watch', {}, onevent);
}

/** Opens a file in the Claude app that connects it to this library. */
export const connectClaudeApp = () => native<null>('connect_claude_app');

export const updatesOn = () => native<boolean>('update_on');
/** Downloads the newest version if there is one, and says which version is ready. */
export const fetchUpdate = () => native<string | null>('update_fetch');
/** Installs the downloaded version and starts it. */
export const installUpdate = () => native<null>('update_install');
