<script module lang="ts">
	let locked = $state(true);
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import Lock from '@lucide/svelte/icons/lock';
	import Unlock from '@lucide/svelte/icons/lock-open';
	import { settings } from '#lib/settings.svelte.ts';
	import type { PageController } from './controller.svelte.ts';
	import { inUnit, readLength, UNITS, type Unit } from './units.ts';

	/** Exact numbers for the selection: its size, place, turn, and line thickness. */
	let { controller, hasText }: { controller: PageController; hasText: boolean } = $props();

	const unit = $derived(settings.get('ui.unit'));
	const size = $derived(controller.selectionSize);
	const line = $derived(controller.selectionLine);
	/** Text wraps to its width, so its height follows. */
	const together = $derived(locked || hasText || controller.selectionHas('pdf') || controller.selectionHas('question'));
	let panel: HTMLElement;

	/** Uses what was typed and then shows what came of it. */
	async function commit(e: Event, use: (typed: string) => void) {
		const input = e.currentTarget as HTMLInputElement;
		use(input.value);
		await tick();
		input.value = input.dataset.now!;
	}
	const length = (use: (length: number) => void) => (e: Event) =>
		commit(e, (typed) => {
			const read = readLength(typed, unit);
			if (read !== null) use(read);
		});
	function keydown(e: KeyboardEvent) {
		const input = e.currentTarget as HTMLInputElement;
		if (e.key === 'Escape') input.value = input.dataset.now!;
		else if (e.key !== 'Enter') return;
		e.stopPropagation();
		input.blur();
	}
</script>

<!-- A press on the page ends the selection, so what was typed is used just before. -->
<svelte:window
	onpointerdowncapture={(e) => {
		const { activeElement } = document;
		if (activeElement instanceof HTMLInputElement && panel.contains(activeElement)) {
			if (!panel.contains(e.target as Node)) activeElement.blur();
		}
	}}
/>

{#snippet field(label: string, name: string, value: string, onchange: (e: Event) => void, off = false)}
	<label title={name}>
		{label}
		<input
			type="text"
			inputmode="decimal"
			aria-label={name}
			autocomplete="off"
			{value}
			data-now={value}
			disabled={off}
			{onchange}
			onkeydown={keydown}
			onfocus={(e) => e.currentTarget.select()}
		/>
	</label>
{/snippet}

<div class="sizes" role="group" aria-label="Size and place" bind:this={panel}>
	{#if size}
		<div>
			{@render field('W', 'Width', inUnit(size.w, unit), length((w) => controller.setSize('w', w, together)), size.w === 0)}
			<button
				title={together ? 'Width and height change together' : 'Width and height change separately'}
				aria-label="Keep proportions"
				aria-pressed={together}
				disabled={together && !locked}
				onclick={() => (locked = !locked)}
			>
				{#if together}<Lock size={15} />{:else}<Unlock size={15} />{/if}
			</button>
			{@render field('H', 'Height', inUnit(size.h, unit), length((h) => controller.setSize('h', h, together)), size.h === 0 || hasText)}
		</div>
		<div>
			{@render field('X', 'Distance from the left', inUnit(size.x, unit), length((x) => controller.setPlace({ x })))}
			{@render field('Y', 'Distance from the top', inUnit(size.y, unit), length((y) => controller.setPlace({ y })))}
		</div>
		{#if line !== null}
			<div>
				{@render field('Turn', 'Turn clockwise, in degrees', '0', (e) =>
					commit(e, (typed) => {
						const degrees = Number(typed.replace(',', '.').replace('°', ''));
						if (Number.isFinite(degrees)) controller.turnSelection(degrees);
					})
				)}
				{@render field('Line', 'Line thickness in pixels', line === 'mixed' ? '' : inUnit(line, 'px'), (e) =>
					commit(e, (typed) => {
						const width = readLength(typed, 'px');
						if (width) controller.setLineWidth(width);
					})
				)}
			</div>
		{/if}
		<select
			aria-label="Unit"
			value={unit}
			onchange={(e) => settings.set('ui.unit', e.currentTarget.value as Unit)}
		>
			{#each UNITS as u (u)}<option>{u}</option>{/each}
		</select>
	{/if}
</div>

<style>
	.sizes,
	.sizes div {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	.sizes {
		padding: 6px 6px 4px;
		border-top: 1px solid var(--line);
	}
	.sizes div {
		flex-wrap: nowrap;
		gap: 4px;
	}
	label {
		display: flex;
		align-items: center;
		gap: 5px;
		color: var(--ink-soft);
	}
	input,
	select {
		height: var(--press-inner);
		border: 1px solid var(--line);
		border-radius: 6px;
		background-color: var(--paper);
		color: var(--ink);
	}
	select {
		padding: 0 24px 0 8px;
		background-position: right 6px center;
	}
	input {
		width: 58px;
		padding: 0 6px;
		font-variant-numeric: tabular-nums;
	}
	input:disabled {
		opacity: 0.5;
	}
	button {
		display: grid;
		place-items: center;
		width: var(--press-inner);
		height: var(--press-inner);
		border-radius: 6px;
	}
	button:hover {
		background: var(--hover);
	}
</style>
