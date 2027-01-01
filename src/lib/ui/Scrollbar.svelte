<script lang="ts">
	/**
	 * A scrollbar that takes no room, for a list whose rows reach to its edge. What scrolls has to
	 * be one element in `of`, and both have to stand in something positioned.
	 */
	let { of }: { of: HTMLElement | undefined } = $props();

	let thumb = $state.raw<{ top: number; height: number } | null>(null);
	let held: { y: number; from: number } | null = null;

	$effect(() => {
		const box = of;
		if (!box) return;
		const look = () => {
			const { clientHeight, scrollHeight, scrollTop, offsetTop } = box;
			const beyond = scrollHeight - clientHeight;
			const height = Math.max(32, clientHeight ** 2 / scrollHeight);
			thumb = beyond > 1 ? { top: offsetTop + (scrollTop / beyond) * (clientHeight - height), height } : null;
		};
		const sizes = new ResizeObserver(look);
		sizes.observe(box);
		sizes.observe(box.firstElementChild!);
		box.addEventListener('scroll', look, { passive: true });
		return () => {
			sizes.disconnect();
			box.removeEventListener('scroll', look);
		};
	});

	function drag(e: PointerEvent) {
		if (!held || !of || !thumb) return;
		const beyond = of.scrollHeight - of.clientHeight;
		of.scrollTop = held.from + ((e.clientY - held.y) * beyond) / (of.clientHeight - thumb.height);
	}
</script>

{#if thumb}
	<div
		class="scrollbar"
		aria-hidden="true"
		style="top:{thumb.top}px;height:{thumb.height}px"
		onpointerdown={(e) => {
			held = { y: e.clientY, from: of!.scrollTop };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={drag}
		onlostpointercapture={() => (held = null)}
	></div>
{/if}

<style>
	.scrollbar {
		position: absolute;
		z-index: 6;
		right: 0;
		width: 12px;
		padding: 2px 3px 2px 5px;
		opacity: 0;
		touch-action: none;
		transition: opacity 200ms;
	}
	.scrollbar::before {
		content: '';
		display: block;
		height: 100%;
		border-radius: 4px;
		background: color-mix(in srgb, var(--ink) 30%, transparent);
	}
	:global(:hover) > .scrollbar,
	.scrollbar:active {
		opacity: 1;
	}
</style>
