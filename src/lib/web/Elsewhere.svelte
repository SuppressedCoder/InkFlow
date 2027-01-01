<!-- Covers a tab whose notes went to another one. -->
<div class="cover" role="alertdialog" aria-label="Open in another tab">
	<p>InkFlow is open in another tab.</p>
	<button onclick={() => location.reload()}>Use it here</button>
</div>

<style>
	.cover {
		position: fixed;
		z-index: 80;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 14px;
		background: var(--paper);
	}
	p {
		margin: 0;
		font-size: 17px;
		font-weight: 550;
	}
	button {
		height: 44px;
		padding: 0 20px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	button:hover {
		background: var(--accent-over);
	}
</style>
