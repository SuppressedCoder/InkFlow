/**
 * Serves `build-web/` with the headers it is hosted with. Usage: serve-web.mjs [port] [--test]
 * With `--test`, pages may also sync with a server on this computer.
 */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const OUT = 'build-web';
const TYPES = {
	'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
	'.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm',
	'.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json'
};

/** Reads `_headers` as Cloudflare does: a path, then its headers with two spaces before them. */
function headersFor(path) {
	const headers = {};
	let applies = false;
	for (const line of readFileSync(join(OUT, '_headers'), 'utf8').split('\n')) {
		if (line.startsWith('/')) applies = path.startsWith(line.trim().replace(/\*$/, ''));
		else if (applies && line.includes(':')) {
			const at = line.indexOf(':');
			headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
		}
	}
	const policy = 'Content-Security-Policy';
	if (process.argv.includes('--test'))
		headers[policy] = headers[policy]?.replace('connect-src', 'connect-src http://127.0.0.1:*');
	return headers;
}

const port = Number(process.argv[2] ?? 1430);
createServer((request, response) => {
	const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
	let file = join(OUT, normalize(path));
	if (path === '/' || !existsSync(file) || statSync(file).isDirectory()) {
		if (path !== '/') return void response.writeHead(404).end();
		file = join(OUT, 'index.html');
	}
	response.writeHead(200, {
		'Cache-Control': 'no-cache',
		...headersFor(path),
		'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream'
	});
	createReadStream(file).pipe(response);
}).listen(port, () => console.log(`http://localhost:${port}`));
