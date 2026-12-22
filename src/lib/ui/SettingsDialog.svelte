<script lang="ts">
	import { settings } from '#lib/settings.svelte.ts';
	import Dialog from './Dialog.svelte';
	import Papers from './Papers.svelte';

	let { onclose, onpentest }: { onclose: () => void; onpentest: () => void } = $props();

	const THEMES = [
		{ id: 'system', name: 'Match system' },
		{ id: 'light', name: 'Light' },
		{ id: 'dark', name: 'Dark' }
	] as const;
</script>

<Dialog title="Settings" width={520} {onclose}>
	<section>
		<h3 id="theme">Theme</h3>
		<div class="choices" role="radiogroup" aria-labelledby="theme">
			{#each THEMES as theme (theme.id)}
				<button
					role="radio"
					aria-checked={settings.get('theme') === theme.id}
					onclick={() => settings.set('theme', theme.id)}>{theme.name}</button
				>
			{/each}
		</div>
	</section>
	<section>
		<h3 id="paper">Paper for new pages</h3>
		<div role="radiogroup" aria-labelledby="paper">
			<Papers
				current={settings.get('page.template')}
				onpick={(paper) => settings.set('page.template', paper)}
			/>
		</div>
		<p>Right-click a page in the sidebar to change its paper.</p>
	</section>
	<section>
		<h3>Drawing</h3>
		<label>
			<input
				type="checkbox"
				checked={settings.get('ink.touch')}
				onchange={(e) => settings.set('ink.touch', e.currentTarget.checked)}
			/>
			Draw with a finger
		</label>
		<p>When this is off, one finger moves the page and a resting palm leaves no marks.</p>
		<button class="plain" onclick={onpentest}>Test how fast your pen is</button>
	</section>
</Dialog>

<style>
	section {
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	section:first-of-type {
		padding-top: 4px;
		border: 0;
	}
	h3 {
		margin: 0 0 8px;
		font-size: 14px;
		font-weight: 600;
	}
	p {
		margin: 6px 0 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.choices {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 10px;
		background: var(--hover);
	}
	.choices button {
		padding: 5px 14px;
		border-radius: 7px;
	}
	.choices button[aria-checked='true'] {
		background: var(--raised);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.18);
		font-weight: 550;
	}
	label {
		display: flex;
		align-items: center;
		gap: 9px;
	}
	input {
		width: 16px;
		height: 16px;
		margin: 0;
		accent-color: var(--accent);
	}
	.plain {
		margin-top: 10px;
		padding: 6px 12px;
		border-radius: 8px;
		background: var(--hover);
	}
	.plain:hover {
		background: var(--pressed);
	}
</style>
