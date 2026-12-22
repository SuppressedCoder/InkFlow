<script lang="ts">
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { grow } from '#lib/canvas/geometry.ts';
	import { readMath, type Ask, type CoreError } from '#lib/ipc.ts';
	import { isLatex, mathHtml } from '#lib/math/render.ts';
	import Problem from '#lib/study/Problem.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import { pageForClaude } from './page.ts';
	import { snapshot } from './snapshot.ts';

	/** Reads the selected handwriting as math, and lets the student check it before it is used. */
	let { controller, onclose }: { controller: PageController; onclose: () => void } = $props();

	// The selection can't change while this is open.
	// svelte-ignore state_referenced_locally
	const area = controller.selectionBox && grow(controller.selectionBox, 12);
	// svelte-ignore state_referenced_locally
	const image = area ? snapshot(controller, area) : null;

	let reading = $state(false);
	let tier = $state<Ask['tier']>('everyday');
	let text = $state<string | null>(null);
	let unsure = $state('');
	let problem = $state.raw<CoreError | null>(null);
	const equations = $derived((text ?? '').split('\n').map((line) => line.trim()).filter(Boolean));
	const right = $derived(equations.length > 0 && equations.every(isLatex));

	async function read(by: Ask['tier']) {
		if (!image) return;
		tier = by;
		reading = true;
		problem = null;
		try {
			const { items, month_start } = await pageForClaude(controller);
			const found = await readMath({
				page_id: controller.page.id,
				title: 'Handwritten math',
				// What is around it is enough to tell signs apart, and keeps this cheap.
				items: items.filter((item) => item.visible),
				image,
				existing: [],
				month_start,
				tier: by
			});
			text = found.equations.map((tex) => tex.replace(/\s*\n\s*/g, ' ')).join('\n');
			unsure = found.unsure;
		} catch (e) {
			problem = e as CoreError;
		} finally {
			reading = false;
		}
	}
	void read('everyday');

	function use(replace: boolean) {
		controller.insertMath(equations, replace);
		onclose();
	}
</script>

<Dialog title="Handwriting to equation" width={560} {onclose}>
	{#if image}
		<img src="data:image/jpeg;base64,{image}" alt="Your handwriting" />
	{/if}
	{#if problem}
		<Problem {problem} onretry={() => read(tier)} />
		<button class="quiet" onclick={() => read(tier)}>Try again</button>
	{:else if reading}
		<p role="status">Reading your handwriting…</p>
	{:else if text !== null}
		<div class="result" role="group" aria-label="Result">
			{#each equations as tex, i (i)}
				<!-- KaTeX escapes what it is given. -->
				<!-- eslint-disable-next-line svelte/no-at-html-tags -->
				<div>{@html mathHtml(tex, true)}</div>
			{/each}
		</div>
		<p>
			{#if unsure}Not sure: {unsure}{:else}Compare it with your handwriting before you use it.{/if}
		</p>
		<label>
			LaTeX, one equation on each line
			<textarea rows="2" spellcheck="false" bind:value={text}></textarea>
		</label>
		<div class="buttons">
			<button class="main" disabled={!right} onclick={() => use(false)}>Add below</button>
			<button disabled={!right} onclick={() => use(true)}>Replace handwriting</button>
			{#if tier === 'everyday'}
				<button class="quiet" onclick={() => read('hard')}>Read again with a smarter model</button>
			{/if}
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
	.result {
		overflow: auto hidden;
		padding: 4px 12px;
		border-radius: 10px;
		background: var(--hover);
		font-size: 17px;
	}
	.result :global(.katex-display) {
		margin: 8px 0;
	}
	p {
		margin: 10px 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	label {
		display: grid;
		gap: 5px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	textarea {
		padding: 9px 11px;
		border: 1px solid var(--line);
		border-radius: 9px;
		outline: none;
		background: var(--paper);
		color: var(--ink);
		font: 13px var(--mono);
		field-sizing: content;
		resize: none;
	}
	textarea:focus {
		border-color: var(--accent);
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
