/**
 * Stands in for Rust's side of the app when InkFlow runs inside a browser tab. It answers
 * the same requests as `crates/dev-bridge`, from the same core compiled to WebAssembly.
 */
import init, { Preview } from 'web-preview';
import wasm from 'web-preview/wasm';
import { web, type Asset, type Ask, type Make, type OnWork, type Practice } from '#lib/ipc.ts';
import { toasts } from '#lib/ui/toast.svelte.ts';
import type { Syncing } from '#lib/web/sync.ts';
import { tab } from '#lib/web/tab.svelte.ts';
import * as claude from './claude.ts';
import { fillWithSamples } from './sample.ts';
import { canStore, forgetEverything, loadFiles, loadLibrary, saveFile, saveLibrary } from './store.ts';
import { missing, urls } from './urls.ts';

const SAVE_AFTER_MS = 500;
const RETRY_MS = 5000;
const files = new Map<string, Blob>();
const library = start();

async function start(): Promise<Preview> {
	await init({ module_or_path: wasm });
	if (web) return startWeb();
	const saved = await loadLibrary().catch(() => undefined);
	if (saved) {
		for (const [hash, file] of await loadFiles()) keep(hash, file);
		return new Preview(saved);
	}
	const core = new Preview();
	await fillWithSamples(core);
	return core;
}

/** Opens the notes kept in this browser. If that fails, nothing may be stored over them. */
async function startWeb(): Promise<Preview> {
	await tab.take(async () => {
		const { saveOpenPages } = await import('#lib/canvas/page-doc.ts');
		await saveOpenPages();
		await syncing?.stop();
		await saveNow();
	});
	const saved = await loadLibrary();
	const core = new Preview(saved);
	for (const [hash, file] of await loadFiles()) keep(hash, file);
	if (!(await canStore())) {
		toasts.show('This browser doesn’t let InkFlow keep notes. They will be gone when you close it.', {
			kind: 'error',
			sticky: true
		});
	}
	await startSync(core);
	// Phones close a tab that is out of sight without telling it.
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') void saveNow();
	});
	return core;
}

let syncing: Syncing | undefined;
async function startSync(core: Preview): Promise<void> {
	const read = async (hash: string) => {
		const file = files.get(hash);
		return file && new Uint8Array(await file.arrayBuffer());
	};
	// UI tests have a server of their own.
	const sync = core.sync(read, (globalThis as { INKFLOW_SYNC_URL?: string }).INKFLOW_SYNC_URL);
	if (!sync) return;
	const { Syncing } = await import('#lib/web/sync.ts');
	const stored = () => {
		saveSoon(core);
		for (const hash of wanted) void fetchFile(core, hash);
	};
	syncing = new Syncing(sync, stored, () => save(core));
	missing.fetch = (hash) => void fetchFile(core, hash);
}

/** Files that a page shows and that couldn't be fetched yet. */
const wanted = new Set<string>();
const fetching = new Map<string, Promise<Blob | undefined>>();
/** Gets a file that another device added. Without a connection, the next sync tries again. */
function fetchFile(core: Preview, hash: string): Promise<Blob | undefined> {
	let work = fetching.get(hash);
	if (work || !syncing) return work ?? Promise.resolve(undefined);
	work = syncing
		.file(hash)
		.then(async (data) => {
			const { mime } = JSON.parse(core.invoke(JSON.stringify({ cmd: 'asset_get', args: { hash } }))) as Asset;
			const file = new Blob([data], { type: mime });
			wanted.delete(hash);
			keep(hash, file);
			// It can be fetched again, so a full browser is no reason to stop.
			await saveFile(hash, file).catch((e: unknown) => console.error(e));
			return file;
		})
		.catch(() => {
			wanted.add(hash);
			return undefined;
		})
		.finally(() => fetching.delete(hash));
	fetching.set(hash, work);
	return work;
}

function keep(hash: string, file: Blob): void {
	files.set(hash, file);
	urls.set(hash, URL.createObjectURL(file));
}

let timer: ReturnType<typeof setTimeout> | undefined;
let forgotten = false;
function saveSoon(core: Preview): void {
	if (timer || forgotten) return;
	// A large library takes a moment to write, so it is written less often.
	timer = setTimeout(() => void save(core), Math.max(SAVE_AFTER_MS, 10 * took));
}

