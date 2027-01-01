<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { toScreen } from './camera.ts';
	import type { PageController } from './controller.svelte.ts';
	import { dragCrop, type Grip } from './crop.ts';
	import type { Rect } from './geometry.ts';

	let {
		controller,
		cropping
	}: { controller: PageController; cropping: NonNullable<PageController['cropping']> } = $props();

	const GRIPS: [grip: Grip, name: string, cursor: string][] = [
		[[-1, -1], 'top left', 'nwse'],
		[[0, -1], 'top', 'ns'],
		[[1, -1], 'top right', 'nesw'],
		[[1, 0], 'right', 'ew'],
		[[1, 1], 'bottom right', 'nwse'],
		[[0, 1], 'bottom', 'ns'],
		[[-1, 1], 'bottom left', 'nesw'],
		[[-1, 0], 'left', 'ew']
	];
	const LEAST = 24;

	const onScreen = ({ x, y, w, h }: Rect): Rect => {
		const { z } = controller.camera;
		return { ...toScreen(controller.camera, { x, y }), w: w * z, h: h * z };
	};
	const place = ({ x, y, w, h }: Rect) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
	const full = $derived(onScreen(cropping.full));
	const keep = $derived(onScreen(cropping.keep));

	let barWidth = $state(0);
	const bar = $derived.by(() => {
		const left = keep.x + keep.w / 2 - barWidth / 2;
		const top = keep.y > 64 ? keep.y - 54 : keep.y + keep.h + 16;
		return {
			left: Math.max(8, Math.min(controller.clear - barWidth - 8, left)),
			top: Math.max(8, Math.min(controller.height - 110, top))
		};
	});

	let drag: { pointer: number; grip: Grip; x: number; y: number; keep: Rect } | null = null;

	function down(e: PointerEvent, grip: Grip) {
		if (drag || e.button !== 0) return;
		e.preventDefault();
		drag = { pointer: e.pointerId, grip, x: e.clientX, y: e.clientY, keep: cropping.keep };
		(e.currentTarget as Element).setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (drag?.pointer !== e.pointerId) return;
		const { z } = controller.camera;
		const by = { x: (e.clientX - drag.x) / z, y: (e.clientY - drag.y) / z };
		controller.setCrop(dragCrop(cropping.full, drag.keep, drag.grip, by, LEAST / z));
	}
	function up(e: PointerEvent) {
		if (drag?.pointer === e.pointerId) drag = null;
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="crop" data-ui onpointermove={move} onpointerup={up} onpointercancel={up}>
	<div class="shade" style={place(full)}>
		<div style={place({ ...keep, x: keep.x - full.x, y: keep.y - full.y })}></div>
	</div>
	<div class="keep" title="Drag to move" style={place(keep)} onpointerdown={(e) => down(e, [0, 0])}></div>
	{#each GRIPS as [grip, name, cursor] (name)}
		<div
			class={['grip', { corner: grip[0] && grip[1], tall: !grip[1] }]}
			data-grip={name}
			style="left:{keep.x + (keep.w * (grip[0] + 1)) / 2}px;top:{keep.y +
				(keep.h * (grip[1] + 1)) / 2}px;cursor:{cursor}-resize"
			onpointerdown={(e) => down(e, grip)}
		></div>
	{/each}
	<div
		class="bar"
		role="toolbar"
		aria-label="Crop"
		bind:clientWidth={barWidth}
		style="left:{bar.left}px;top:{bar.top}px"
	>
		<button title="Show all of the picture again" onclick={() => controller.setCrop(cropping.full)}>
			Reset
		</button>
		<button title="Leave it as it was (Esc)" onclick={() => controller.cancelCrop()}>Cancel</button>
		<button class="done" title="Crop (Enter)" onclick={() => controller.finishCrop()}>
			<Check size={16} /> Done
		</button>
	</div>
</div>

<style>
	.crop > * {
		position: absolute;
		touch-action: none;
	}
	.shade {
		overflow: hidden;
		pointer-events: none;
	}
	.shade div {
		position: absolute;
		box-shadow: 0 0 0 100vmax rgb(20 24 34 / 0.6);
	}
	.keep {
		/* Lines at the thirds help to place a crop. */
		border: 1px solid #fff;
		--line: rgb(255 255 255 / 0.5);
		background:
			linear-gradient(90deg, transparent 33.3%, var(--line) 0 calc(33.3% + 1px), transparent 0 66.6%, var(--line) 0 calc(66.6% + 1px), transparent 0),
			linear-gradient(transparent 33.3%, var(--line) 0 calc(33.3% + 1px), transparent 0 66.6%, var(--line) 0 calc(66.6% + 1px), transparent 0);
		outline: 1px solid rgb(20 24 34 / 0.45);
		cursor: move;
	}
	.grip {
		width: 26px;
		height: 6px;
		border: 1px solid rgb(20 24 34 / 0.45);
		border-radius: 4px;
		background: #fff;
		transform: translate(-50%, -50%);
	}
	.grip.tall {
		width: 6px;
		height: 26px;
	}
	.grip.corner {
		width: 14px;
		height: 14px;
	}
	/* Bigger than it looks, for a pen or a finger. */
	.grip::after {
		content: '';
		position: absolute;
		inset: -9px;
	}
	.bar {
		display: flex;
		gap: 2px;
		padding: 4px;
		border-radius: 10px;
		background: var(--raised);
		box-shadow: var(--shadow);
	}
	.bar button {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 11px;
		border-radius: 6px;
	}
	:global(:where([data-large])) {
		.bar button {
			height: 44px;
		}
	}
	.bar button:hover {
		background: var(--hover);
	}
	.bar .done {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
</style>
