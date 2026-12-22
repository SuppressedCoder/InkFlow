<script lang="ts">
	import Pencil from '@lucide/svelte/icons/pencil';
	import Trash from '@lucide/svelte/icons/trash-2';
	import Undo from '@lucide/svelte/icons/undo-2';
	import X from '@lucide/svelte/icons/x';
	import Answer from '#lib/claude/Answer.svelte';
	import type { Card } from '#lib/ipc.ts';
	import { typing } from '#lib/ui/shortcuts.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import CardForm from './CardForm.svelte';
	import { waitText } from './cards.svelte.ts';
	import { Session, type Scope } from './session.svelte.ts';

	let {
		scope,
		onclose,
		onopen
	}: { scope: Scope; onclose: () => void; onopen: (page: string, object: string | null) => void } =
		$props();

	const RATINGS = ['Again', 'Hard', 'Good', 'Easy'];

	const session = new Session();
	// svelte-ignore state_referenced_locally
	attempt(session.start(scope));
	const { card, turned, done, left } = $derived(session);
	let editing = $state(false);

	const turn = () => (session.turned = true);
	const rate = (rating: number) => attempt(session.rate(rating));
	const undo = () => attempt(session.undo());

	function keydown(e: KeyboardEvent) {
		if (typing(e.target)) return;
		const rating = '1234'.indexOf(e.key) + 1;
		if (e.key === 'Escape') onclose();
		else if (e.key === ' ' || e.key === 'Enter') {
			// Space on a focused button should press that button.
			if ((e.target as Element).closest('button')) return;
			if (!card) onclose();
			else if (turned) rate(3);
			else turn();
		} else if (rating && e.key && turned) rate(rating);
		else if (e.key.toLowerCase() === 'z' && session.canUndo) undo();
		else return;
		e.preventDefault();
	}

	/** Keeps the keys working after the button that was pressed is gone. */
	const focus = (element: HTMLElement) => element.focus();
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

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="review"
	role="dialog"
	aria-label="Study flashcards"
	aria-modal="true"
	tabindex="-1"
	{@attach focus}
	onkeydown={(e) => {
		e.stopPropagation();
		keydown(e);
	}}
>
	<header>
		<button class="icon" title="Stop studying (Esc)" aria-label="Stop studying" onclick={onclose}>
			<X size={19} />
		</button>
		<div
			class="progress"
			role="progressbar"
			aria-label="Cards done"
			aria-valuenow={done}
			aria-valuemax={done + left}
		>
			<div style="scale:{done / Math.max(1, done + left)} 1"></div>
		</div>
		<span class="left">{left} left</span>
		<button
			class="icon"
			title="Take back the last answer (Z)"
			aria-label="Take back the last answer"
			disabled={!session.canUndo}
			onclick={undo}><Undo size={18} /></button
		>
	</header>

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
					<div class={['card', { turned }]}>
						<div class="face front" inert={turned}>
							<div class="text"><Answer text={card.front} /></div>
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
				<button class="show" title="Show answer (Space)" onclick={turn}>Show answer</button>
			{/if}
		</div>
	{:else if session.loaded}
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
			<button class="show" onclick={onclose}>Back to notes</button>
		</div>
	{/if}
</div>

<style>
	.review {
		position: fixed;
		z-index: 40;
		inset: 0;
		display: flex;
		flex-direction: column;
		outline: none;
		background: var(--rail);
	}
	header {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 16px;
	}
	.icon {
		display: grid;
		flex: none;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 9px;
		color: var(--ink-soft);
	}
	.icon:hover:not(:disabled) {
		background: var(--hover);
		color: var(--ink);
	}
	.icon:disabled {
		opacity: 0.35;
	}
	.progress {
		flex: 1;
		height: 5px;
		overflow: hidden;
		border-radius: 3px;
		background: var(--pressed);
	}
	.progress div {
		height: 100%;
		border-radius: 3px;
		background: var(--accent);
		transform-origin: left;
		transition: scale 200ms var(--ease);
	}
	.left {
		min-width: 52px;
		color: var(--ink-soft);
		font-size: 13px;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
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
		margin-right: auto;
		padding: 5px 9px;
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
	.show {
		height: 48px;
		padding: 0 28px;
		border-radius: 13px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 15px;
		font-weight: 600;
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
	.rate.good small {
		color: inherit;
		opacity: 0.85;
	}
	.show:active,
	.rate:active {
		scale: 0.98;
	}
	.end {
		display: grid;
		flex: 1;
		place-content: center;
		justify-items: center;
		padding-bottom: 60px;
		text-align: center;
	}
	h2 {
		margin: 0;
		font-size: 24px;
		letter-spacing: -0.015em;
	}
	.end p {
		margin: 6px 0 22px;
		color: var(--ink-soft);
	}
</style>
