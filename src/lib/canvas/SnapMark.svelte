<script lang="ts">
	import { toScreen } from './camera.ts';
	import type { PageController, Snap } from './controller.svelte.ts';

	/** Lights up the anchor that the pointer has snapped to and says what a click there does. */
	let { controller, snap }: { controller: PageController; snap: Snap } = $props();

	const at = $derived(toScreen(controller.camera, snap));
</script>

<div class="snap" style="left:{at.x}px;top:{at.y}px" aria-hidden="true">
	<i></i>
	<span>{snap.does}</span>
</div>

<style>
	.snap {
		--mark: #e0218a;
		position: absolute;
		pointer-events: none;
	}
	i {
		position: absolute;
		width: 13px;
		height: 13px;
		margin: -6.5px;
		border: 2px solid var(--mark);
		background: rgb(224 33 138 / 0.25);
		box-shadow: 0 0 0 1.5px var(--raised);
	}
	span {
		position: absolute;
		top: 9px;
		left: 12px;
		padding: 0 5px;
		border-radius: 4px;
		background: var(--mark);
		color: #fff;
		font-size: 11px;
		line-height: 17px;
	}
</style>
