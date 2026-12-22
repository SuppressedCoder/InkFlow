<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Plus from '@lucide/svelte/icons/plus';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import Answer from '#lib/claude/Answer.svelte';
	import KeyForm from '#lib/claude/KeyForm.svelte';
	import { pageForClaude } from '#lib/claude/page.ts';
	import { call, makeCards, type Card, type CoreError, type Page } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import SidePanel, { type Side } from '#lib/ui/SidePanel.svelte';
	import { attempt, toasts } from '#lib/ui/toast.svelte.ts';
	import CardForm from './CardForm.svelte';
	import { cards, dayEnd, markedText, type CardText } from './cards.svelte.ts';

	let {
		page,
		controller,
		side = $bindable(),
		seed = $bindable(),
		onstudy
	}: {
		page: Page;
		controller: PageController | null;
		side: Side | null;
		/** Marked text to start a card from, handed over once. */
		seed: ReturnType<typeof markedText>;
		onstudy: (page: string) => void;
	} = $props();

	let list = $state.raw<Card[] | null>(null);
	$effect(() => {
		void cards.version;
		const { id } = page;
		call('card_list', { page_id: id }).then(
			(found) => {
				if (id === page.id) list = found;
			},
			(e) => toasts.error(e)
		);
	});
	const due = $derived(list?.filter((c) => c.due < dayEnd()).length ?? 0);

	let adding = $state.raw<(CardText & { object_id: string | null }) | null>(null);
	let editing = $state<string | null>(null);
	/** Changes with each new card, so the form starts empty again. */
	let round = $state(0);
	$effect(() => {
		if (!seed) return;
		adding = seed;
		round++;
		seed = null;
	});

	interface Draft extends CardText {
		object_id: string | null;
		keep: boolean;
	}
	// Drafts belong to the page they were made from, which may no longer be open.
	let made = $state<{ page: string; drafts: Draft[] } | null>(null);
	const drafts = $derived(made?.page === page.id ? made.drafts : null);
	const kept = $derived(drafts?.filter((d) => d.keep && d.front.trim() && d.back.trim()) ?? []);
	let making = $state<string | null>(null);
	let problem = $state.raw<CoreError | null>(null);

	async function make() {
		if (!controller || making) return;
		const { id, title } = page;
		making = id;
		problem = null;
		try {
			const found = await makeCards({
				page_id: id,
				title: title || 'Untitled page',
				...(await pageForClaude(controller)),
				existing: list?.map((c) => c.front) ?? []
			});
			made = {
				page: id,
				drafts: found.map(({ front, back, source }) => ({
					front,
					back,
					object_id: source || null,
					keep: true
				}))
			};
		} catch (e) {
			problem = e as CoreError;
		} finally {
			making = null;
		}
	}

	async function keepDrafts() {
		await cards.add(page.id, kept);
		made = null;
	}

	async function remove(card: Card) {
		const undo = await cards.remove(card.id);
		toasts.show('Card deleted', { action: { label: 'Undo', run: () => attempt(undo()) } });
	}

	/** Where a card came from, in a word. Null when that is gone or was never known. */
	function source(card: Card): string | null {
		const object = card.object_id && controller?.scene.get(card.object_id);
		if (!object) return null;
		return object.t === 'pdf' ? `p. ${object.page + 1}` : 'note';
	}
</script>

