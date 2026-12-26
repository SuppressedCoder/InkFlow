<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import Answer from '#lib/claude/Answer.svelte';
	import type { Quiz } from '#lib/ipc.ts';
	import { attempt, toasts } from '#lib/ui/toast.svelte.ts';
	import { cards } from './cards.svelte.ts';
	import { quizzes } from './quizzes.svelte.ts';
	import Stage from './Stage.svelte';
	import { shuffled } from './words.ts';

	let {
		quiz,
		onclose,
		onopen
	}: { quiz: Quiz; onclose: () => void; onopen: (page: string, object: string | null) => void } =
		$props();

	const load = () => quiz.questions.map((q) => shuffled(q));
	let questions = $state.raw(load());
	let results = $state.raw<boolean[]>([]);
	/** The choice that was pressed, or the text that was written. */
	let given = $state<string | null>(null);
	let written = $state('');
	let carded = $state(false);

	const question = $derived(questions[results.length] ?? null);
	const free = $derived(question?.choices.length === 0);
	const missed = $derived(questions.filter((_, i) => results[i] === false));

	function next(right: boolean) {
		results = [...results, right];
		given = null;
		written = '';
		if (results.length === questions.length) attempt(quizzes.finish(quiz.id, results));
	}
	function again() {
		questions = load();
		results = [];
		carded = false;
	}
	async function makeCards() {
		carded = true;
		const made = missed.map((q) => ({
			front: q.question,
			back: q.answer,
			object_id: q.source || null
		}));
		await cards.add(quiz.page_id, made);
		toasts.show(`${made.length} flashcard${made.length === 1 ? '' : 's'} added`);
	}

	function key(e: KeyboardEvent): boolean {
		if (!question) return false;
		const index = '1234'.indexOf(e.key);
		if (given === null) {
			const choice = index >= 0 && question.choices[index];
			if (!choice) return false;
			given = choice;
		} else if (free) return false;
		else if (e.key === 'Enter' || e.key === ' ') next(given === question.answer);
		else return false;
		return true;
	}
</script>

<Stage
	label="Quiz: {quiz.title}"
	done={results.length}
	total={questions.length}
	left="{Math.min(results.length + 1, questions.length)} of {questions.length}"
	{onclose}
	onkey={key}
