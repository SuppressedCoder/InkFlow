<script lang="ts">
	import ClaudeApp from '#lib/claude/ClaudeApp.svelte';
	import { monthStart } from '#lib/claude/page.ts';
	import KeyForm from '#lib/claude/KeyForm.svelte';
	import { call, hasClaudeKey, preview, setClaudeKey, startOver, web } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { sync } from '#lib/sync.svelte.ts';
	import { updates } from '#lib/updates.svelte.ts';
	import WebSettings from '#lib/web/WebSettings.svelte';
	import Dialog from './Dialog.svelte';
	import Papers from './Papers.svelte';
	import PaperSizes from './PaperSizes.svelte';
	import SyncSettings from './SyncSettings.svelte';
	import { TOOL_KEYS } from './shortcuts.ts';
	import { attempt } from './toast.svelte.ts';

	let { onclose, onpentest }: { onclose: () => void; onpentest: () => void } = $props();

	let hasKey = $state<boolean | null>(null);
	let spent = $state(0);
	const load = async () => {
		spent = (await call('ai_cost', { since: monthStart() })) / 1e6;
		// A password store that can't be read is reported when someone saves a key.
		hasKey = await hasClaudeKey().catch(() => false);
	};
	attempt(load());

	/** Set after a check that found nothing. */
	let newest = $state(false);
	async function checkForUpdates() {
		newest = false;
		await updates.check();
		newest = !updates.ready;
	}

	const CAPS = [1, 2, 5, 10, 20, 50];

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
		<h3 id="layout">New pages</h3>
		<div role="radiogroup" aria-labelledby="layout">
			<PaperSizes
				current={settings.get('page.size')}
				onpick={(size) => settings.set('page.size', size)}
			/>
		</div>
		<p>
			An infinite canvas grows in every direction. The others keep one width and scroll down for as
			long as you like, with or without separate sheets.
		</p>
	</section>
	<section>
		<h3 id="paper">Paper for new pages</h3>
		<div role="radiogroup" aria-labelledby="paper">
			<Papers
				current={settings.get('page.template')}
				onpick={(paper) => settings.set('page.template', paper)}
			/>
		</div>
		<p>Right-click a page in the sidebar, or press its dots, to change its kind or paper.</p>
	</section>
	<section>
		<h3>Drawing</h3>
		<label>
			<input
				type="checkbox"
				checked={settings.fingerDraws}
				onchange={(e) => settings.set('ink.touch', e.currentTarget.checked)}
			/>
			Draw with a finger
		</label>
		<p>When this is off, one finger moves the page and a resting palm leaves no marks. Two fingers
			always move and zoom.</p>
		<label>
			<input
				type="checkbox"
				checked={settings.get('ink.snap')}
				onchange={(e) => settings.set('ink.snap', e.currentTarget.checked)}
			/>
			Hold still to straighten shapes
		</label>
		<p>
			Draw a line, arrow, circle, triangle, or box and rest the pen at the end. Keep dragging to
			resize it.
		</p>
		<label>
			<input
				type="checkbox"
				checked={settings.get('ink.anchors')}
				onchange={(e) => settings.set('ink.anchors', e.currentTarget.checked)}
			/>
			Snap to anchors
		</label>
		<p>Points of the Pen tool and the auto curve snap to the points of other drawings.</p>
		<button class="plain" onclick={onpentest}>Test how fast your pen is</button>
	</section>
	<section>
		<h3>Math</h3>
		<label>
			<input
				type="checkbox"
				checked={settings.get('text.math')}
				onchange={(e) => settings.set('text.math', e.currentTarget.checked)}
			/>
			Turn typed math into equations
		</label>
		<p>
			Type y = x^2 - 3 and go on writing. Ctrl+Z turns one back. LaTeX between dollar signs always
			works, and Alt+= starts an equation or converts what you marked.
		</p>
	</section>
	<section class="keys">
		<h3>Keys</h3>
		<dl>
			{#each TOOL_KEYS as [keys, what] (what)}
				<div>
					<dt>
						{#each keys as key (key)}{#if key === '–'}–{:else}<kbd>{key}</kbd>{/if}{/each}
					</dt>
					<dd>{what}</dd>
				</div>
			{/each}
		</dl>
		<p>These are Illustrator’s keys wherever InkFlow has the same tool, except E for the eraser.</p>
	</section>
	<section>
		<h3>Claude</h3>
		<label>
			<input
				type="checkbox"
				checked={settings.get('ai.on')}
				onchange={(e) => settings.set('ai.on', e.currentTarget.checked)}
			/>
			Use Claude
		</label>
		{#if settings.get('ai.on')}
			<p>
				When you ask a question, make cards or a quiz, or turn handwriting into an equation, the text
				of the open page and a picture of what is on screen or selected are sent to Claude. Nothing
				is sent at other times.
			</p>
			{#if !preview && !web}
				<div class="line">
					<label for="cap">Monthly limit</label>
					<select
						id="cap"
						value={String(settings.get('ai.cap'))}
						onchange={(e) => {
							const { value } = e.currentTarget;
							settings.set('ai.cap', value === 'none' ? 'none' : Number(value));
						}}
					>
						{#each CAPS as cap (cap)}<option value={String(cap)}>${cap}</option>{/each}
						<option value="none">No limit</option>
					</select>
					<span>About ${spent.toFixed(2)} used this month</span>
				</div>
			{/if}
			{#if hasKey && preview}
				<p>Questions in this preview use your own Claude plan.</p>
			{:else if hasKey}
				<div class="line">
					<span>Your API key is saved on this computer.</span>
					<button class="plain" onclick={() => attempt(setClaudeKey(null).then(load))}>
						Remove key
					</button>
				</div>
			{:else if hasKey === false}
				<div class="key"><KeyForm onsaved={() => attempt(load())} /></div>
			{/if}
			<div class="key"><ClaudeApp /></div>
		{/if}
	</section>
	{#if sync.status}
		<section>
			<h3>Sync</h3>
			<SyncSettings status={sync.status} />
		</section>
	{/if}
	{#if web}
		<section>
			<h3>On this device</h3>
			<WebSettings />
		</section>
	{/if}
	{#if preview}
		<section>
			<h3>This preview</h3>
			<p>
				Notes you write here stay in this browser. Sync, updates, and the connection to the Claude
				app are only in the desktop app.
			</p>
			<button class="plain" onclick={() => attempt(startOver())}>
				Delete my changes and start over
			</button>
		</section>
	{/if}
	{#if updates.version}
		<section>
			<h3>Updates</h3>
			<div class="line">
				<span>
					InkFlow {updates.version}.
					{#if !updates.on}This copy was built from source and doesn’t update itself.
					{:else if updates.ready}Version {updates.ready} is ready.
					{:else if updates.checking}Checking for updates…
					{:else if newest}This is the newest version.
					{:else}New versions download in the background.{/if}
				</span>
				{#if updates.ready}
					<button class="plain" onclick={() => attempt(updates.restart())}>Restart to update</button>
				{:else if updates.on}
					<button
						class="plain"
						disabled={updates.checking}
						onclick={() => attempt(checkForUpdates())}>Check now</button
					>
				{/if}
			</div>
		</section>
	{/if}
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
	dl {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
		gap: 7px 16px;
		margin: 0;
		font-size: 13px;
	}
	dl div {
		display: flex;
		align-items: baseline;
		gap: 9px;
	}
	dt {
		display: flex;
		flex: none;
		gap: 3px;
		min-width: 68px;
	}
	dd {
		margin: 0;
	}
	kbd {
		flex: none;
		min-width: 21px;
		padding: 1px 6px;
		border: 1px solid var(--line);
		border-radius: 5px;
		background: var(--paper);
		font-size: 12px;
		font-family: inherit;
		font-weight: 550;
		text-align: center;
	}
	/* Without a keyboard there are no keys to look up. */
	@media (hover: none) and (max-width: 600px) {
		.keys {
			display: none;
		}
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
	.line {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 12px;
	}
	.line span {
		color: var(--ink-soft);
		font-size: 13px;
	}
	.line .plain {
		margin: 0 0 0 auto;
	}
	.key {
		margin-top: 14px;
	}
	select {
		height: 30px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: 8px;
		background: var(--paper);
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
