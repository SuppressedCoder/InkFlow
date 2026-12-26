/**
 * Keeps InkFlow's own files in the browser, so that it opens without a connection.
 * Notes are not here: the app stores those itself. `scripts/build-web.mjs` fills in the
 * two lines below, which makes this file change with every build.
 */
const VERSION = '__VERSION__';
const FILES = __FILES__;

const NAME = `inkflow-${VERSION}`;

self.addEventListener('install', (event) => {
	event.waitUntil(caches.open(NAME).then((cache) => cache.addAll(FILES)));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) {
				if (name.startsWith('inkflow-') && name !== NAME) await caches.delete(name);
			}
			await self.clients.claim();
		})()
	);
});

self.addEventListener('message', (event) => {
	if (event.data === 'take over') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== location.origin) return;
	event.respondWith(
		(async () => {
			const cache = await caches.open(NAME);
			// The app is one page. What follows the address belongs to the app.
			const found = await cache.match(request.mode === 'navigate' ? '/' : request, { ignoreSearch: true });
			if (found) return found;
			const answer = await fetch(request);
			// Parts that only some PDFs need are kept once they were used.
			if (answer.status === 200 && url.pathname.startsWith('/pdfjs/')) {
				await cache.put(request, answer.clone());
			}
			return answer;
		})()
	);
});
