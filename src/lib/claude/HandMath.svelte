<script lang="ts">
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { readMath, type Ask } from '#lib/ipc.ts';
	import { isLatex, mathHtml } from '#lib/math/render.ts';
	import { handwritingFor, pictureOfSelection } from './page.ts';
	import Handwriting from './Handwriting.svelte';

	/** Reads the selected handwriting as math, and lets the student check it before it is used. */
	let { controller, onclose }: { controller: PageController; onclose: () => void } = $props();

	// The selection can't change while this is open.
	// svelte-ignore state_referenced_locally
	const image = pictureOfSelection(controller);

	let text = $state('');
	let unsure = $state('');
	const equations = $derived(text.split('\n').map((line) => line.trim()).filter(Boolean));
	const right = $derived(equations.length > 0 && equations.every(isLatex));

	async function read(tier: Ask['tier']) {
		const found = await readMath(await handwritingFor(controller, 'Handwritten math', image, tier));
		text = found.equations.map((tex) => tex.replace(/\s*\n\s*/g, ' ')).join('\n');
		unsure = found.unsure;
	}

	function use(replace: boolean) {
		controller.insertRead(equations.map((tex) => `$$${tex}$$`), replace);
		onclose();
	}
</script>

<Handwriting
	title="Handwriting to equation"
	{image}
	steps={[{ by: 'everyday' }, { by: 'hard', label: 'Read again with a smarter model' }]}
	read={(by) => read(by as Ask['tier'])}
	{unsure}
	usable={right}
	onuse={use}
	{onclose}
>
	<div class="result" role="group" aria-label="Result">
		{#each equations as tex, i (i)}
			<!-- KaTeX escapes what it is given. -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			<div>{@html mathHtml(tex, true)}</div>
		{/each}
	</div>
	<label>
		LaTeX, one equation on each line
		<textarea rows="2" spellcheck="false" bind:value={text}></textarea>
	</label>
</Handwriting>

<style>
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
	label {
		margin-top: 10px;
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
</style>
