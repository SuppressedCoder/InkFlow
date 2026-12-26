import { SvelteMap } from 'svelte/reactivity';

/** Addresses of files that are in this browser, by hash. */
export const urls = new SvelteMap<string, string>();

/** Fetches a file that another device added. Its address appears in `urls` once it is here. */
export const missing: { fetch: (hash: string) => void } = { fetch: () => {} };