/** How long the last save kept this tab from doing anything else. */
let took = 0;
let savedChanges = -1;
let failing: number | null = null;
async function save(core: Preview): Promise<void> {
	clearTimeout(timer);
	timer = undefined;
	const changes = core.changes();
	if (changes === savedChanges) return;
	const started = performance.now();
	const bytes = core.bytes();
	took = performance.now() - started;
	try {
		// Another tab may have taken the notes without waiting for this one.
		if (tab.elsewhere) return;
		await saveLibrary(bytes);
		savedChanges = changes;
		if (failing !== null) toasts.dismiss(failing);
		failing = null;
	} catch (e) {
		console.error(e);
		if (!web) return;
		failing ??= toasts.show(
			'Your latest changes aren’t saved. This browser may be out of room. InkFlow will keep trying.',
			{ kind: 'error', sticky: true }
		);
		timer ??= setTimeout(() => void save(core), RETRY_MS);
	}
}
/** Writes what is still waiting. */
async function saveNow(): Promise<void> {
	if (timer) await save(await library);
}

/** Goes back to the sample notes. */
export async function startOver(): Promise<void> {
	forgotten = true;
	clearTimeout(timer);
	await forgetEverything();
	location.reload();
}

const READS = /_(load|list|due|count|get|trash|stats|recent|cost)$|^(search|asset_text|outside_changes)$/;

/** Answers like `fetch` would, so that the rest of `ipc.ts` needs no second way to read. */
export async function answer(path: string, request: RequestInit): Promise<Response> {
	const core = await library;
	const url = new URL(path, 'http://preview');
	const json = () => JSON.parse(String(request.body)) as unknown;
	const [, area, name = ''] = url.pathname.split('/');
	try {
		switch (area) {
			case 'invoke': {
				const text = String(request.body);
				const reply = core.invoke(text);
				if (!READS.test((JSON.parse(text) as { cmd: string }).cmd)) saveSoon(core);
				if (syncing && Preview.is_change(text)) syncing.soon();
				return new Response(reply);
			}
			case 'asset':
				return name ? readFile(core, name, request) : new Response(await addFile(core, url, request));
			case 'ai':
				return await askClaude(core, name, json());
			case 'sync':
				if (syncing) return await syncing.answer(name, json() as Record<string, string>);
				return Response.json(null);
			default:
				return Response.json(null);
		}
	} catch (e) {
		// The core throws JSON text; the rest throws objects.
		return new Response(typeof e === 'string' ? e : JSON.stringify(e), { status: 422 });
	}
}

async function addFile(core: Preview, url: URL, request: RequestInit): Promise<string> {
	const [name, mime] = [url.searchParams.get('name')!, url.searchParams.get('mime')!];
	const data = request.body as ArrayBuffer;
	const reply = core.import(name, mime, new Uint8Array(data));
	const { hash } = JSON.parse(reply) as Asset;
	if (!files.has(hash)) {
		const file = new Blob([data], { type: mime });
		await saveFile(hash, file).catch((e: unknown) => {
			console.error(e);
			// A page must not show a file that is gone the next time it opens.
			if (web) throw { kind: 'storage', message: `There is no room in this browser for ${name}.` };
		});
		keep(hash, file);
	}
	saveSoon(core);
	syncing?.soon();
	return reply;
}

async function readFile(core: Preview, hash: string, request: RequestInit): Promise<Response> {
	const file = files.get(hash) ?? (await fetchFile(core, hash));
	if (!file) return new Response(null, { status: 404 });
	const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(request.headers).get('range') ?? '');
	if (!range) return new Response(file);
	return new Response(file.slice(Number(range[1]), Number(range[2]) + 1), { status: 206 });
}

async function askClaude(core: Preview, name: string, body: unknown): Promise<Response> {
	switch (name) {
		case 'has_key':
			return Response.json(await claude.canAsk());
		case 'make_cards':
			return Response.json(await claude.makeCards(core, body as Make));
		case 'make_quiz':
			return Response.json(await claude.makeQuiz(core, body as Make));
		case 'read_math':
			return Response.json(await claude.readMath(core, body as Make));
		case 'read_text':
			return Response.json(await claude.readText(core, body as Make));
		case 'make_practice':
			return Response.json(await claude.makePractice(core, body as Practice));
		case 'check_work':
			return Response.json(await claude.checkWork(body as OnWork));
		case 'tidy_work':
			return Response.json(await claude.tidyWork(body as OnWork));
		case 'ask':
			return new Response(
				new ReadableStream<Uint8Array>({
					async start(out) {
						const encoder = new TextEncoder();
						const line = (value: unknown) => out.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
						await claude.ask(core, body as Ask, line).catch((error: unknown) => line({ error }));
						saveSoon(core);
						out.close();
					}
				})
			);
		case 'stop':
			claude.stop(body as string);
	}
	return Response.json(null);
}
