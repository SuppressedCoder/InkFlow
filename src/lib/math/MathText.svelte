<script lang="ts">
	import { splitEquations } from './equations.ts';
	import { mathHtml } from './render.ts';

	/** Plain words with their equations typeset. */
	let { text }: { text: string } = $props();
</script>

{#each splitEquations(text) as part, i (i)}{#if typeof part === 'string'}{part}{:else}<span
			role="math"
			aria-label={part.tex}
			><!-- KaTeX escapes what it is given. -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html mathHtml(part.tex, false)}</span
		>{/if}{/each}
