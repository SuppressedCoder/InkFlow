<script lang="ts">
	import { page } from '$app/state';
</script>

<div role="alert">
	<h1>InkFlow ran into a problem</h1>
	<p>Your notes are saved up to a moment ago. Reload to carry on.</p>
	{#if page.error}<p class="detail">{page.error.message}</p>{/if}
	<button onclick={() => location.reload()}>Reload</button>
</div>

<style>
	div {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 8px;
		height: 100%;
		text-align: center;
	}
	h1 {
		margin: 0;
		font-size: 20px;
		letter-spacing: -0.01em;
	}
	p {
		margin: 0;
		color: var(--ink-soft);
	}
	.detail {
		font-size: 13px;
	}
	button {
		margin-top: 8px;
		padding: 7px 16px;
		border-radius: 8px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
	}
</style>
