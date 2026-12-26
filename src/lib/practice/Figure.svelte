<script lang="ts">
	import { frameDiagram } from '#lib/claude/markdown.ts';

	let { svg, alt }: { svg: string; alt: string } = $props();

	const drawing = $derived(frameDiagram(svg));
	/** Known before the picture has loaded, so nothing around it moves. */
	const [, , width, height] = $derived(/viewBox="([^"]+)"/.exec(drawing ?? '')?.[1]?.split(' ') ?? []);
</script>

{#if drawing}
	<img src="data:image/svg+xml,{encodeURIComponent(drawing)}" {alt} {width} {height} draggable="false" />
{/if}

<style>
	img {
		display: block;
		max-width: min(100%, 480px);
		height: auto;
		margin: 10px auto 0;
		border-radius: 3px;
	}
</style>
