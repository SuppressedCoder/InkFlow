/** Keeps the preview's library in this browser. Without storage it lasts until reload. */

const DATABASE = 'inkflow-preview';

let database: Promise<IDBDatabase | null> | undefined;
function open(): Promise<IDBDatabase | null> {
	database ??= new Promise((resolve) => {
		try {
			const request = indexedDB.open(DATABASE, 1);
			request.onupgradeneeded = () => {
				request.result.createObjectStore('library');
				request.result.createObjectStore('files');
			};
			request.onsuccess = () => resolve(request.result);
			request.onerror = () => resolve(null);
		} catch {
			// Some browsers refuse storage inside a frame.
			resolve(null);
		}
	});
	return database;
}

async function ask<T>(
	store: 'library' | 'files',
	mode: IDBTransactionMode,
	make: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
	const db = await open();
	if (!db) return undefined;
	return new Promise((resolve, reject) => {
		const request = make(db.transaction(store, mode).objectStore(store));
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('The browser refused to store this.'));
	});
}

export const loadLibrary = (): Promise<Uint8Array | undefined> =>
	ask('library', 'readonly', (s) => s.get('main') as IDBRequest<Uint8Array | undefined>);
export const saveLibrary = (bytes: Uint8Array) =>
	ask('library', 'readwrite', (s) => s.put(bytes, 'main'));

export async function loadFiles(): Promise<[hash: string, file: Blob][]> {
	const hashes = (await ask('files', 'readonly', (s) => s.getAllKeys())) ?? [];
	const files = (await ask('files', 'readonly', (s) => s.getAll() as IDBRequest<Blob[]>)) ?? [];
	return files.map((file, i) => [String(hashes[i]), file]);
}
export const saveFile = (hash: string, file: Blob) =>
	ask('files', 'readwrite', (s) => s.put(file, hash));

export async function forgetEverything(): Promise<void> {
	await ask('library', 'readwrite', (s) => s.clear());
	await ask('files', 'readwrite', (s) => s.clear());
}