<SidePanel bind:side>
	<div class="tools">
		{#if due > 0}
			<button class="study" onclick={() => onstudy(page.id)}>
				Study {due} card{due === 1 ? '' : 's'}
			</button>
		{/if}
		<button onclick={() => (adding = markedText() ?? { front: '', back: '', object_id: null })}>
			<Plus size={15} /> New card
		</button>
		{#if settings.get('ai.on')}
			<button onclick={make} disabled={!controller || !!making}>
				<Sparkles size={15} />
				{making ? 'Making cards…' : controller?.selection.size ? 'Make from selection' : 'Make with Claude'}
			</button>
		{/if}
	</div>

	<div class="list">
		{#if problem}
			<div class="problem" role="alert">
				<p>{problem.message}</p>
				{#if problem.kind === 'ai_key'}
					<KeyForm
						onsaved={() => {
							problem = null;
							void make();
						}}
					/>
				{/if}
			</div>
		{/if}
		{#if adding}
			{#key round}
				<div class="new">
					<CardForm
						front={adding.front}
						back={adding.back}
						save="Add card"
						onsave={(text) => {
							attempt(cards.add(page.id, [{ ...text, object_id: adding?.object_id ?? null }]));
							adding = { front: '', back: '', object_id: null };
							round++;
						}}
						oncancel={() => (adding = null)}
					/>
				</div>
			{/key}
		{/if}
		{#if drafts}
			<section aria-label="Suggested cards">
				<p class="hint">Untick what you don’t want, and change any wording.</p>
				{#each drafts as draft, i (i)}
					<div class={['draft', { off: !draft.keep }]}>
						<input type="checkbox" aria-label="Keep card {i + 1}" bind:checked={draft.keep} />
						<div>
							<textarea rows="1" aria-label="Front of card {i + 1}" bind:value={draft.front}
							></textarea>
							<textarea rows="1" aria-label="Back of card {i + 1}" bind:value={draft.back}
							></textarea>
						</div>
					</div>
				{/each}
				<div class="decide">
					<button class="study" disabled={kept.length === 0} onclick={() => attempt(keepDrafts())}>
						Add {kept.length} card{kept.length === 1 ? '' : 's'}
					</button>
					<button onclick={() => (made = null)}>Discard</button>
				</div>
			</section>
		{/if}
		{#each list ?? [] as card (card.id)}
			{#if editing === card.id}
				<div class="new">
					<CardForm
						front={card.front}
						back={card.back}
						save="Save card"
						onsave={(text) => {
							attempt(cards.edit(card.id, text));
							editing = null;
						}}
						oncancel={() => (editing = null)}
					/>
				</div>
			{:else}
				<article>
					<div class="front"><Answer text={card.front} /></div>
					<Answer text={card.back} />
					<footer>
						{#if source(card)}
							<button class="from" onclick={() => controller?.reveal(card.object_id!, true)}
								>{source(card)}</button
							>
						{/if}
						<span>{card.state === 0 ? 'New' : card.due < dayEnd() ? 'Due' : ''}</span>
						<button title="Edit" aria-label="Edit card" onclick={() => (editing = card.id)}>
							<Pencil size={14} />
						</button>
						<button title="Delete" aria-label="Delete card" onclick={() => attempt(remove(card))}>
							<Trash size={14} />
						</button>
					</footer>
				</article>
			{/if}
		{/each}
		{#if list?.length === 0 && !adding && !drafts && !problem}
			<p class="hint">
				This page has no flashcards yet. Mark a term with its meaning and press Ctrl+Shift+K to turn
				it into one.
			</p>
		{/if}
	</div>
</SidePanel>

<style>
	.tools {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 6px 16px 10px;
	}
	.tools button,
	.decide button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 32px;
		padding: 0 11px;
		border-radius: 8px;
		background: var(--hover);
		font-weight: 550;
	}
	.tools button:hover:not(:disabled),
	.decide button:hover:not(:disabled) {
		background: var(--pressed);
	}
	.tools .study,
	.decide .study {
		background: var(--accent);
		color: var(--on-accent);
	}
	.tools .study:hover,
	.decide .study:hover:not(:disabled) {
		background: color-mix(in srgb, var(--accent) 88%, var(--ink));
	}
	button:disabled {
		opacity: 0.5;
	}
	.list {
		flex: 1;
		overflow: hidden auto;
		padding: 0 16px 16px;
	}
	.hint {
		margin: 6px 0;
		color: var(--ink-soft);
	}
	.new {
		padding: 4px 0 14px;
	}
	article {
		padding: 11px 0 8px;
		border-top: 1px solid var(--line);
	}
	.front {
		margin-bottom: 4px;
		font-weight: 600;
	}
	footer {
		display: flex;
		align-items: center;
		gap: 2px;
		height: 26px;
		margin-top: 3px;
		color: var(--ink-faint);
		font-size: 12px;
	}
	footer span {
		flex: 1;
	}
	footer button {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 7px;
		color: var(--ink-soft);
	}
	footer button:hover {
		background: var(--hover);
		color: var(--ink);
	}
	footer .from {
		width: auto;
		height: 19px;
		margin-right: 8px;
		padding: 0 7px;
		border-radius: 6px;
		background: var(--accent-soft);
		color: var(--accent);
	}
	.draft {
		display: flex;
		gap: 9px;
		padding: 8px 0;
		border-top: 1px solid var(--line);
	}
	.draft > div {
		flex: 1;
		min-width: 0;
	}
	.draft.off > div {
		opacity: 0.45;
	}
	.draft input {
		width: 16px;
		height: 16px;
		margin: 5px 0 0;
		accent-color: var(--accent);
	}
	.draft textarea {
		display: block;
		width: 100%;
		padding: 3px 7px;
		border: 0;
		border-radius: 6px;
		outline: none;
		background: none;
		field-sizing: content;
		resize: none;
	}
	.draft textarea:first-child {
		font-weight: 600;
	}
	.draft textarea:hover {
		background: var(--hover);
	}
	.draft textarea:focus {
		background: var(--raised);
		box-shadow: 0 0 0 1px var(--accent);
	}
	.decide {
		position: sticky;
		bottom: -16px;
		display: flex;
		gap: 6px;
		padding: 10px 0 16px;
		background: var(--rail);
	}
	.problem {
		display: grid;
		gap: 12px;
		margin-bottom: 12px;
		padding: 11px 13px;
		border: 1px solid var(--danger);
		border-radius: 10px;
	}
	.problem > p {
		margin: 0;
	}
</style>
