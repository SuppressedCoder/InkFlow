<script lang="ts" module>
	/** A part of the settings that something else can lead to. */
	export type SettingsPart = 'general' | 'pages' | 'writing' | 'claude' | 'sync' | 'keys';
</script>

<script lang="ts">
	import Cloud from '@lucide/svelte/icons/cloud';
	import File from '@lucide/svelte/icons/file';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Sliders from '@lucide/svelte/icons/sliders-horizontal';
	import ClaudeApp from '#lib/claude/ClaudeApp.svelte';
	import { monthStart } from '#lib/claude/page.ts';
	import KeyForm from '#lib/claude/KeyForm.svelte';
	import { call, hasClaudeKey, preview, setClaudeKey, startOver, web } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { sync } from '#lib/sync.svelte.ts';
	import { updates } from '#lib/updates.svelte.ts';
	import WebSettings from '#lib/web/WebSettings.svelte';
	import { AT_BOTTOM, type BarPlace } from './bar-place.ts';
	import Dialog from './Dialog.svelte';
	import { frame } from './frame.svelte.ts';
	import { fadeOver } from './motion.ts';
	import Papers from './Papers.svelte';
	import PaperSizes from './PaperSizes.svelte';
	import SyncSettings from './SyncSettings.svelte';
	import { KEYS } from './shortcuts.ts';
	import { attempt } from './toast.svelte.ts';

	let {
		at = 'general',
		onclose,
		onpentest
	}: { at?: SettingsPart; onclose: () => void; onpentest: () => void } = $props();

	// svelte-ignore state_referenced_locally
	let part = $state<SettingsPart>(at);
	const parts = $derived([
		{ id: 'general' as const, name: 'General', icon: Sliders },
		{ id: 'pages' as const, name: 'Pages', icon: File },
		{ id: 'writing' as const, name: 'Writing', icon: PenLine },
		{ id: 'claude' as const, name: 'Claude', icon: MessageCircle },
		...(sync.status ? [{ id: 'sync' as const, name: 'Sync', icon: Cloud }] : []),
		// Without a keyboard there are no keys to look up.
		...(settings.touchOnly ? [] : [{ id: 'keys' as const, name: 'Keys', icon: Keyboard }])
	]);
	const uid = $props.id();

	function keydown(e: KeyboardEvent) {
		const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		const index = parts.findIndex(({ id }) => id === part);
		const next = parts[(index + step + parts.length) % parts.length]!;
		part = next.id;
		document.getElementById(`${uid}-${next.id}`)?.focus();
	}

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

	const isAt = (place: BarPlace | null) => {
		const now = settings.get('ui.toolbar');
		return now === place || (!!now && !!place && now.x === place.x && now.y === place.y);
	};

	const TOOLBAR = [
		{ name: 'At the top', place: null },
		{ name: 'At the bottom', place: AT_BOTTOM }
	];
	const THEMES = [
		{ id: 'system', name: 'Match system' },
		{ id: 'light', name: 'Light' },
		{ id: 'dark', name: 'Dark' }
	] as const;
</script>

