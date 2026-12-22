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

export default defineConfig({
	clearScreen: false,
	server: { watch: { ignored: ['**/src-tauri/**', '**/crates/**', '**/target/**'] } },
	build: { target: 'es2022' },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ fallback: 'index.html' })
		})
	]
});
