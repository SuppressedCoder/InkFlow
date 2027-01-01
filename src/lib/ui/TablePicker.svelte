<script lang="ts">
	let { onpick }: { onpick: (rows: number, columns: number) => void } = $props();

	const ROWS = 6;
	const COLUMNS = 6;
	/** The cell under the pointer or with the focus, counted from 1. */
	let size = $state({ rows: 3, columns: 3 });
</script>

<div class="picker" role="group" aria-label="Table size">
	<div class="cells">
		{#each { length: ROWS * COLUMNS }, i (i)}
			{const rows = Math.floor(i / COLUMNS) + 1}
			{const columns = (i % COLUMNS) + 1}
			<button
				class={{ on: rows <= size.rows && columns <= size.columns }}
				aria-label="{rows} by {columns}"
				onpointerenter={() => (size = { rows, columns })}
				onfocus={() => (size = { rows, columns })}
				onclick={() => onpick(rows, columns)}
			></button>
		{/each}
	</div>
	<p>{size.rows} {size.rows === 1 ? 'row' : 'rows'}, {size.columns} {size.columns === 1 ? 'column' : 'columns'}</p>
</div>

<style>
	.picker {
		position: absolute;
		right: 0;
		bottom: calc(100% + 10px);
		padding: 12px;
		border-radius: 14px;
		background: var(--raised);
		box-shadow: var(--shadow);
		transform-origin: 100% 100%;
		animation: pop-in 150ms var(--ease);
	}
	.cells {
		display: grid;
		grid-template-columns: repeat(6, 26px);
		margin: -2px;
	}
	button {
		height: 26px;
		padding: 2px;
	}
	:global(:where([data-large])) {
		.cells {
			grid-template-columns: repeat(6, 36px);
		}
		button {
			height: 36px;
		}
	}
	button::before {
		content: '';
		display: block;
		height: 100%;
		border: 1px solid var(--line);
		border-radius: 4px;
	}
	button.on::before {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	p {
		margin: 8px 0 0;
		color: var(--ink-soft);
		font-size: 13px;
		text-align: center;
	}
</style>
