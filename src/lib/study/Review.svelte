<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash from '@lucide/svelte/icons/trash-2';
	import Undo from '@lucide/svelte/icons/undo-2';
	import Answer from '#lib/claude/Answer.svelte';
	import type { Card } from '#lib/ipc.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import CardForm from './CardForm.svelte';
	import CardNotebook from './CardNotebook.svelte';
	import type { Session } from './session.svelte.ts';
	import Stage from './Stage.svelte';
	import { waitText } from './words.ts';

	let {
		session,
		onclose,
		onopen
	}: { session: Session; onclose: () => void; onopen: (page: string, object: string | null) => void } =
		$props();

	const RATINGS = ['Again', 'Hard', 'Good', 'Easy'];

	const { card, turned, done, left } = $derived(session);
	let editing = $state(false);

	const turn = () => (session.turned = true);
	const rate = (rating: number) => attempt(session.rate(rating));
	const undo = () => attempt(session.undo());

	function key(e: KeyboardEvent): boolean {
		const rating = '1234'.indexOf(e.key) + 1;
		if (e.key === ' ' || e.key === 'Enter') {
			if (!card) onclose();
			else if (turned) rate(3);
			else turn();
		} else if (rating && turned) rate(rating);
		else if (e.key.toLowerCase() === 'z' && session.canUndo) undo();
		else return false;
		return true;
	}
</script>

