/** Builds InkFlow as a web app, into `build-web/`. See docs/web.md. */
import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { buildCore, run } from './build-core.mjs';

const OUT = 'build-web';
if (!process.argv.includes('--same-core')) buildCore();
run('npx', 'vite', 'build', '--mode', 'web');
cpSync('web', OUT, { recursive: true });

const page = join(OUT, 'index.html');
const html = readFileSync(page, 'utf8').replace(
	'</title>',
	`</title>
		<link rel="manifest" href="/manifest.webmanifest" />
		<link rel="apple-touch-icon" href="/icons/apple-180.png" />
		<meta name="description" content="A study notebook for ink, PDFs, and notes" />
		<meta name="theme-color" content="#faf8f5" media="(prefers-color-scheme: light)" />
		<meta name="theme-color" content="#14171e" media="(prefers-color-scheme: dark)" />`
);
writeFileSync(page, html);

// Only the script that starts the app may stand in the page itself.
const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
	([, code]) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`
);
const headers = join(OUT, '_headers');
writeFileSync(headers, readFileSync(headers, 'utf8').replace('__INLINE__', inline.join(' ')));

const files = readdirSync(OUT, { recursive: true, withFileTypes: true })
	.filter((entry) => entry.isFile())
	.map((entry) => '/' + relative(OUT, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
	// PDF parts are fetched when a file needs them. The others are for the host or are this list.
	.filter((path) => !path.startsWith('/pdfjs/') && !/^\/(_headers|sw\.js|index\.html)$/.test(path))
	// Every browser that runs InkFlow takes the smallest format of each math font.
	.filter((path) => !/KaTeX.*\.(ttf|woff)$/.test(path))
	.sort();
const digest = createHash('sha256').update(html);
for (const file of files) digest.update(file).update(readFileSync(join(OUT, file)));
const worker = join(OUT, 'sw.js');
writeFileSync(
	worker,
	readFileSync(worker, 'utf8')
		.replace('__VERSION__', digest.digest('hex').slice(0, 12))
		.replace('__FILES__', JSON.stringify(['/', ...files]))
);