>
	{#if question}
		<div class="scroll">
			{#key results.length}
				<div class="question">
					<div class="ask"><Answer text={question.question} /></div>
					{#if free}
						<textarea
							aria-label="Your answer"
							placeholder="Answer in your own words"
							rows="3"
							readonly={given !== null}
							bind:value={written}
							{@attach (field: HTMLTextAreaElement) => field.focus()}
							onkeydown={(e) => {
								if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
								e.preventDefault();
								given ??= written;
							}}
						></textarea>
					{:else}
						<ol>
							{#each question.choices as choice, i (i)}
								<li>
									<button
										class={[
											given !== null && choice === question.answer && 'right',
											given === choice && choice !== question.answer && 'wrong'
										]}
										disabled={given !== null}
										onclick={() => (given = choice)}
									>
										<kbd aria-hidden="true">{i + 1}</kbd>
										<Answer text={choice} />
										{#if given !== null && choice === question.answer}
											<Check size={18} aria-label="Right answer" />
										{:else if given === choice}
											<X size={18} aria-label="Your answer, wrong" />
										{/if}
									</button>
								</li>
							{/each}
						</ol>
					{/if}
					{#if given !== null}
						<div class="why" role="status">
							{#if free}<Answer text={question.answer} />{/if}
							<Answer text={question.why} />
							{#if question.source}
								<button class="link" onclick={() => onopen(quiz.page_id, question.source)}
									>Show it in my notes</button
								>
							{/if}
						</div>
					{/if}
				</div>
			{/key}
		</div>
		<div class="answers">
			{#if given === null}
				{#if free}
					<button class="big" onclick={() => (given = written)}>Show answer</button>
				{/if}
			{:else if free}
				<button class="big quiet" onclick={() => next(false)}>I missed it</button>
				<button class="big" onclick={() => next(true)}>I had it</button>
			{:else}
				<button class="big" onclick={() => next(given === question.answer)}>
					{results.length + 1 === questions.length ? 'See result' : 'Next question'}
				</button>
			{/if}
		</div>
	{:else}
		<div class="end">
			<h2>{results.filter(Boolean).length} of {results.length} right</h2>
			<p>{missed.length === 0 ? 'You know this page.' : 'Worth another look:'}</p>
			{#if missed.length > 0}
				<ul>
					{#each missed as q (q)}
						<li>
							<Answer text={q.question} />
							<div class="was"><Answer text={q.answer} /></div>
						</li>
					{/each}
				</ul>
			{/if}
			<div class="row">
				{#if missed.length > 0 && !carded}
					<button class="big quiet" onclick={() => attempt(makeCards())}>
						Make {missed.length === 1 ? 'it a flashcard' : 'them flashcards'}
					</button>
				{/if}
				<button class="big quiet" onclick={again}>Try again</button>
				<button class="big" onclick={onclose}>Done</button>
			</div>
		</div>
	{/if}
</Stage>

<style>
	.scroll {
		flex: 1;
		min-height: 0;
		overflow: hidden auto;
		align-content: safe center;
		padding: 8px 24px;
	}
	.question {
		width: min(640px, 100%);
		margin: 0 auto;
		animation: rise-in 220ms var(--ease);
	}
	.ask {
		margin-bottom: 22px;
		font-size: 21px;
		font-weight: 600;
		line-height: 1.35;
		letter-spacing: -0.005em;
	}
	ol,
	ul {
		display: grid;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	ol button {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		min-height: 50px;
		padding: 11px 14px;
		border-radius: 12px;
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: 15px;
		text-align: left;
	}
	ol button > :global(.answer) {
		flex: 1;
		min-width: 0;
	}
	ol button:hover:not(:disabled) {
		box-shadow: inset 0 0 0 1.5px var(--ink-soft);
	}
	kbd {
		display: grid;
		flex: none;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 6px;
		background: var(--hover);
		color: var(--ink-soft);
		font: 500 12px var(--font);
	}
	ol .right > :global(svg) {
		animation: check 260ms var(--ease);
	}
	@keyframes check {
		from {
			opacity: 0;
			scale: 0.4;
		}
	}
	ol .right {
		box-shadow: inset 0 0 0 2px var(--accent);
		color: var(--accent);
		font-weight: 600;
	}
	ol .wrong {
		box-shadow: inset 0 0 0 1px var(--danger);
		color: var(--danger);
		animation: shake 280ms ease-in-out;
	}
	@keyframes shake {
		20%,
		60% {
			translate: -4px 0;
		}
		40%,
		80% {
			translate: 4px 0;
		}
	}
	textarea {
		width: 100%;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: 12px;
		outline: none;
		background: var(--raised);
		font-size: 15px;
		field-sizing: content;
		resize: none;
	}
	textarea:focus:not([readonly]) {
		border-color: var(--accent);
	}
	.why {
		margin-top: 18px;
		font-size: 15px;
		line-height: 1.5;
		animation: appear 160ms var(--ease);
	}
	.why > :global(.answer + .answer) {
		margin-top: 8px;
		color: var(--ink-soft);
	}
	@keyframes appear {
		from {
			opacity: 0;
			transform: translateY(-4px);
		}
	}
	.link {
		margin-top: 8px;
		color: var(--accent);
		font-size: 14px;
	}
	.link:hover {
		text-decoration: underline;
	}
	.answers,
	.row {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 8px;
	}
	.answers {
		min-height: 96px;
		padding: 16px 24px 28px;
	}
	ul {
		width: min(560px, 100%);
		margin-bottom: 24px;
		text-align: left;
	}
	ul li {
		padding: 12px 15px;
		border-radius: 12px;
		background: var(--raised);
		font-weight: 600;
	}
	.was {
		margin-top: 3px;
		color: var(--ink-soft);
		font-weight: 400;
	}
</style>