{#snippet tools(card: Card)}
	<button class="from" onclick={() => onopen(card.page_id, card.object_id)}>
		{card.page || 'Untitled page'}
	</button>
	<button class="icon" title="Edit" aria-label="Edit card" onclick={() => (editing = true)}>
		<Pencil size={16} />
	</button>
	<button
		class="icon"
		title="Delete"
		aria-label="Delete card"
		onclick={() => attempt(session.remove())}><Trash size={16} /></button
	>
{/snippet}

<Stage
	label="Study flashcards"
	{done}
	total={done + left}
	left="{left} left"
	{onclose}
	onkey={key}
>
	{#snippet actions()}
		<button
			class="icon"
			title="Take back the last answer (Z)"
			aria-label="Take back the last answer"
			disabled={!session.canUndo}
			onclick={undo}><Undo size={18} /></button
		>
	{/snippet}

	{#if card}
		<div class="table">
			{#key card.id + card.due}
				{#if editing}
					<div class="face edit">
						<CardForm
							front={card.front}
							back={card.back}
							save="Save card"
							onsave={(text) => {
								attempt(session.edit(text));
								editing = false;
							}}
							oncancel={() => (editing = false)}
						/>
					</div>
				{:else}
					{const first = $derived(session.answers === 0)}
					<div class={['card', { turned, first }]}>
						<!-- The button below and the space bar do the same. The name is not on the card itself,
						     which would lose its depth and show both faces. -->
						<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
						<div
							class="face front"
							style:view-transition-name={first ? `card-${card.id}` : null}
							inert={turned}
							onclick={turn}
						>
							<div class="text"><Answer text={card.front} /></div>
							<footer><CardNotebook {card} /></footer>
						</div>
						<div class="face back" inert={!turned} aria-live="polite">
							<div class="asked"><Answer text={card.front} /></div>
							{#if turned}<div class="text"><Answer text={card.back} /></div>{/if}
							<footer>{@render tools(card)}</footer>
						</div>
					</div>
				{/if}
			{/key}
		</div>
		<div class="answers">
			{#if editing}
				<span></span>
			{:else if turned}
				{#each RATINGS as name, i (name)}
					<button
						class={['rate', name.toLowerCase()]}
						title="{name} ({i + 1})"
						aria-label="{name}, back in {waitText(card.next[i]!)}"
						onclick={() => rate(i + 1)}
					>
						{name}<small>{waitText(card.next[i]!)}</small>
					</button>
				{/each}
			{:else}
				<button class="big" title="Show answer (Space)" onclick={turn}>Show answer</button>
			{/if}
		</div>
	{:else}
		<div class="end">
			{#if session.answers > 0}
				<h2>That’s all for today</h2>
				<p>
					{session.answers} answer{session.answers === 1 ? '' : 's'}, {Math.round(
						session.remembered * 100
					)}% remembered.
				</p>
			{:else}
				<h2>Nothing is due</h2>
				<p>New cards and cards you are about to forget show up here.</p>
			{/if}
			<button class="big" onclick={onclose}>Done</button>
		</div>
	{/if}
</Stage>

<style>
	.table {
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
		padding: 8px 24px;
		perspective: 1400px;
	}
	.card {
		display: grid;
		width: min(640px, 100%);
		height: min(400px, 100%);
		transform-style: preserve-3d;
		animation: deal 220ms var(--ease);
	}
	/* The first one is there when studying begins. */
	.card.first,
	.card.first > .face {
		animation: none;
	}
	@keyframes deal {
		from {
			translate: 0 14px;
			scale: 0.97;
		}
	}
	.card.turned {
		rotate: x 180deg;
		transition: rotate 260ms var(--ease);
	}
	.face {
		display: flex;
		grid-area: 1 / 1;
		flex-direction: column;
		min-height: 0;
		padding: 28px 32px 12px;
		border-radius: 18px;
		background: var(--raised);
		box-shadow: var(--shadow);
		backface-visibility: hidden;
		/* On the faces, as a see-through card would lose its depth and show both. */
		animation: fade-in 160ms;
	}
	.front {
		cursor: pointer;
	}
	.front footer {
		margin: 8px -12px 0;
	}
	.back {
		rotate: x 180deg;
	}
	.edit {
		width: min(640px, 100%);
		padding-bottom: 24px;
	}
	.text {
		flex: 1;
		overflow: hidden auto;
		align-content: safe center;
		font-size: 21px;
		line-height: 1.4;
		text-align: center;
	}
	.text :global(:is(ul, ol)) {
		width: fit-content;
		margin-inline: auto;
		text-align: left;
	}
	.asked {
		max-height: 30%;
		overflow: hidden auto;
		padding-bottom: 14px;
		border-bottom: 1px solid var(--line);
		color: var(--ink-soft);
		text-align: center;
	}
	footer {
		display: flex;
		align-items: center;
		gap: 2px;
		margin: 8px -20px 0;
	}
	.from {
		max-width: 60%;
		min-height: var(--press-inner);
		margin-right: auto;
		padding: 0 9px;
		overflow: hidden;
		border-radius: 7px;
		color: var(--ink-soft);
		font-size: 13px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.from:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.answers {
		display: flex;
		justify-content: center;
		gap: 8px;
		min-height: 96px;
		padding: 16px 24px 28px;
	}
	.rate {
		display: grid;
		place-content: center;
		flex: 0 1 132px;
		height: 52px;
		border-radius: 13px;
		background: var(--raised);
		box-shadow: inset 0 0 0 1px var(--line);
		font-size: 15px;
		font-weight: 600;
		text-align: center;
		animation: rise-in 180ms var(--ease) backwards;
	}
	.rate:nth-child(2) {
		animation-delay: 25ms;
	}
	.rate:nth-child(3) {
		animation-delay: 50ms;
	}
	.rate:nth-child(4) {
		animation-delay: 75ms;
	}
	.rate small {
		color: var(--ink-soft);
		font-size: 12px;
		font-weight: 400;
	}
	.rate:hover {
		box-shadow: inset 0 0 0 1.5px var(--ink-soft);
	}
	.rate.again {
		color: var(--danger);
	}
	.rate.good {
		background: var(--accent);
		box-shadow: none;
		color: var(--on-accent);
	}
	.rate.good:hover {
		background: var(--accent-over);
	}
	.rate.good small {
		color: inherit;
		opacity: 0.85;
	}
	.rate:active {
		scale: 0.98;
	}
</style>
