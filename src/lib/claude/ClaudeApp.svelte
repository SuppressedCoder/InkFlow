<script lang="ts">
	import { openLink } from '#lib/open-link.ts';
	import { preview, web, type Page } from '#lib/ipc.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { claudeApp } from './app.svelte.ts';

	/** With a page, there is a button to ask about it. */
	let { page }: { page?: Page } = $props();

	let opened = $state(false);
	const connect = () => attempt(claudeApp.connect().then(() => (opened = true)));
</script>

{#if !preview && !web}
	<div class="app">
		<h4>Claude app</h4>
		{#if claudeApp.connected}
			<p>Your Claude app can read these notes and add pages and flashcards when you ask it to.</p>
			<div class="row">
				{#if page}
					<button class="main" onclick={() => attempt(claudeApp.ask(page, ''))}>
						Ask about this page
					</button>
				{/if}
				<button class={{ main: !page }} onclick={connect}>Connect again</button>
			</div>
		{:else}
			<p>
				Have a Claude plan? Connect the Claude app on this computer and study your notes there, with
				no API key. What Claude reads is sent to Anthropic, like anything else in a chat.
			</p>
			<div class="row">
				<button class="main" onclick={connect}>Connect the Claude app</button>
				<button onclick={() => openLink('https://claude.ai/download')}>Get the app</button>
			</div>
			{#if opened}<p role="status">Choose Install in the Claude app, then come back here.</p>{/if}
		{/if}
	</div>
{/if}

<style>
	.app {
		display: grid;
		gap: 7px;
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	h4 {
		margin: 0;
		font-size: inherit;
		font-weight: 550;
	}
	p {
		margin: 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.row {
		display: flex;
		gap: 8px;
		margin-top: 3px;
	}
	button {
		min-height: var(--press);
		padding: 0 12px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	button:hover {
		background: var(--hover);
	}
	.main {
		background: var(--hover);
		color: var(--ink);
		font-weight: 550;
	}
	.main:hover {
		background: var(--pressed);
	}
</style>
