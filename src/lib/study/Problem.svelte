<script lang="ts">
	import KeyForm from '#lib/claude/KeyForm.svelte';
	import type { CoreError } from '#lib/ipc.ts';

	/** Why Claude couldn't help, and a place for the key when that is what's missing. */
	let { problem, onretry }: { problem: CoreError; onretry: () => void } = $props();
</script>

<div role="alert">
	<p>{problem.message}</p>
	{#if problem.kind === 'ai_key'}<KeyForm onsaved={onretry} />{/if}
</div>

<style>
	div {
		display: grid;
		gap: 12px;
		margin-bottom: 12px;
		padding: 11px 13px;
		border: 1px solid var(--danger);
		border-radius: 10px;
	}
	p {
		margin: 0;
	}
</style>
