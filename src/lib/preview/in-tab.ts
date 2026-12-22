/**
 * Stands in for Rust's side of the app when InkFlow runs inside a browser tab. It answers
 * the same requests as `crates/dev-bridge`, from the same core compiled to WebAssembly.
 */
import init, { Preview } from 'web-preview';
import wasm from 'web-preview/wasm';
import type { Asset, Ask, Make, OnWork, Practice } from '#lib/ipc.ts';
import * as claude from './claude.ts';
import { fillWithSamples } from './sample.ts';
import { forgetEverything, loadFiles, loadLibrary, saveFile, saveLibrary } from './store.ts';
import { urls } from './urls.ts';

const SAVE_AFTER_MS = 500;
const files = new Map<string, Blob>();
const library = start();

async function start(): Promise<Preview> {
	await init({ module_or_path: wasm });
	const saved = await loadLibrary().catch(() => undefined);
	if (saved) {
		for (const [hash, file] of await loadFiles()) keep(hash, file);
		return new Preview(saved);
	}
	const core = new Preview();
	await fillWithSamples(core);
	return core;
}

function keep(hash: string, file: Blob): void {
	files.set(hash, file);
	urls.set(hash, URL.createObjectURL(file));
}

let timer: ReturnType<typeof setTimeout> | undefined;
let forgotten = false;
function saveSoon(core: Preview): void {
	if (timer || forgotten) return;
	timer = setTimeout(() => {
		timer = undefined;
		saveLibrary(core.bytes()).catch((e: unknown) => console.error(e));
	}, SAVE_AFTER_MS);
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
				return new Response(reply);
			}
			case 'asset':
				return name ? readFile(name, request) : new Response(await addFile(core, url, request));
			case 'ai':
				return await askClaude(core, name, json());
			default:
				// There is nothing to sync with.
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
		keep(hash, file);
		await saveFile(hash, file).catch((e: unknown) => console.error(e));
	}
	saveSoon(core);
	return reply;
}

function readFile(hash: string, request: RequestInit): Response {
	const file = files.get(hash);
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
