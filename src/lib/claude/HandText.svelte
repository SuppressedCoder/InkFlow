<script lang="ts">
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { CoreError, readStrokes, readText, type Ask } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { ownReader } from './own-reader.svelte.ts';
	import { handwritingFor, pictureOfSelection } from './page.ts';
	import Handwriting from './Handwriting.svelte';

	/** Reads the selected handwriting as words, and lets the student check them before they are used. */
	let { controller, onclose }: { controller: PageController; onclose: () => void } = $props();

	// The selection can't change while this is open.
	// svelte-ignore state_referenced_locally
	const image = pictureOfSelection(controller);

	let text = $state('');
	let unsure = $state('');

	// Windows reads at once and for nothing, so Claude is only asked when that isn't enough.
	const claude = settings.get('ai.on')
		? ([
				{ by: 'everyday', label: 'Read again with Claude' },
				{ by: 'hard', label: 'Read again with a smarter model' }
			] as const)
		: [];
	const steps = [...(ownReader.on ? [{ by: 'windows' as const }] : []), ...claude];

	async function read(by: Ask['tier'] | 'windows') {
		if (by === 'windows') {
			const found = (await readStrokes(controller.selectedWriting)).trim();
			if (!found) throw new CoreError('no_words', 'Windows found no words in this handwriting.');
			[text, unsure] = [found, ''];
			return;
		}
		const found = await readText(await handwritingFor(controller, 'Handwritten notes', image, by));
		[text, unsure] = [found.text, found.unsure];
	}

	function use(replace: boolean) {
		controller.insertRead(text.trim().split(/\s*\n/), replace);
		onclose();
	}
</script>

<Handwriting
	title="Handwriting to text"
	{image}
	{steps}
	{read}
	{unsure}
	usable={text.trim() !== ''}
	onuse={use}
	{onclose}
>
	<textarea aria-label="Text" rows="3" spellcheck="true" bind:value={text}></textarea>
</Handwriting>

<style>
	textarea {
		display: block;
		width: 100%;
		max-height: 260px;
		padding: 9px 11px;
		border: 1px solid var(--line);
		border-radius: 9px;
		outline: none;
		background: var(--paper);
		font-size: 15px;
		line-height: 1.5;
		field-sizing: content;
		resize: none;
	}
	textarea:focus {
		border-color: var(--accent);
	}
</style>
