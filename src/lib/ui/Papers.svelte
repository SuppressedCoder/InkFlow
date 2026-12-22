<script lang="ts">
	import type { Template } from '#lib/settings.svelte.ts';
	import { PAPERS } from './papers.ts';

	let {
		current,
		role = 'radio',
		onpick
	}: { current: string; role?: 'radio' | 'menuitemradio'; onpick: (paper: Template) => void } =
		$props();
</script>

<div class="papers">
	{#each PAPERS as paper (paper.id)}
		<button
			{role}
			aria-checked={current === paper.id}
			aria-label="{paper.name} paper"
			onclick={() => onpick(paper.id)}
		>
			<span class={['sample', paper.id]}></span>
			{paper.name}
		</button>
	{/each}
</div>

<style>
	.papers {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 4px;
	}
	button {
		display: grid;
		justify-items: center;
		gap: 4px;
		padding: 5px;
		border-radius: 8px;
		color: var(--ink-soft);
		font-size: 12px;
	}
	button:hover,
	button:focus-visible {
		background: var(--hover);
	}
	button[aria-checked='true'] {
		color: var(--ink);
		font-weight: 550;
	}
	.sample {
		width: 100%;
		min-width: 40px;
		height: 44px;
		border: 1px solid var(--line);
		border-radius: 5px;
		background-color: var(--paper);
	}
	button[aria-checked='true'] .sample {
		border-color: var(--accent);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.lined {
		background-image: linear-gradient(transparent 9px, var(--grid) 9px);
		background-size: 100% 10px;
	}
	.grid {
		background-image:
			linear-gradient(transparent 9px, var(--grid) 9px),
			linear-gradient(90deg, transparent 9px, var(--grid) 9px);
		background-size: 10px 10px;
	}
	.dotted {
		background-image: radial-gradient(circle at 5px 5px, var(--ink-faint) 0.8px, transparent 1.2px);
		background-size: 10px 10px;
	}
</style>
