/// <reference types="node" />
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeClaude } from './fake-claude.ts';

const BINARIES = join(import.meta.dirname, '../target/debug');

function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
		});
	});
}

type Point = [x: number, y: number];

/** InkFlow running on an empty library of its own. */
export class App {
	constructor(
		readonly page: Page,
		readonly bridge: string,
		private library: string
	) {}

	async open(): Promise<void> {
		await this.page.goto('/');
		await expect(this.page.getByRole('application')).toBeVisible();
		await expect(this.page.getByLabel('Page title')).toBeVisible();
	}

	async call<T = unknown>(cmd: string, args: unknown = {}): Promise<T> {
		const response = await this.page.request.post(`${this.bridge}/invoke`, { data: { cmd, args } });
		expect(response.ok(), await response.text()).toBe(true);
		return (await response.json()) as T;
	}

	/** Draws with a pressure-sensitive pen, as a Surface would report it. */
	async pen(points: Point[], options: { buttons?: number } = {}): Promise<void> {
		const cdp = await this.page.context().newCDPSession(this.page);
		const send = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', [x, y]: Point, force: number) =>
			cdp.send('Input.dispatchMouseEvent', {
				type, x, y, force, pointerType: 'pen', button: options.buttons === 2 ? 'right' : 'left',
				buttons: type === 'mouseReleased' ? 0 : (options.buttons ?? 1), clickCount: 1
			});
		await send('mousePressed', points[0]!, 0.3);
		for (const [i, point] of points.entries()) await send('mouseMoved', point, 0.3 + 0.5 * (i / points.length));
		await send('mouseReleased', points.at(-1)!, 0);
		await cdp.detach();
	}

	async drag(points: Point[]): Promise<void> {
		await this.page.mouse.move(...points[0]!);
		await this.page.mouse.down();
		for (const point of points.slice(1)) await this.page.mouse.move(...point, { steps: 4 });
		await this.page.mouse.up();
	}

	/** Number of painted pixels of finished ink inside a rectangle of the window. */
	inkIn(x: number, y: number, w: number, h: number): Promise<number> {
		return this.page.evaluate(
			([x, y, w, h]) => {
				const canvas = document.querySelector<HTMLCanvasElement>('.page > canvas')!;
				const box = canvas.getBoundingClientRect();
				const data = canvas
					.getContext('2d')!
					.getImageData((x - box.x) * devicePixelRatio, (y - box.y) * devicePixelRatio, w * devicePixelRatio, h * devicePixelRatio).data;
				let n = 0;
				for (let i = 3; i < data.length; i += 4) if (data[i]! > 40) n++;
				return n;
			},
			[x, y, w, h] as const
		);
	}

	/** Makes a page with the keyboard and names it. */
	async newPage(title: string): Promise<void> {
		const field = this.page.getByLabel('Page title');
		await field.evaluate((old) => ((old as HTMLElement).dataset.old = 'true'));
		await this.page.keyboard.press('Control+n');
		await expect(this.page.locator('[aria-label="Page title"]:not([data-old])')).toBeFocused();
		await this.page.keyboard.type(title);
		await this.page.keyboard.press('Enter');
		// Enter goes on to the first line of text.
		await this.page.keyboard.press('Escape');
	}

	/** Puts a flashcard on the first page, as the Claude app could. */
	async addCard(front: string, back: string): Promise<void> {
		const { page } = await this.call<{ page: { id: string }[] }>('tree_load');
		await this.call('node_create', { table: 'card', fields: { page_id: page[0]!.id, front, back } });
	}

	/** Opens the settings at one of their parts. */
	async settings(part: 'General' | 'Pages' | 'Writing' | 'Claude' | 'Sync' | 'Keys'): Promise<void> {
		await this.page.keyboard.press('Control+,');
		await this.page.getByRole('tab', { name: part }).click();
	}

