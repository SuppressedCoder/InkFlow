<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { Editor } from '@tiptap/core';
	import { placeBar } from '#lib/canvas/bar.ts';
	import { toScreen } from '#lib/canvas/camera.ts';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { tableActions } from './table.ts';

	let { controller, editor }: { controller: PageController; editor: Editor } = $props();

	const run = (action: keyof typeof tableActions) =>
		controller.page.step(() => tableActions[action](editor));

	let width = $state(0);
	let height = $state(0);
	const place = $derived.by(() => {
		const item = controller.placed.find((p) => p.id === controller.editing);
		if (!item) return 'display:none';
		const { z } = controller.camera;
		const box = { ...toScreen(controller.camera, item.object), w: item.box.w * z, h: item.box.h * z };
		// The grip of the table is above it.
		const { x, y } = placeBar(controller, box, { w: width, h: height }, { above: 14 * z + 4 });
		return `left:${x}px;top:${y}px`;
	});
</script>

<!-- A press here must not take the caret out of the table. -->
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	class="bar"
	data-ui
	role="toolbar"
	aria-label="Table"
	style={place}
	bind:offsetWidth={width}
	bind:offsetHeight={height}
	onmousedown={(e) => e.preventDefault()}
>
	<button title="Add a row below (Tab in the last cell)" aria-label="Add row" onclick={() => run('addRow')}>
		<Plus size={15} /> Row
	</button>
	<button title="Add a column to the right" aria-label="Add column" onclick={() => run('addColumn')}>
		<Plus size={15} /> Column
	</button>
	<span></span>
	<button title="Delete this row" aria-label="Delete row" onclick={() => run('deleteRow')}>
		<Minus size={15} /> Row
	</button>
	<button title="Delete this column" aria-label="Delete column" onclick={() => run('deleteColumn')}>
		<Minus size={15} /> Column
	</button>
	<span></span>
	<button title="Turn the top row into headings, or back" onclick={() => run('toggleHeader')}>
		Header
	</button>
	<button title="Delete the table" aria-label="Delete table" onclick={() => run('deleteTable')}>
		<Trash size={16} />
	</button>
</div>

<style>
	.bar {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 1px;
		max-width: calc(100% - 16px);
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
	button {
		display: flex;
		align-items: center;
		gap: 4px;
		height: 30px;
		padding: 0 8px;
		border-radius: 6px;
		white-space: nowrap;
	}
	:global(:where([data-large])) {
		button {
			min-width: 40px;
			height: 44px;
			justify-content: center;
		}
	}
	button:hover {
		background: var(--hover);
	}
	span {
		width: 1px;
		height: 18px;
		margin: 0 3px;
		background: var(--line);
	}
	@container (max-width: 480px) {
		button {
			gap: 1px;
			padding: 0 4px;
			font-size: 13px;
		}
		span {
			margin: 0 1px;
		}
	}
</style>