{#snippet option(id: string, name: string, about: string, on: boolean, change: (on: boolean) => void)}
	<label class="option">
		<span id="{uid}-{id}">{name}</span>
		<input
			type="checkbox"
			class="switch"
			aria-labelledby="{uid}-{id}"
			aria-describedby="{uid}-{id}-about"
			checked={on}
			onchange={(e) => change(e.currentTarget.checked)}
		/>
		<small id="{uid}-{id}-about">{about}</small>
	</label>
{/snippet}

{#snippet list()}
	<div class="parts" role="tablist" aria-label="Settings" tabindex="-1" onkeydown={keydown}>
		{#each parts as { id, name, icon: Icon } (id)}
			<button
				role="tab"
				id="{uid}-{id}"
				aria-selected={part === id}
				aria-controls="{uid}-part"
				tabindex={part === id ? 0 : -1}
				onclick={() => (part = id)}
			>
				<Icon size={17} /> {name}
			</button>
		{/each}
	</div>
{/snippet}

<Dialog title="Settings" width={780} side={{ list, shown: parts.find(({ id }) => id === part)?.name ?? '' }} {onclose}>
	<div role="tabpanel" id="{uid}-part" aria-labelledby="{uid}-{part}">
		{#if part === 'general'}
			<section class="row">
				<h4 id="{uid}-theme">Theme</h4>
				<div class="choices" role="radiogroup" aria-labelledby="{uid}-theme">
					{#each THEMES as theme (theme.id)}
						<button
							role="radio"
							aria-checked={settings.get('theme') === theme.id}
							onclick={() => fadeOver(() => settings.set('theme', theme.id))}>{theme.name}</button
						>
					{/each}
				</div>
			</section>
			{#if !frame.phone}
				<section class="row">
					<div>
						<h4 id="{uid}-toolbar">Toolbar</h4>
						<p id="{uid}-toolbar-about">Drag its dots to put it anywhere else.</p>
					</div>
					<div
						class="choices"
						role="radiogroup"
						aria-labelledby="{uid}-toolbar"
						aria-describedby="{uid}-toolbar-about"
					>
						{#each TOOLBAR as { name, place } (name)}
							<button
								role="radio"
								aria-checked={isAt(place)}
								onclick={() => settings.set('ui.toolbar', place)}>{name}</button
							>
						{/each}
					</div>
				</section>
			{/if}
			{#if web}
				<section>
					<h4>On this device</h4>
					<WebSettings />
				</section>
			{/if}
			{#if preview}
				<section>
					<h4>This preview</h4>
					<p>
						Notes you write here stay in this browser. Sync, updates, and the connection to the
						Claude app are only in the desktop app.
					</p>
					<button class="plain" onclick={() => attempt(startOver())}>
						Delete my changes and start over
					</button>
				</section>
			{/if}
			{#if updates.version}
				<section class="row">
					<div>
						<h4>Updates</h4>
						<p>
							InkFlow {updates.version}.
							{#if !updates.on}This copy was built from source and doesn’t update itself.
							{:else if updates.ready}Version {updates.ready} is ready.
							{:else if updates.checking}Checking for updates…
							{:else if newest}This is the newest version.
							{:else}New versions download in the background.{/if}
						</p>
					</div>
					{#if updates.ready}
						<button class="plain" onclick={() => attempt(updates.restart())}>Restart to update</button>
					{:else if updates.on}
						<button
							class="plain"
							disabled={updates.checking}
							onclick={() => attempt(checkForUpdates())}>Check now</button
						>
					{/if}
				</section>
			{/if}
		{:else if part === 'pages'}
			<section>
				<h4 id="{uid}-layout">Kind of new pages</h4>
				<div role="radiogroup" aria-labelledby="{uid}-layout">
					<PaperSizes
						current={settings.get('page.size')}
						onpick={(size) => settings.set('page.size', size)}
					/>
				</div>
				<p>
					An infinite canvas grows in every direction. The others keep one width and scroll down for
					as long as you like, with or without separate sheets.
				</p>
			</section>
			<section>
				<h4 id="{uid}-paper">Paper for new pages</h4>
				<div role="radiogroup" aria-labelledby="{uid}-paper">
					<Papers
						current={settings.get('page.template')}
						onpick={(paper) => settings.set('page.template', paper)}
					/>
				</div>
				<p>To change a page you have, right-click it in the sidebar or press its dots.</p>
			</section>
		{:else if part === 'writing'}
			<section class="options">
				{@render option(
					'finger',
					'Draw with a finger',
					'When this is off, one finger moves the page and a resting palm leaves no marks. Two fingers always move and zoom.',
					settings.fingerDraws,
					(on) => settings.set('ink.touch', on)
				)}
				{@render option(
					'straighten',
					'Hold still to straighten shapes',
					'Draw a line, arrow, circle, triangle, or box and rest the pen at the end. Keep dragging to resize it.',
					settings.get('ink.snap'),
					(on) => settings.set('ink.snap', on)
				)}
				{@render option(
					'anchors',
					'Snap to anchors',
					'Points of the Pen tool and the auto curve snap to the points of other drawings.',
					settings.get('ink.anchors'),
					(on) => settings.set('ink.anchors', on)
				)}
				{@render option(
					'math',
					'Turn typed math into equations',
					'Type y = x^2 - 3 and go on writing. Ctrl+Z turns one back. LaTeX between dollar signs always works, and Alt+= starts an equation or converts what you marked.',
					settings.get('text.math'),
					(on) => settings.set('text.math', on)
				)}
			</section>
			<section>
				<button class="plain" onclick={onpentest}>Test how fast your pen is</button>
			</section>
		{:else if part === 'claude'}
			<section class="options">
				{@render option(
					'claude-on',
					'Use Claude',
					'When you ask a question, make cards or a quiz, or turn handwriting into an equation, the text of the open page and a picture of what is on screen or selected are sent to Claude. Nothing is sent at other times.',
					settings.get('ai.on'),
					(on) => settings.set('ai.on', on)
				)}
			</section>
			{#if settings.get('ai.on')}
				{#if !preview && !web}
					<section class="row">
						<div>
							<h4><label for="{uid}-cap">Monthly limit</label></h4>
							<p>About ${spent.toFixed(2)} used this month</p>
						</div>
						<select
							id="{uid}-cap"
							value={String(settings.get('ai.cap'))}
							onchange={(e) => {
								const { value } = e.currentTarget;
								settings.set('ai.cap', value === 'none' ? 'none' : Number(value));
							}}
						>
							{#each CAPS as cap (cap)}<option value={String(cap)}>${cap}</option>{/each}
							<option value="none">No limit</option>
						</select>
					</section>
				{/if}
				{#if hasKey && preview}
					<section><p>Questions in this preview use your own Claude plan.</p></section>
				{:else if hasKey}
					<section class="row">
						<div>
							<h4>Claude API key</h4>
							<p>Your key is saved on this computer.</p>
						</div>
						<button class="plain" onclick={() => attempt(setClaudeKey(null).then(load))}>
							Remove key
						</button>
					</section>
				{:else if hasKey === false}
					<section><KeyForm onsaved={() => attempt(load())} /></section>
				{/if}
				<div class="app"><ClaudeApp /></div>
			{/if}
		{:else if part === 'sync' && sync.status}
			<section><SyncSettings status={sync.status} /></section>
		{:else if part === 'keys'}
			{#each KEYS as { about, keys } (about)}
				<section>
					<h4>{about}</h4>
					<dl>
						{#each keys as [combination, what] (what)}
							<div>
								<dt>
									{#each combination as key (key)}{#if key === '–'}–{:else}<kbd>{key}</kbd>{/if}{/each}
								</dt>
								<dd>{what}</dd>
							</div>
						{/each}
					</dl>
				</section>
			{/each}
			<p>These are Illustrator’s keys wherever InkFlow has the same tool, except E for the eraser.</p>
		{/if}
	</div>
</Dialog>

<style>
	.parts {
		display: grid;
		gap: 2px;
		padding-left: 10px;
		outline: none;
	}
	.parts button {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 36px;
		padding: 0 12px;
		border-radius: 9px 0 0 9px;
		color: var(--ink-soft);
		font-weight: 500;
		white-space: nowrap;
	}
	.parts button:hover {
		background: var(--hover);
		color: var(--ink);
	}
	/* One piece with what it shows. */
	.parts button[aria-selected='true'] {
		background: var(--raised);
		color: var(--ink);
		font-weight: 600;
	}
	.parts button:focus-visible {
		outline-offset: -2px;
	}

	h4 {
		margin: 0 0 8px;
		font-size: 14px;
		font-weight: 550;
	}
	section {
		padding: 18px 0;
		border-top: 1px solid var(--line);
	}
	section:first-child {
		padding-top: 4px;
		border: 0;
	}
	p {
		margin: 8px 0 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
	}
	.row h4 {
		margin: 0;
	}
	.row p {
		margin: 2px 0 0;
	}

	.options {
		display: grid;
		gap: 20px;
	}
	.option {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 2px 20px;
		font-weight: 550;
	}
	small {
		grid-column: 1;
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 400;
	}
	.switch {
		position: relative;
		grid-row: 1 / 3;
		grid-column: 2;
		width: 40px;
		height: 24px;
		margin: 0;
		border-radius: 12px;
		background: color-mix(in srgb, var(--ink) 26%, transparent);
		appearance: none;
		transition: background-color 140ms;
	}
	.switch::before {
		content: '';
		position: absolute;
		top: 3px;
		left: 3px;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
		transition: translate 140ms var(--ease);
	}
	.switch:checked {
		background: var(--accent);
	}
	.switch:checked::before {
		translate: 16px 0;
	}

	dl {
		display: grid;
		gap: 9px;
		margin: 0;
	}
	dl div {
		display: flex;
		align-items: baseline;
		gap: 14px;
	}
	dt {
		display: flex;
		flex: none;
		gap: 4px;
		width: 116px;
	}
	dd {
		margin: 0;
	}
	kbd {
		min-width: 22px;
		padding: 1px 6px;
		border: 1px solid var(--line);
		border-radius: 5px;
		background: var(--paper);
		font: 550 12px/18px var(--font);
		text-align: center;
	}

	.choices {
		display: inline-flex;
		flex: none;
		gap: 2px;
		padding: 3px;
		border-radius: 10px;
		background: var(--hover);
	}
	.choices button {
		min-height: var(--press-inner);
		padding: 0 14px;
		border-radius: 7px;
	}
	.choices button[aria-checked='true'] {
		background: var(--raised);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.18);
		font-weight: 550;
	}
	select {
		height: var(--press);
		border: 1px solid var(--line);
		border-radius: 8px;
		background-color: var(--paper);
	}
	.plain {
		flex: none;
		min-height: var(--press);
		padding: 0 13px;
		border-radius: 8px;
		background: var(--hover);
		font-weight: 500;
	}
	.plain:hover {
		background: var(--pressed);
	}
	p + .plain {
		margin-top: 10px;
	}
	.app:not(:has(> :first-child)) {
		display: none;
	}

	:global(:where([data-large])) {
		.parts button {
			height: 42px;
		}
		.choices button,
		.plain {
			min-height: 38px;
		}
		dl {
			gap: 11px;
		}
	}
	/* The list is above, and can be pushed sideways. */
	@media (max-width: 640px) {
		.parts {
			display: flex;
			padding: 0 12px;
			overflow: auto hidden;
			scrollbar-width: none;
		}
		.parts button {
			height: 44px;
			border-radius: 9px 9px 0 0;
		}
		.parts :global(svg) {
			display: none;
		}
		.row {
			flex-wrap: wrap;
		}
	}
</style>
