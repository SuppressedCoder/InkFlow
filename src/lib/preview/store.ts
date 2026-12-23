/** Keeps the library in this browser. Without storage it lasts until reload. */
import { web } from '#lib/ipc.ts';

const DATABASE = web ? 'inkflow' : 'inkflow-preview';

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

/** Whether this browser keeps anything at all. Private windows may not. */
export const canStore = async () => (await open()) !== null;

async function ask<T>(
	store: 'library' | 'files',
	mode: IDBTransactionMode,
	make: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T | undefined> {
	const db = await open();
	if (!db) return undefined;
	return new Promise((resolve, reject) => {
		const transaction = db.transaction(store, mode);
		const request = make(transaction.objectStore(store));
		const fail = () =>
			reject(transaction.error ?? request.error ?? new Error('The browser refused to store this.'));
		// Something is stored only once its transaction ends, which can fail for lack of room.
		transaction.oncomplete = () => resolve(request.result);
		transaction.onerror = fail;
		transaction.onabort = fail;
	});
}

export const loadLibrary = (): Promise<Uint8Array | undefined> =>
	ask('library', 'readonly', (s) => s.get('main') as IDBRequest<Uint8Array | undefined>);
export const saveLibrary = (bytes: Uint8Array) =>
	ask('library', 'readwrite', (s) => s.put(bytes, 'main'));

export async function loadFiles(): Promise<[hash: string, file: Blob][]> {
	const hashes = (await ask('files', 'readonly', (s) => s.getAllKeys())) ?? [];
	const files = (await ask('files', 'readonly', (s) => s.getAll() as IDBRequest<(Stored | Blob)[]>)) ?? [];
	return files.map((file, i) => [
		String(hashes[i]),
		file instanceof Blob ? file : new Blob([file.data], { type: file.type })
	]);
}
/** Safari's private windows can't store a `Blob`. Older previews have some. */
type Stored = { type: string; data: ArrayBuffer };
export async function saveFile(hash: string, file: Blob): Promise<void> {
	const stored: Stored = { type: file.type, data: await file.arrayBuffer() };
	await ask('files', 'readwrite', (s) => s.put(stored, hash));
}

export async function forgetEverything(): Promise<void> {
	await ask('library', 'readwrite', (s) => s.clear());
	await ask('files', 'readwrite', (s) => s.clear());
}
