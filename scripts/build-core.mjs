/** Compiles the Rust core for browsers, into `target/web-preview/`. */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';

export const run = (command, ...args) => execFileSync(command, args, { stdio: 'inherit' });
const TARGET = 'wasm32-unknown-unknown';

export function buildCore() {
	run('cargo', 'build', '-p', 'web-preview', '--target', TARGET, '--release', '--locked');
	rmSync('target/web-preview', { recursive: true, force: true });
	run(
		'wasm-bindgen', '--target', 'web', '--out-dir', 'target/web-preview',
		`target/${TARGET}/release/web_preview.wasm`
	);
}
