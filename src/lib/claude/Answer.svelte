<script lang="ts">
	import { openLink } from '#lib/open-link.ts';
	import { renderAnswer } from './markdown.ts';

	let {
		text,
		cite = () => null,
		oncite,
		ondiagram
	}: {
		text: string;
		/** What to call a cited object. Citations are left out without it. */
		cite?: (id: string) => string | null;
		oncite?: (id: string) => void;
		/** Adds a drawing to the page. Left out while the answer is being written. */
		ondiagram?: (svg: string) => void;
	} = $props();

	const parts = $derived(renderAnswer(text, cite));
	const picture = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

	function click(e: MouseEvent) {
		const target = e.target as Element;
		const id = target.closest<HTMLElement>('[data-cite]')?.dataset.cite;
		if (id) oncite?.(id);
		const link = target.closest('a');
		if (link) {
			e.preventDefault();
			void openLink(link.href);
		}
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="answer" onclick={click}>
	{#each parts as part, i (i)}
		{#if part.kind === 'html'}
			<!-- Sanitized in markdown.ts. -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html part.html}
		{:else if part.svg}
			<figure>
				<img src={picture(part.svg)} alt="Diagram drawn by Claude" />
				{#if ondiagram}
					<button class="add" onclick={() => ondiagram(part.svg!)}>Add diagram to page</button>
				{/if}
			</figure>
		{:else}
			<p class="drawing">Drawing a diagram…</p>
		{/if}
	{/each}
</div>

<style>
	.answer {
		overflow-wrap: anywhere;
		user-select: text;
		-webkit-user-select: text;
	}
	.answer :global(> *:first-child) {
		margin-top: 0;
	}
	.answer :global(> *:last-child) {
		margin-bottom: 0;
	}
	.answer :global(:is(p, ul, ol, pre, table, blockquote)) {
		margin: 0 0 9px;
	}
	.answer :global(:is(h1, h2, h3, h4)) {
		margin: 14px 0 5px;
		font-size: 15px;
		font-weight: 650;
	}
	.answer :global(:is(ul, ol)) {
		padding-left: 20px;
	}
	.answer :global(li) {
		margin: 3px 0;
	}
	.answer :global(code) {
		padding: 1px 4px;
		border-radius: 4px;
		background: var(--hover);
		font: 13px var(--mono);
	}
	.answer :global(pre) {
		overflow-x: auto;
		padding: 9px 11px;
		border-radius: 8px;
		background: var(--hover);
	}
	.answer :global(pre code) {
		padding: 0;
		background: none;
	}
	.answer :global(table) {
		display: block;
		overflow-x: auto;
		border-collapse: collapse;
	}
	.answer :global(:is(td, th)) {
		padding: 4px 9px;
		border: 1px solid var(--line);
		text-align: left;
	}
	.answer :global(blockquote) {
		padding-left: 11px;
		border-left: 3px solid var(--line);
		color: var(--ink-soft);
	}
	.answer :global(a) {
		color: var(--accent);
	}
	.answer :global(.math) {
		overflow: auto hidden;
		margin: 0 0 9px;
		padding: 2px 0;
	}
	.answer :global(.katex-display) {
		margin: 4px 0;
	}
	.answer :global(.cite) {
		margin: 0 2px;
		padding: 0 6px;
		border-radius: 6px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 12px;
		line-height: 18px;
		white-space: nowrap;
	}
	.answer :global(.cite:hover) {
		background: var(--accent);
		color: var(--on-accent);
	}
	figure {
		margin: 0 0 9px;
	}
	img {
		display: block;
		max-width: 100%;
		height: auto;
		border: 1px solid var(--line);
		border-radius: 8px;
	}
	.add {
		/* Its words start where the answer does. */
		margin: 5px 0 0 -9px;
		padding: 4px 9px;
		border-radius: 7px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.add:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.drawing {
		color: var(--ink-faint);
	}
</style>
