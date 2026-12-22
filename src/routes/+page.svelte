<script lang="ts">
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import PageView from '#lib/canvas/PageView.svelte';
	import { library } from '#lib/library.svelte.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import PenTest from '#lib/ui/PenTest.svelte';
	import { canvasKey, copySelection, pasteObjects, typing } from '#lib/ui/shortcuts.ts';
	import Toolbar from '#lib/ui/Toolbar.svelte';

	let controller = $state.raw<PageController | null>(null);
	let problem = $state<string | null>(null);
	let testing = $state(false);

	const ready = settings.load().then(() => library.load());

	function keydown(e: KeyboardEvent) {
		if (controller && canvasKey(e, controller)) {
			e.preventDefault();
			e.stopPropagation();
		}
	}
	function paste(e: ClipboardEvent) {
		if (!controller || typing(e.target) || !e.clipboardData) return;
		if (pasteObjects(e.clipboardData, controller)) e.preventDefault();
	}
</script>

<svelte:window
	onkeydowncapture={keydown}
	onkeyup={(e) => e.key === ' ' && controller?.holdSpace(false)}
	onblur={() => controller?.holdSpace(false)}
	oncopy={(e) => controller && copySelection(e, controller, false)}
	oncut={(e) => controller && copySelection(e, controller, true)}
	onpaste={paste}
/>

{#await ready then}
	<main>
		{#key library.pageId}
			{#if library.page}
				<PageView
					page={library.page}
					bind:controller
					onrename={(title) => library.page && library.patch('page', library.page.id, { title })}
					onerror={(message) => (problem = message)}
				/>
			{/if}
		{/key}
		<Toolbar {controller} />
		{#if testing}
			<PenTest onclose={() => (testing = false)} />
		{:else}
			<button class="open-test" onclick={() => (testing = true)}>Pen test</button>
		{/if}
		{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
	</main>
{:catch error}
	<p class="problem" role="alert">InkFlow couldn’t open your library. {error.message}</p>
{/await}

<style>
	main {
		position: relative;
		height: 100%;
	}
	.open-test {
		position: absolute;
		top: 16px;
		right: 16px;
		padding: 6px 12px;
		border-radius: 8px;
		background: var(--raised);
		box-shadow: var(--shadow);
	}
	.problem {
		position: absolute;
		top: 12px;
		left: 50%;
		margin: 0;
		padding: 8px 14px;
		border-radius: 10px;
		background: var(--danger);
		color: var(--paper);
		transform: translateX(-50%);
	}
</style>
