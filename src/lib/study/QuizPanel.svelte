<script lang="ts">
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { pageForClaude } from '#lib/claude/page.ts';
	import { call, makeQuiz, type CoreError, type Page, type Quiz } from '#lib/ipc.ts';
	import SidePanel from '#lib/ui/SidePanel.svelte';
	import { attempt, toasts } from '#lib/ui/toast.svelte.ts';
	import Problem from './Problem.svelte';
	import { quizzes } from './quizzes.svelte.ts';

	let {
		page,
		controller,
		onclose,
		onquiz
	}: {
		page: Page;
		controller: PageController | null;
		onclose: () => void;
		onquiz: (quiz: Quiz) => void;
	} = $props();

	let list = $state.raw<Quiz[] | null>(null);
	$effect(() => {
		void quizzes.version;
		const { id } = page;
		call('quiz_list', { page_id: id }).then(
			(found) => {
				if (id === page.id) list = found;
			},
			(e) => toasts.error(e)
		);
	});

	let making = $state(false);
	let problem = $state.raw<CoreError | null>(null);

	async function make() {
		if (!controller || making) return;
		const { id, title } = page;
		making = true;
		problem = null;
		try {
			const seen = await pageForClaude(controller);
			const draft = await makeQuiz({ page_id: id, title: title || 'Untitled page', ...seen, existing: [] });
			await quizzes.add(id, draft);
		} catch (e) {
			problem = e as CoreError;
		} finally {
			making = false;
		}
	}

	async function remove(quiz: Quiz) {
		const undo = await quizzes.remove(quiz.id);
		toasts.show('Quiz deleted', { action: { label: 'Undo', run: () => attempt(undo()) } });
	}
</script>

<SidePanel name="quizzes" {onclose}>
	<div class="body">
		<button class="make" onclick={make} disabled={!controller || making}>
			<Sparkles size={15} />
			{making
				? 'Writing a quiz…'
				: controller?.selection.size
					? 'Make a quiz from selection'
					: 'Make a quiz on this page'}
		</button>
		{#if problem}<Problem {problem} onretry={make} />{/if}
		{#each list ?? [] as quiz (quiz.id)}
			<article>
				<button class="open" onclick={() => onquiz(quiz)}>
					<strong>{quiz.title}</strong>
					<span>
						{quiz.questions.length} questions{quiz.last
							? `, last time ${quiz.last[0]} of ${quiz.last[1]} right`
							: ', not taken yet'}
					</span>
				</button>
				<button
					class="delete"
					title="Delete"
					aria-label="Delete quiz {quiz.title}"
					onclick={() => attempt(remove(quiz))}><Trash size={15} /></button
				>
			</article>
		{/each}
		{#if list?.length === 0 && !problem}
			<p>
				Claude writes questions about this page. Select a part of it first to be quizzed on that part
				only.
			</p>
		{/if}
	</div>
</SidePanel>

<style>
	.body {
		flex: 1;
		overflow: hidden auto;
		padding: 6px 16px 16px;
	}
	.make {
		display: flex;
		align-items: center;
		gap: 6px;
		height: var(--press);
		margin-bottom: 10px;
		padding: 0 11px;
		border-radius: 8px;
		background: var(--hover);
		font-weight: 550;
	}
	.make:hover:not(:disabled) {
		background: var(--pressed);
	}
	.make:disabled {
		opacity: 0.5;
	}
	article {
		display: flex;
		align-items: center;
		border-top: 1px solid var(--line);
	}
	.open {
		display: grid;
		flex: 1;
		margin: 4px 0 4px -9px;
		padding: 8px 9px;
		border-radius: 8px;
		text-align: left;
	}
	.open:hover,
	.delete:hover {
		background: var(--hover);
	}
	strong {
		font-weight: 600;
	}
	span,
	p {
		color: var(--ink-soft);
	}
	span {
		font-size: 13px;
	}
	p {
		margin: 6px 0;
	}
	.delete {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--press-inner);
		height: var(--press-inner);
		margin-right: -4px;
		border-radius: 7px;
		color: var(--ink-soft);
	}
</style>
