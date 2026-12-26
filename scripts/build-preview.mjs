/** Builds InkFlow to run inside a browser tab, into `build-preview/`. See docs/preview.md. */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { buildCore, run } from './build-core.mjs';

buildCore();
run('npx', 'vite', 'build', '--mode', 'preview');

// SvelteKit expects to be at the root of a site, but the preview can be in any folder.
const page = 'build-preview/index.html';
const ABOUT =
	'InkFlow, a notebook for studying, running in the browser with sample notes. Write and draw on an ' +
	'infinite page, add PDFs and pictures, search, study flashcards and quizzes, ' +
	'practice exam-style questions and have the work checked, and ask Claude about a page.';
const html = readFileSync(page, 'utf8')
	.replace(/(["'])\/(app|favicon)/g, '$1./$2')
	.replace('</title>', `</title>\n\t\t<meta name="claude:search" content="${ABOUT}">`);
writeFileSync(page, html);
// Only a few old Asian PDFs need these, and they are half of all files.
rmSync('build-preview/pdfjs/cmaps', { recursive: true });
// Every browser that runs the preview takes the smallest format of each math font.
for (const name of readdirSync('build-preview/app/immutable/assets')) {
	if (/^KaTeX.*\.(ttf|woff)$/.test(name)) rmSync(`build-preview/app/immutable/assets/${name}`);
}
