<script lang="ts">
	import '@fontsource-variable/source-serif-4';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import Answer from '#lib/claude/Answer.svelte';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import Figure from './Figure.svelte';
	import { blocks, LETTERS, showLabel, type QuestionObject } from './question.ts';

	let {
		id = '',
		object,
		controller = null
	}: {
		id?: string;
		object: QuestionObject;
		/** Null while the question is only being measured. */
		controller?: PageController | null;
	} = $props();

	const right = $derived(object.shown && object.picked === object.answer);
	/** Heights that are 0 have not been measured, so the text takes what it needs. */
	const sizes = $derived(new Map(blocks(object).map((b) => [b.key, b.h])));
	const tall = (key: string) => {
		const h = sizes.get(key);
		return h ? `height:${h}px` : '';
	};
	const details = $derived(
		[
			object.exam,
			object.kind === 'mcq' ? 'Multiple choice' : 'Free response',
			{ yes: 'Calculator allowed', no: 'No calculator', '': '' }[object.calculator]
		]
			.filter(Boolean)
			.join(' · ')
	);

	function pick(letter: string) {
		if (object.shown) return;
		controller?.changeQuestion(id, (q) => ({ ...q, picked: q.picked === letter ? '' : letter }));
	}
	const show = (shown: boolean) =>
		controller?.changeQuestion(id, (q) => ({ ...q, shown, picked: shown ? q.picked : '' }));
</script>

<section class="question" aria-label="Question {object.number}">
	<header style={tall('head')}>
		<strong>Question {object.number}</strong>
		<span>{details}</span>
	</header>
	<div class="text" data-block="stem" style={tall('stem')}>
		<Answer text={object.stem} />
		{#if object.figure}<Figure svg={object.figure} alt="Figure for question {object.number}" />{/if}
		{#if object.missing}<p class="missing">Not shown here, see the original: {object.missing}</p>{/if}
	</div>
	{#if object.kind === 'mcq'}
		<div class="text choices" data-block="choices" style={tall('choices')} role="radiogroup" aria-label="Choices">
			{#each object.choices as choice, i (i)}
				{const letter = $derived(LETTERS[i]!)}
				{const answer = $derived(object.shown && letter === object.answer)}
				<div class={['choice', { answer, wrong: object.shown && !answer && letter === object.picked }]}>
					<button
						data-ui
						role="radio"
						aria-checked={object.picked === letter}
						aria-label="Choice {letter}"
						disabled={object.shown}
						onclick={() => pick(letter)}>{letter}</button
					>
					<Answer text={choice} />
				</div>
			{/each}
		</div>
		{#if object.shown || !controller}
			<div class="text why" data-block="why" style={tall('why')}>
				{#if !object.answer}
					<p><strong>No choice seems right.</strong> Check the original question.</p>
				{:else}
					<p class={{ right }}>
						{#if right}<Check size={17} /> Right.
						{:else if object.picked}<X size={17} /> The answer is ({object.answer}).
						{:else}The answer is ({object.answer}).{/if}
					</p>
				{/if}
				<Answer text={object.why} />
				{#if !object.sourced}<p class="missing">Claude worked this answer out, so it can be wrong.</p>{/if}
			</div>
		{/if}
		<footer style={tall('foot')}>
			{#if object.shown}
				<button data-ui onclick={() => show(false)}>Try again</button>
			{:else}
				<button data-ui class="main" disabled={!object.picked} onclick={() => show(true)}>Check answer</button>
			{/if}
		</footer>
	{:else}
		{#each object.parts as part, i (i)}
			<div class="text prompt" data-block="prompt{i}" style={tall(`prompt${i}`)}>
				{#if part.label}<span class="label">{showLabel(part.label)}</span>{/if}
				<Answer text={part.prompt} />
			</div>
			<div
				class="space"
				style={tall(`answer${i}`)}
				role="group"
				aria-label={part.label ? `Answer to part ${part.label}` : 'Answer'}
			></div>
		{/each}
	{/if}
</section>

<style>
	.question {
		width: 100%;
		height: 100%;
		border: 1px solid var(--line);
		border-radius: 4px;
		background: var(--raised);
		/* Pressing the text of a question draws, types, or selects like anywhere on the page. */
		pointer-events: none;
	}
	.question :global([data-ui]) {
		pointer-events: auto;
	}
	header {
		display: flex;
		align-items: baseline;
		gap: 12px;
		padding: 14px 20px 0;
		white-space: nowrap;
	}
	header strong {
		font-size: 15px;
		font-weight: 650;
	}
	header span {
		overflow: hidden;
		color: var(--ink-soft);
		font-size: 13px;
		text-overflow: ellipsis;
	}
	.text {
		padding: 6px 20px 12px;
		font: 17px/1.5 'Source Serif 4 Variable', Georgia, serif;
	}
	.text :global(.answer) {
		user-select: none;
		-webkit-user-select: none;
	}
	.text p {
		margin: 0 0 6px;
	}
	.text .missing {
		margin: 8px 0 0;
		color: var(--ink-soft);
		font: 13px/1.45 var(--font);
	}
	.prompt {
		padding-top: 14px;
		display: flex;
		gap: 10px;
	}
	.prompt :global(.answer) {
		flex: 1;
		min-width: 0;
	}
	.choice {
		display: flex;
		gap: 12px;
		padding: 5px 0;
	}
	.choice :global(.answer) {
		flex: 1;
		min-width: 0;
		padding-top: 1px;
	}
	.choice button {
		flex: none;
		width: 28px;
		height: 28px;
		border: 1.5px solid var(--ink-soft);
		border-radius: 50%;
		font: 600 14px var(--font);
	}
	.choice button:hover:not(:disabled) {
		background: var(--hover);
	}
	.choice button[aria-checked='true'] {
		border-color: var(--ink);
		background: var(--ink);
		color: var(--raised);
	}
	.choice.answer button {
		border-color: var(--right);
		background: var(--right);
		color: var(--raised);
	}
	.choice.wrong button {
		border-color: var(--danger);
		background: var(--danger);
		color: var(--raised);
	}
	.why > p:first-child {
		display: flex;
		align-items: center;
		gap: 6px;
		font: 600 15px var(--font);
	}
	.why > p.right {
		color: var(--right);
	}
	.space {
		margin: 0 20px;
		border: 1px solid var(--line);
		border-radius: 3px;
		background: var(--paper);
	}
	footer {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 20px 6px;
	}
	footer button {
		height: 34px;
		padding: 0 13px;
		border-radius: 8px;
		background: var(--hover);
		font-weight: 550;
	}
	footer button:hover:not(:disabled) {
		background: var(--pressed);
	}
	footer .main:not(:disabled) {
		background: var(--accent);
		color: var(--on-accent);
	}
	footer button:disabled {
		opacity: 0.45;
	}
</style>
