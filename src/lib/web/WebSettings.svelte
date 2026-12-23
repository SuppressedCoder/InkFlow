<script lang="ts">
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { install } from './install.svelte.ts';
</script>

{#if install.installed}
	<p>InkFlow is installed and opens without a connection. Your notes are kept on this device.</p>
{:else}
	<p>Your notes are kept in this browser, and InkFlow opens without a connection.</p>
	{#if install.offered}
		<button onclick={() => attempt(install.install())}>Install InkFlow</button>
	{:else if install.apple}
		<p>
			To keep it like an app, press Share in Safari, then Add to Home Screen. Otherwise Safari can
			delete notes that aren’t synced after a week in which you don’t open InkFlow.
		</p>
	{/if}
{/if}
<p>For smoother ink, use the desktop app.</p>

<style>
	p {
		margin: 6px 0 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	p:first-child {
		margin: 0;
	}
	button {
		margin-top: 10px;
		padding: 6px 12px;
		border-radius: 8px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
</style>
