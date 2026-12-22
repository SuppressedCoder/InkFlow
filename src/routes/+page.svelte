<script lang="ts">
	import { call } from '#lib/ipc.ts';
</script>

<main>
	{#await call('tree_load', {})}
		<p>Opening your library…</p>
	{:then tree}
		<p>{tree.notebook.length === 0 ? 'Your library is ready.' : `${tree.notebook.length} notebooks`}</p>
	{:catch error}
		<p role="alert">InkFlow couldn’t open your library. {error.message}</p>
	{/await}
</main>

<style>
	main {
		display: grid;
		place-items: center;
		height: 100%;
	}
</style>
