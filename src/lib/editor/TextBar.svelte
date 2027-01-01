<script lang="ts">
	import Bold from '@lucide/svelte/icons/bold';
	import Check from '@lucide/svelte/icons/check';
	import Heading from '@lucide/svelte/icons/heading';
	import Italic from '@lucide/svelte/icons/italic';
	import List from '@lucide/svelte/icons/list';
	import Numbers from '@lucide/svelte/icons/list-ordered';
	import Underline from '@lucide/svelte/icons/underline';
	import type { Editor } from '@tiptap/core';
	import { toScreen } from '#lib/canvas/camera.ts';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';

	let { controller, editor }: { controller: PageController; editor: Editor } = $props();

	const FORMATS = [
		{ name: 'Bold', icon: Bold, mark: 'bold', run: () => editor.chain().focus().toggleBold().run() },
		{ name: 'Italic', icon: Italic, mark: 'italic', run: () => editor.chain().focus().toggleItalic().run() },
		{ name: 'Underline', icon: Underline, mark: 'underline', run: () => editor.chain().focus().toggleUnderline().run() },
		{ name: 'Heading', icon: Heading, mark: 'heading', run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
		{ name: 'Bulleted list', icon: List, mark: 'bulletList', run: () => editor.chain().focus().toggleBulletList().run() },
		{ name: 'Numbered list', icon: Numbers, mark: 'orderedList', run: () => editor.chain().focus().toggleOrderedList().run() }
	];

	/** What the marked text is, kept up to date as the caret moves. */
	let active = $state.raw<ReadonlySet<string>>(new Set());
	$effect(() => {
		// The editor also reports changes while its box is taken down, when state can't be set.
		const look = () =>
			queueMicrotask(() => {
				if (editor.isDestroyed) return;
				active = new Set(FORMATS.map((f) => f.mark).filter((mark) => editor.isActive(mark)));
			});
		look();
		editor.on('transaction', look);
		return () => editor.off('transaction', look);
	});

	let width = $state(0);
	let height = $state(0);
	// Above the text and its grip, or below it where there is no room.
	const place = $derived.by(() => {
		const item = controller.placed.find((p) => p.id === controller.editing);
		if (!item) return 'display:none';
		const { z } = controller.camera;
		const at = toScreen(controller.camera, item.object);
		const left = Math.max(8, Math.min(controller.clear - width - 8, at.x));
		const highest = controller.covered.top;
		const above = at.y - 14 * z - height - 4;
		const top = above >= highest ? above : Math.max(highest, at.y + item.box.h * z + 12);
		return `left:${left}px;top:${Math.min(controller.height - height - 16, top)}px`;
	});
</script>

<!-- A press here must not take the caret out of the text. -->
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	class="bar"
	data-ui
	role="toolbar"
	aria-label="Text"
	style={place}
	bind:offsetWidth={width}
	bind:offsetHeight={height}
	onmousedown={(e) => e.preventDefault()}
>
	{#each FORMATS as { name, icon: Icon, mark, run } (mark)}
		<button title={name} aria-label={name} aria-pressed={active.has(mark)} onclick={run}><Icon size={18} /></button>
	{/each}
	<span></span>
	<button class="done" title="Finish typing (Esc)" onclick={() => controller.stopEditing()}><Check size={16} /> Done</button>
</div>

<style>
	.bar {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 1px;
		width: max-content;
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
	button {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-width: 42px;
		height: 42px;
		border-radius: 6px;
	}
	button:hover {
		background: var(--hover);
	}
	button[aria-pressed='true'] {
		background: var(--accent-soft);
		color: var(--accent);
	}
	.done {
		padding: 0 12px;
	}
	span {
		width: 1px;
		height: 18px;
		margin: 0 3px;
		background: var(--line);
	}
</style>
