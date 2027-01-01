<script lang="ts">
	import '@fontsource-variable/source-serif-4';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Answer from '#lib/claude/Answer.svelte';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import Problem from '#lib/study/Problem.svelte';
	import Figure from './Figure.svelte';
	import { blocks, LETTERS, score, showLabel, type QuestionObject } from './question.ts';
	import { check, tidy, working } from './work.svelte.ts';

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

	const state = $derived(working.get(id));
	const total = $derived(score(object));
	const checked = $derived(object.parts.some((part) => part.marks));
	const copied = $derived(object.parts.some((part) => part.tidy));
	const edited = $derived(copied && !!controller?.edited.has(id));
	const keys = $derived((checked || copied) && controller ? controller.workKeys(object) : []);
	/** Whether the work has changed since Claude looked at it. */
	const changed = $derived(object.parts.map((part, i) => !!part.marks && !!controller && part.marks.of !== keys[i]));
	/** Whether the work has changed since the clean copy was made. */
	const old = $derived(copied && !!controller && object.parts.some((part, i) => (part.tidy?.of ?? '') !== keys[i]));
	const again = () => controller && (state?.job === 'tidy' ? tidy : check)(controller, id);
	const toggle = (at: number) =>
		controller?.changeQuestion(id, (q) => ({
			...q,
			parts: q.parts.map((part, i) => (i === at ? { ...part, open: !part.open } : part))
		}));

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
		{#if copied}
			<div class="views" data-ui role="group" aria-label="View">
				<button aria-pressed={!edited} title="Your own handwriting" onclick={() => controller?.showEdited(id, false)}>
					Raw
				</button>
				<button aria-pressed={edited} title="Claude's clean copy" onclick={() => controller?.showEdited(id, true)}>
					Edited
				</button>
			</div>
		{/if}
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
			>
				{#if edited && part.tidy}{@render copy(part.tidy)}{/if}
			</div>
			{#if !controller && part.tidy}
				<div class="space" data-block="tidy{i}">{@render copy(part.tidy)}</div>
			{/if}
			{#if part.marks}
				{const { points, comment, unsure } = $derived(part.marks)}
				<div
					class="marks"
					data-block="marks{i}"
					style={tall(`marks${i}`)}
					role="group"
					aria-label={part.label ? `Feedback on part ${part.label}` : 'Feedback'}
				>
					<p class="earned">
						<strong>{points.filter((p) => p.earned).length} of {points.length}</strong>
						{points.length === 1 ? 'point' : 'points'}
						<!-- Measured with this line's height, so showing it moves nothing. -->
						{#if changed[i]}<em>Your work has changed since</em>{/if}
						<button data-ui aria-expanded={!!part.open} onclick={() => toggle(i)}>
							Worked answer <span class={{ open: part.open }}><ChevronDown size={14} /></span>
						</button>
					</p>
					<ul>
						{#each points as point, k (k)}
							<li class={{ earned: point.earned }}>
								{#if point.earned}<Check size={16} aria-label="Earned" />{:else}<X size={16} aria-label="Not earned" />{/if}
								<div>
									<Answer text={part.rubric[k] ?? ''} />
									{#if point.note}<div class="note"><Answer text={point.note} /></div>{/if}
								</div>
							</li>
						{/each}
					</ul>
					{#if comment}<Answer text={comment} />{/if}
					{#if unsure}<div class="note"><Answer text="Hard to read: {unsure}" /></div>{/if}
				</div>
				{#if part.open || !controller}
					<div class="text solution" data-block="solution{i}" style={tall(`solution${i}`)}>
						<Answer text={part.solution || 'There is no worked answer.'} />
						{#if !object.sourced}<p class="missing">Claude worked this answer out, so it can be wrong.</p>{/if}
					</div>
				{/if}
			{/if}
		{/each}
		<footer style={tall('foot')}>
			<button
				data-ui
				class={{ main: !checked || changed.some(Boolean) }}
				disabled={state?.busy || !controller}
				onclick={() => controller && check(controller, id)}
			>
				{state?.busy && state.job === 'check' ? 'Checking…' : checked ? 'Check again' : 'Check my work'}
			</button>
			<button
				data-ui
				class={{ main: old && edited }}
				title="Makes a clean typed copy. Your handwriting stays as it is."
				disabled={state?.busy || !controller}
				onclick={() => controller && tidy(controller, id)}
			>
				{state?.busy && state.job === 'tidy' ? 'Tidying…' : copied ? 'Tidy again' : 'Tidy up'}
			</button>
			{#if total}<strong>{total[0]} of {total[1]} points</strong>{/if}
			{#if old}<span>Edited is out of date. Your work has changed since.</span>
			{:else if checked}<span>Practice feedback from Claude, which can misread or misjudge.</span>{/if}
		</footer>
		{#if state?.problem}
			<div class="problem" data-ui>
				<Problem problem={state.problem} onretry={again} />
			</div>
		{/if}
	{/if}
</section>

{#snippet copy({ text, unsure }: { text: string; unsure: string })}
	<div class="copy">
		<Answer {text} />
		{#if unsure}<div class="unsure"><Answer text="Hard to read: {unsure}" /></div>{/if}
	</div>
{/snippet}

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
	.choice button:hover:not(:disabled, [aria-checked='true']) {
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
	.copy {
		padding: 12px 16px;
		font-size: 16px;
		line-height: 1.55;
	}
	.copy .unsure {
		margin-top: 8px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.views {
		display: flex;
		align-self: center;
		margin-left: auto;
		padding: 2px;
		border-radius: 8px;
		background: var(--hover);
	}
	.views button {
		height: 24px;
		padding: 0 10px;
		border-radius: 6px;
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 550;
	}
	.views button[aria-pressed='true'] {
		background: var(--raised);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.14);
		color: var(--ink);
	}
	.marks {
		padding: 10px 20px 4px;
		font-size: 14px;
		line-height: 1.5;
	}
	.marks p,
	.marks ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.marks .earned {
		display: flex;
		align-items: center;
		gap: 5px;
		height: 28px;
	}
	.marks em {
		margin-left: 8px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.marks button {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 26px;
		margin-left: auto;
		padding: 0 9px;
		border-radius: 7px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.marks button:hover {
		background: var(--hover);
	}
	.marks button span {
		display: grid;
	}
	.marks button span.open {
		transform: rotate(180deg);
	}
	.marks li {
		display: flex;
		gap: 8px;
		padding: 4px 0;
		color: var(--danger);
	}
	.marks li.earned {
		height: auto;
		align-items: flex-start;
		color: var(--right);
	}
	.marks li > :global(svg) {
		flex: none;
		margin-top: 3px;
	}
	.marks li > div {
		min-width: 0;
		color: var(--ink);
	}
	.marks .note {
		color: var(--ink-soft);
		font-size: 13px;
	}
	.marks > :global(.answer) {
		padding: 4px 0 6px;
	}
	.solution {
		margin: 4px 20px;
		padding: 8px 14px 10px;
		border-left: 3px solid var(--line);
		font-size: 16px;
	}
	.problem {
		position: absolute;
		z-index: 1;
		top: 100%;
		left: 20px;
		width: 360px;
		margin-top: -6px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
	}
	.problem :global([role='alert']) {
		margin: 0;
	}
	footer span {
		color: var(--ink-soft);
		font-size: 13px;
	}
	footer {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 20px 6px;
	}
	footer button,
	footer strong {
		flex: none;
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
	footer .main:hover:not(:disabled) {
		background: var(--accent-over);
	}
	footer button:disabled {
		opacity: 0.45;
	}
</style>
