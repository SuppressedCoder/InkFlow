<script lang="ts" module>
	import type { Component } from 'svelte';
	import type { PaperSize } from '#lib/canvas/paper.ts';
	import type { Template } from '#lib/settings.svelte.ts';

	export interface MenuItem {
		label: string;
		icon?: Component<{ size?: number }>;
		danger?: boolean;
		run: () => void;
	}
	export interface MenuAt {
		x: number;
		y: number;
		items: MenuItem[];
		/** Color names to offer as a row of swatches. */
		colors?: { list: readonly string[]; current: string; pick: (name: string) => void };
		/** Offers the kinds of page and the page patterns. */
		paper?: {
			size: string | null;
			resize: (size: PaperSize | null) => void;
			current: string;
			pick: (paper: Template) => void;
		};
	}
</script>

<script lang="ts">
	import Papers from './Papers.svelte';
	import PaperSizes from './PaperSizes.svelte';

	let { at, onclose }: { at: MenuAt; onclose: () => void } = $props();

	let width = $state(0);
	let height = $state(0);
	const left = $derived(Math.max(8, Math.min(at.x, innerWidth - width - 8)));
	const top = $derived(Math.max(8, Math.min(at.y, innerHeight - height - 8)));

	function open(menu: HTMLElement) {
		const before = document.activeElement as HTMLElement | null;
		menu.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
		return () => {
			if (!document.activeElement || document.activeElement === document.body) before?.focus();
		};
	}
	function keydown(e: KeyboardEvent) {
		const buttons = [...(e.currentTarget as HTMLElement).querySelectorAll('button')];
		const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
		if (e.key === 'Escape' || e.key === 'Tab') onclose();
		else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') buttons[(index + 1) % buttons.length]?.focus();
		else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') buttons.at(index - 1)?.focus();
		else return;
		e.preventDefault();
		e.stopPropagation();
	}
</script>

<svelte:window
	onpointerdowncapture={(e) => {
		if (!(e.target as Element).closest('.menu')) onclose();
	}}
	onblur={onclose}
/>

<div
	class="menu"
	role="menu"
	tabindex="-1"
	bind:offsetWidth={width}
	bind:offsetHeight={height}
	style="left:{left}px;top:{top}px"
	{@attach open}
	onkeydown={keydown}
	oncontextmenu={(e) => e.preventDefault()}
>
	{#each at.items as item (item.label)}
		<button
			role="menuitem"
			class={{ danger: item.danger }}
			onclick={() => {
				const { run } = item;
				onclose();
				run();
			}}
		>
			{#if item.icon}<item.icon size={16} />{/if}
			{item.label}
		</button>
	{/each}
	{#if at.colors}
		<div class="colors">
			{#each at.colors.list as name (name)}
				<button
					role="menuitemradio"
					aria-checked={at.colors?.current === name}
					aria-label="Color {name}"
					title={name}
					style="--color:var(--tab-{name})"
					onclick={() => {
						const pick = at.colors?.pick;
						onclose();
						pick?.(name);
					}}
				></button>
			{/each}
		</div>
	{/if}
	{#if at.paper}
		<div class="paper">
			<PaperSizes
				role="menuitemradio"
				current={at.paper.size}
				onpick={(size) => {
					const resize = at.paper?.resize;
					onclose();
					resize?.(size);
				}}
			/>
			<Papers
				role="menuitemradio"
				current={at.paper.current}
				onpick={(paper) => {
					const pick = at.paper?.pick;
					onclose();
					pick?.(paper);
				}}
			/>
		</div>
	{/if}
</div>

<style>
	.menu {
		position: fixed;
		z-index: 50;
		min-width: 190px;
		padding: 5px;
		border-radius: 11px;
		background: var(--raised);
		box-shadow: var(--shadow);
		outline: none;
		transform-origin: 0 0;
		animation: pop-in 130ms var(--ease);
	}
	button[role='menuitem'],
	.colors button {
		display: flex;
		align-items: center;
		gap: 9px;
		width: 100%;
		padding: 6px 9px;
		border-radius: 7px;
		text-align: left;
	}
	:global(:where([data-large])) {
		button[role='menuitem'] {
			min-height: 44px;
		}
	}
	button:hover,
	button:focus-visible {
		background: var(--hover);
		outline: none;
	}
	.danger {
		color: var(--danger);
	}
	.paper {
		display: grid;
		gap: 6px;
		margin-top: 5px;
		padding: 6px 2px 0;
		border-top: 1px solid var(--line);
	}
	.colors {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		margin-top: 5px;
		padding: 6px 4px 2px;
		border-top: 1px solid var(--line);
	}
	.colors button {
		justify-content: center;
		padding: 5px 0;
	}
	.colors button::before {
		content: '';
		width: 16px;
		height: 16px;
		border-radius: 5px;
		background: var(--color);
	}
	.colors button[aria-checked='true'] {
		background: var(--pressed);
	}
	:global(:where([data-large])) {
		.menu {
			min-width: 240px;
		}
		.colors button {
			padding: 10px 0;
		}
	}
</style>
