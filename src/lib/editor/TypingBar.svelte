<script lang="ts">
	import type { Snippet } from 'svelte';
	import { placeBar } from '#lib/canvas/bar.ts';
	import { toScreen } from '#lib/canvas/camera.ts';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';

	/** The bar that belongs to the text or the table that is being typed in. */
	let { controller, label, children }: { controller: PageController; label: string; children: Snippet } = $props();

	let width = $state(0);
	let height = $state(0);
	const place = $derived.by(() => {
		const item = controller.placed.find((p) => p.id === controller.editing);
		if (!item) return null;
		const { z } = controller.camera;
		const box = { ...toScreen(controller.camera, item.object), w: item.box.w * z, h: item.box.h * z };
		// The grip of the text is above it.
		return placeBar(controller, box, { w: width, h: height }, { above: 14 * z + 4 });
	});

	// The page keeps the line that is typed clear of it.
	$effect(() => {
		controller.typingBar = place && { ...place, w: width, h: height };
		return () => (controller.typingBar = null);
	});
</script>

<!-- A press here must not take the caret out of the text. -->
<!-- svelte-ignore a11y_interactive_supports_focus -->
<div
	class="bar"
	data-ui
	role="toolbar"
	aria-label={label}
	style={place ? `left:${place.x}px;top:${place.y}px` : 'display:none'}
	bind:offsetWidth={width}
	bind:offsetHeight={height}
	onmousedown={(e) => e.preventDefault()}
>
	{@render children()}
</div>

<style>
	.bar {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 1px;
		width: max-content;
		max-width: calc(100% - 16px);
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
</style>