	/** Uses the library as the Claude app does, through a second program. Gives each answer's text. */
	async asClaudeApp(calls: [tool: string, args: (last: string) => object][]): Promise<string[]> {
		const connector = spawn(join(BINARIES, 'dev-bridge'), ['mcp', this.library], { stdio: ['pipe', 'pipe', 'inherit'] });
		const lines = createInterface({ input: connector.stdout })[Symbol.asyncIterator]();
		const send = (message: object) =>
			connector.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
		const answer = async () => JSON.parse((await lines.next()).value as string).result;
		const clientInfo = { name: 'test', version: '1' };
		send({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo } });
		await answer();
		send({ method: 'notifications/initialized' });
		const texts: string[] = [];
		for (const [i, [name, args]] of calls.entries()) {
			send({ id: i + 1, method: 'tools/call', params: { name, arguments: args(texts.at(-1) ?? '') } });
			const result = await answer();
			expect(result.isError ?? false, JSON.stringify(result)).toBe(false);
			texts.push(result.content[0].text);
		}
		connector.stdin.end();
		await new Promise((resolve) => connector.once('exit', resolve));
		return texts;
	}

	/** Where the page is in the window: below the tools, and left of the tabs. */
	async view(): Promise<{ x: number; y: number; width: number; height: number }> {
		return (await this.page.getByRole('application').boundingBox())!;
	}

	/** Waits until every change is on disk. */
	async saved(): Promise<void> {
		await this.page.evaluate(() => window.dispatchEvent(new Event('blur')));
		await this.page.waitForLoadState('networkidle');
	}
}

interface Options {
	rail: boolean;
	claudeUrl: string;
	/** The server to sync with. Sync is left out of the app without it. */
	syncUrl?: string;
}

/** The contrast between a button and its words while the pen is over it. Good text has 4.5 or more. */
export async function contrast(button: Locator): Promise<number> {
	await button.hover();
	return button.evaluate((e) => {
		const canvas = new OffscreenCanvas(1, 1).getContext('2d')!;
		const layers = [getComputedStyle(e).color];
		for (let n: Element | null = e; n; n = n.parentElement) layers.push(getComputedStyle(n).backgroundColor);
		const light = (colors: string[]) => {
			for (const color of colors.toReversed()) {
				canvas.fillStyle = color;
				canvas.fillRect(0, 0, 1, 1);
			}
			const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => {
				const part = v / 255;
				return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! + 0.05;
		};
		const [words, under] = [light(layers), light(layers.slice(1))];
		return Math.max(words, under) / Math.min(words, under);
	});
}

/** Runs a program from this repository until it prints its first line, which it gives back. */
export async function start(
	name: string,
	args: string[],
	env: Record<string, string> = {}
): Promise<{ line: string; stop: () => void }> {
	const child = spawn(join(BINARIES, name), args, {
		stdio: ['ignore', 'pipe', 'inherit'],
		env: { ...process.env, ...env }
	});
	const line = await new Promise<string>((resolve, reject) => {
		child.stdout.once('data', (data) => resolve(String(data).trim()));
		child.once('error', reject);
		child.once('exit', (code) => reject(new Error(`${name} stopped with code ${code}`)));
	});
	return { line, stop: () => child.kill() };
}

/** Opens InkFlow in a page, on a new library. */
export async function launch(page: Page, options: Options): Promise<{ app: App; close: () => Promise<void> }> {
	const library = await mkdtemp(join(tmpdir(), 'inkflow-test-'));
	const port = await freePort();
	const { stop } = await start('dev-bridge', [library, String(port)], {
		INKFLOW_CLAUDE_URL: options.claudeUrl,
		...(options.syncUrl && { INKFLOW_SYNC_URL: options.syncUrl })
	});
	const bridge = `http://127.0.0.1:${port}`;
	await page.addInitScript((url) => Object.assign(globalThis, { INKFLOW_BRIDGE: url }), bridge);
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	const app = new App(page, bridge, library);
	await app.call('setting_set', { key: 'ui.rail', value: options.rail });
	await app.open();
	const close = async () => {
		// The app goes first, or it would report that the bridge is gone.
		await page.goto('about:blank');
		stop();
		await rm(library, { recursive: true, force: true });
		expect(errors).toEqual([]);
	};
	return { app, close };
}

export const test = base.extend<{ app: App; rail: boolean; claude: FakeClaude }>({
	claude: async ({}, use) => {
		const claude = await FakeClaude.start();
		await use(claude);
		claude.stop();
	},
	/** The sidebar is hidden unless a test is about it, so canvas positions stay simple. */
	rail: [false, { option: true }],
	app: async ({ page, rail, claude }, use) => {
		const { app, close } = await launch(page, { rail, claudeUrl: claude.url });
		await use(app);
		await close();
	}
});
export { expect };
