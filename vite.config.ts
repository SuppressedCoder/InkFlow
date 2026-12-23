import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { cpSync } from 'node:fs';
import { defineConfig } from 'vite';

// Fonts, character maps, and image decoders that pdf.js loads when a file needs them.
for (const part of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
	cpSync(`node_modules/pdfjs-dist/${part}`, `static/pdfjs/${part}`, {
		recursive: true,
		// The script engine for PDF forms is never used.
		filter: (file) => !file.includes('quickjs')
	});
}

const mode = process.argv[process.argv.indexOf('--mode') + 1];
/** The app with sample notes, from files that may be served from any folder. */
const preview = process.argv.includes('--mode') && mode === 'preview';
/** The web app, at the root of its own address. */
const web = process.argv.includes('--mode') && mode === 'web';
const core = `${import.meta.dirname}/target/web-preview`;

export default defineConfig({
	resolve: {
		alias: preview || web
			? [
					{ find: 'web-preview/wasm', replacement: `${core}/web_preview_bg.wasm?url` },
					{ find: 'web-preview', replacement: `${core}/web_preview.js` }
				]
			: []
	},
	clearScreen: false,
	server: { watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] } },
	build: { target: 'es2022' },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ fallback: 'index.html', ...(preview && { pages: 'build-preview' }), ...(web && { pages: 'build-web' }) }),
			// Names that start with _ belong to the host of the preview.
			...(preview && { output: { bundleStrategy: 'single' }, appDir: 'app' }),
			...(web && { appDir: 'app' }),
			// One page, drawn on the device, that works from any address.
			router: { type: 'hash' }
		})
	]
});
