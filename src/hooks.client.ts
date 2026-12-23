import { web } from '#lib/ipc.ts';
import { link } from '#lib/web/link.svelte.ts';

if (web) link.read();
