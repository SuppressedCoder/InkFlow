<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Answer from '#lib/claude/Answer.svelte';
	import { toScreen } from '#lib/canvas/camera.ts';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import Figure from './Figure.svelte';
	import { blocks, type QuestionObject } from './question.ts';

	/** Keeps what a question says in sight while its later parts are answered. */
	let { controller }: { controller: PageController } = $props();

	let open = $state(true);
	const pinned = $derived.by((): QuestionObject | null => {
		const { y, z } = controller.camera;
		for (const { object } of controller.placed) {
			if (object.t !== 'question' || object.kind !== 'frq' || !object.stem) continue;
			const [head, stem] = blocks(object);
			const above = object.y + head!.h + stem!.h * 0.6 < y;
			if (above && object.y + object.h > y + 260 / z) return object;
		}
		return null;
	});
	/** Beside the question if there is room, so that it doesn't cover an answer. Above it otherwise. */
	const place = $derived.by(() => {
		if (!pinned) return { left: 0, width: 0 };
		const { x } = toScreen(controller.camera, pinned);
		const right = x + pinned.w * controller.camera.z + 16;
		if (controller.clear - right >= 260) return { left: right, width: Math.min(420, controller.clear - right - 12) };
		const left = Math.max(8, x);
		return { left, width: Math.min(680, controller.clear - left - 8) };
	});
</script>

{#if pinned && place.width > 200}
	<aside data-ui aria-label="Question {pinned.number}, pinned" style="left:{place.left}px;top:{controller.covered.top}px;width:{place.width}px">
		<button aria-expanded={open} onclick={() => (open = !open)}>
			Question {pinned.number}
			<span class={{ open }}><ChevronDown size={16} /></span>
		</button>
		{#if open}
			<!-- A wheel or finger here scrolls the text, not the page behind it. -->
			<div class="text" onwheel={(e) => e.stopPropagation()}>
				<Answer text={pinned.stem} />
				{#if pinned.figure}<Figure svg={pinned.figure} alt="Figure for question {pinned.number}" />{/if}
			</div>
		{/if}
	</aside>
{/if}

<style>
	aside {
		position: absolute;
		z-index: 4;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
		cursor: default;
	}
	button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		width: 100%;
		height: 32px;
		padding: 0 12px;
		font-weight: 600;
	}
	span {
		display: grid;
	}
	span.open {
		transform: rotate(180deg);
	}
	.text {
		overflow: auto;
		max-height: 30vh;
		padding: 0 12px 10px;
		font: 15px/1.45 'Source Serif 4 Variable', Georgia, serif;
		touch-action: pan-y;
	}
</style>
