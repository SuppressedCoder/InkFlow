<script lang="ts">
	import type { CardText } from './cards.svelte.ts';

	let {
		front = '',
		back = '',
		save,
		onsave,
		oncancel
	}: {
		front?: string;
		back?: string;
		/** What the button says. */
		save: string;
		onsave: (text: CardText) => void;
		oncancel: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let text = $state({ front, back });
	const full = $derived(!!text.front.trim() && !!text.back.trim());

	/** Puts the cursor in the first field that still needs something. */
	function focus(form: HTMLFormElement) {
		const fields = form.querySelectorAll('textarea');
		const field = fields[text.front && !text.back ? 1 : 0]!;
		field.focus();
		field.setSelectionRange(field.value.length, field.value.length);
	}
	function submit(e: Event) {
		e.preventDefault();
		if (full) onsave({ ...text });
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form
	{@attach focus}
	onsubmit={submit}
	onkeydown={(e) => {
		if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(e);
		else if (e.key === 'Escape') oncancel();
		else return;
		e.stopPropagation();
	}}
>
	<textarea aria-label="Front" placeholder="Question or term" rows="2" bind:value={text.front}
	></textarea>
	<textarea aria-label="Back" placeholder="Answer" rows="2" bind:value={text.back}></textarea>
	<div>
		<button class="save" disabled={!full} title="{save} (Ctrl+Enter)">{save}</button>
		<button type="button" class="cancel" onclick={oncancel}>Cancel</button>
	</div>
</form>

<style>
	form {
		display: grid;
		gap: 6px;
	}
	textarea {
		width: 100%;
		min-height: 58px;
		max-height: 220px;
		padding: 9px 11px;
		border: 1px solid var(--line);
		border-radius: 9px;
		outline: none;
		background: var(--raised);
		field-sizing: content;
		resize: none;
	}
	textarea:focus {
		border-color: var(--accent);
	}
	textarea::placeholder {
		color: var(--ink-faint);
	}
	div {
		display: flex;
		gap: 4px;
	}
	button {
		height: 32px;
		padding: 0 13px;
		border-radius: 8px;
	}
	.save {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
	.save:disabled {
		opacity: 0.45;
	}
	.cancel:hover {
		background: var(--hover);
	}
</style>
