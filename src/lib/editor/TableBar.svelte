<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { Editor } from '@tiptap/core';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { roomOn } from '#lib/canvas/paper.ts';
	import { tableActions } from './table.ts';
	import TypingBar from './TypingBar.svelte';

	let { controller, editor }: { controller: PageController; editor: Editor } = $props();

	const run = (action: keyof typeof tableActions) => {
		const room = controller.paper ? roomOn(controller.paper) : Infinity;
		controller.page.step(() => tableActions[action](editor, room));
	};
</script>

<TypingBar {controller} label="Table">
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
</TypingBar>

<style>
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
