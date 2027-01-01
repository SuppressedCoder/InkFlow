<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Ask, CoreError } from '#lib/ipc.ts';
	import Problem from '#lib/study/Problem.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';

	/** Shows handwriting beside what was read in it, to check before it goes on the page. */
	let {
		title,
		image,
		steps,
		read,
		unsure,
		usable,
		onuse,
		onclose,
		children
	}: {
		title: string;
		image: string | null;
		/** Who can read it, from the quickest to the best. All but the first need a label. */
		steps: { by: Reader; label?: string }[];
		read: (by: Reader) => Promise<void>;
		/** What could not be read for certain, or empty. */
		unsure: string;
		usable: boolean;
		onuse: (replace: boolean) => void;
		onclose: () => void;
		children: Snippet;
	} = $props();

	type Reader = Ask['tier'] | 'windows';

	let step = $state(0);
	let reading = $state(false);
	let found = $state(false);
	let problem = $state.raw<CoreError | null>(null);
	const next = $derived(steps[step + 1]);

	async function start(at: number) {
		step = at;
		reading = true;
		problem = null;
		try {
			await read(steps[at]!.by);
			found = true;
		} catch (e) {
			problem = e as CoreError;
		} finally {
			reading = false;
		}
	}
	void start(0);
</script>

{#snippet better()}
	{#if next}
		<button class="quiet" onclick={() => start(step + 1)}>{next.label}</button>
	{/if}
{/snippet}

<Dialog {title} width={560} {onclose}>
	{#if image}
		<img src="data:image/jpeg;base64,{image}" alt="Your handwriting" />
	{/if}
	{#if problem}
		<Problem {problem} onretry={() => start(step)} />
		<button class="quiet" onclick={() => start(step)}>Try again</button>
		{@render better()}
	{:else if reading}
		<p role="status">Reading your handwriting…</p>
	{:else if found}
		{@render children()}
		<p>
			{#if unsure}Not sure: {unsure}{:else}Compare it with your handwriting before you use it.{/if}
		</p>
		<div class="buttons">
			<button class="main" disabled={!usable} onclick={() => onuse(false)}>Add below</button>
			<button disabled={!usable} onclick={() => onuse(true)}>Replace handwriting</button>
			{@render better()}
		</div>
	{/if}
</Dialog>

<style>
	img {
		display: block;
		max-width: 100%;
		max-height: 180px;
		margin: 0 auto 12px;
		border: 1px solid var(--line);
		border-radius: 10px;
	}
	p {
		margin: 10px 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 14px;
	}
	button {
		height: 34px;
		padding: 0 13px;
		border-radius: 8px;
		background: var(--hover);
	}
	.main {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
	.main:hover:not(:disabled) {
		background: var(--accent-over);
	}
	button:disabled {
		opacity: 0.45;
	}
	.quiet {
		background: none;
		color: var(--ink-soft);
	}
	.quiet:hover {
		background: var(--hover);
	}
</style>
