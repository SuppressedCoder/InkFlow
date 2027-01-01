<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import Paste from '@lucide/svelte/icons/clipboard-paste';
	import Scissors from '@lucide/svelte/icons/scissors';
	import SelectAll from '@lucide/svelte/icons/box-select';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import type { Point } from '#lib/canvas/geometry.ts';
	import { pasteClip, pressCopy, readClip } from './clipboard.ts';
	import Menu, { type MenuItem } from './Menu.svelte';
	import { attempt, toasts } from './toast.svelte.ts';

	let { controller, onfiles }: {
		controller: PageController;
		/** Adds pasted pictures around a point of the page. */
		onfiles: (files: File[], at: Point) => void;
	} = $props();

	async function paste(at: Point) {
		const clip = await readClip();
		if (!clip || !pasteClip(clip, controller, (files) => onfiles(files, at), at)) {
			toasts.show('There is nothing to paste yet.');
		}
	}
	const itemsAt = (at: Point): MenuItem[] => {
		const some = controller.selection.size > 0;
		return [
			...(some
				? [
						{ label: 'Cut', icon: Scissors, run: () => attempt(pressCopy(controller, true)) },
						{ label: 'Copy', icon: Copy, run: () => attempt(pressCopy(controller, false)) }
					]
				: []),
			{ label: 'Paste', icon: Paste, run: () => attempt(paste(at)) },
			{ label: 'Select all', icon: SelectAll, run: () => controller.selectAll() },
			...(some ? [{ label: 'Delete', icon: Trash, danger: true, run: () => controller.deleteSelection() }] : [])
		];
	};
</script>

{#if controller.menu}
	<Menu
		at={{ x: controller.menu.x, y: controller.menu.y, items: itemsAt(controller.menu.at) }}
		onclose={() => (controller.menu = null)}
	/>
{/if}
