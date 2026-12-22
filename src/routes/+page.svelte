<script lang="ts">
	import PanelLeft from '@lucide/svelte/icons/panel-left-open';
	import FilePlus from '@lucide/svelte/icons/file-plus-2';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import Moon from '@lucide/svelte/icons/moon';
	import Search from '@lucide/svelte/icons/search';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import Sun from '@lucide/svelte/icons/sun';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { untrack } from 'svelte';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import PageView from '#lib/canvas/PageView.svelte';
	import { library } from '#lib/library.svelte.ts';
	import { ACCEPT, importFiles } from '#lib/import-files.ts';
	import Rail from '#lib/rail/Rail.svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import PenTest from '#lib/ui/PenTest.svelte';
	import Finder, { type Command } from '#lib/ui/Finder.svelte';
	import SettingsDialog from '#lib/ui/SettingsDialog.svelte';
	import { canvasKey, copySelection, pasteObjects, typing } from '#lib/ui/shortcuts.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { saveBeforeClosing, updates } from '#lib/updates.svelte.ts';
	import Toasts from '#lib/ui/Toasts.svelte';
	import Toolbar from '#lib/ui/Toolbar.svelte';
	import TrashDialog from '#lib/ui/TrashDialog.svelte';

	let controller = $state.raw<PageController | null>(null);
	/** The page that was just made, so its title is ready to type. */
	let fresh = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let testing = $state(false);
	let dialog = $state<'trash' | 'settings' | 'finder' | null>(null);
	let asking = $state(false);
	const claude = $derived(settings.get('ai.on'));
	const close = () => (dialog = null);
	/** An object to show once its page is open. */
	let goal = $state.raw<{ page: string; object: string } | null>(null);

	$effect(() => {
		if (!goal || controller?.pageId !== goal.page || controller.width === 0) return;
		const { object } = goal;
		const target = controller;
		goal = null;
		untrack(() => target.reveal(object, true));
	});

	const flipTheme = () => settings.set('theme', settings.dark ? 'light' : 'dark');
	const commands = $derived<Command[]>([
		{ label: 'New page', icon: FilePlus, keys: 'Ctrl+N', run: () => attempt(newPage()) },
		{ label: 'New notebook', icon: NotebookPen, run: () => attempt(library.addNotebook('New notebook', 'slate')) },
		...(claude
			? [{ label: 'Ask Claude', icon: MessageCircle, keys: 'Ctrl+J', run: () => (asking = true) }]
			: []),
		{ label: 'Add images or PDFs', icon: ImagePlus, run: () => picker?.click() },
		{
			label: settings.get('ui.rail') ? 'Hide the sidebar' : 'Show the sidebar',
			icon: PanelLeft,
			keys: 'Ctrl+\\',
			run: () => settings.set('ui.rail', !settings.get('ui.rail'))
		},
		{
			label: settings.dark ? 'Switch to light' : 'Switch to dark',
			icon: settings.dark ? Sun : Moon,
			run: flipTheme
		},
		{ label: 'Settings', icon: SettingsIcon, keys: 'Ctrl+,', run: () => (dialog = 'settings') },
		{ label: 'Trash', icon: Trash, run: () => (dialog = 'trash') }
	]);

	const ready = settings.load().then(() => library.load());
	attempt(updates.start());
	attempt(saveBeforeClosing());

	async function newPage(section = library.sectionId, parent?: string) {
		if (!section) return;
		const page = await library.addPage(section, parent);
		fresh = page.id;
		library.open(page.id);
	}

	function keydown(e: KeyboardEvent) {
		if (dialog) return;
		const mod = e.ctrlKey || e.metaKey;
		const key = e.key.toLowerCase();
		if (mod && key === 'n') attempt(newPage());
		else if (mod && (key === 'k' || key === 'f')) dialog = 'finder';
		else if (mod && key === 'j' && claude) asking = !asking;
		else if (mod && key === ',') dialog = 'settings';
		else if (mod && key === '\\') settings.set('ui.rail', !settings.get('ui.rail'));
		else if (!(controller && onCanvas(e) && canvasKey(e, controller))) return;
		e.preventDefault();
		e.stopPropagation();
	}
	/** Keys pressed while the rail or a menu has the focus belong to it. */
	const onCanvas = (e: KeyboardEvent) => !(e.target as Element).closest?.('nav, .menu, .panel');

	function paste(e: ClipboardEvent) {
		if (!controller || typing(e.target) || !e.clipboardData) return;
		const files = [...e.clipboardData.files];
		const text = e.clipboardData.getData('text/plain').trim();
		if (pasteObjects(e.clipboardData, controller)) e.preventDefault();
		// Office apps put a picture of copied text next to the text, which is worth more.
		else if (files.length > 0 && !text) add(files);
		else if (text) controller.insertText(text);
	}

	let picker = $state<HTMLInputElement>();
	let dropping = $state(false);

	function add(files: File[], at?: { clientX: number; clientY: number }) {
		if (!controller || files.length === 0) return;
		attempt(importFiles(files, controller, at && controller.at(at)));
	}
	const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
</script>

<svelte:window
	onkeydowncapture={keydown}
	onkeyup={(e) => e.key === ' ' && controller?.holdSpace(false)}
	onblur={() => controller?.holdSpace(false)}
	oncopy={(e) => controller && copySelection(e, controller, false)}
	oncut={(e) => controller && copySelection(e, controller, true)}
	onpaste={paste}
	ondragover={(e) => hasFiles(e) && e.preventDefault()}
	ondrop={(e) => hasFiles(e) && e.preventDefault()}
/>

{#await ready then}
	<div class="app">
		{#if settings.get('ui.rail')}
			<Rail onnewpage={(section, parent) => attempt(newPage(section, parent))}>
				{#snippet top()}
					<button class="new" onclick={() => attempt(newPage())} disabled={!library.sectionId}>
						<FilePlus size={16} /> New page
					</button>
					<button
						class="icon"
						title="Search (Ctrl+K)"
						aria-label="Search"
						onclick={() => (dialog = 'finder')}><Search size={17} /></button
					>
				{/snippet}
				{#snippet foot()}
					<button
						class="icon"
						title="Settings (Ctrl+,)"
						aria-label="Settings"
						onclick={() => (dialog = 'settings')}><SettingsIcon size={17} /></button
					>
					<button
						class="icon"
						title="Trash"
						aria-label="Trash"
						onclick={() => (dialog = 'trash')}><Trash size={17} /></button
					>
					<button
						class="icon"
						title={settings.dark ? 'Switch to light' : 'Switch to dark'}
						aria-label={settings.dark ? 'Switch to light' : 'Switch to dark'}
						onclick={flipTheme}
					>
						{#if settings.dark}<Sun size={17} />{:else}<Moon size={17} />{/if}
					</button>
					{#if updates.ready}
						<button
							class="update"
							title={`Restart to install InkFlow ${updates.ready}`}
							onclick={() => attempt(updates.restart())}>Restart to update</button
						>
					{/if}
				{/snippet}
			</Rail>
		{/if}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<main
			class={{ dropping }}
			ondragover={(e) => {
				if (!hasFiles(e)) return;
				e.preventDefault();
				dropping = !!controller;
			}}
			ondragleave={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dropping = false;
			}}
			ondrop={(e) => {
				if (!hasFiles(e)) return;
				e.preventDefault();
				dropping = false;
				add([...(e.dataTransfer?.files ?? [])], e);
			}}
		>
			{#key library.pageId}
				{#if library.page}
					<PageView
						page={library.page}
						naming={library.pageId === fresh}
						bind:opened={controller}
						onrename={(title) =>
							library.page && attempt(library.patch('page', library.page.id, { title }))}
						onerror={(message) => (problem = message)}
					/>
				{:else}
					<div class="empty">
						{#if library.section}
							<p>This section has no pages yet.</p>
							<button class="new" onclick={() => attempt(newPage())}>
								<FilePlus size={16} /> New page
							</button>
						{:else}
							<p>Choose a section on the left, or add one, to start writing.</p>
						{/if}
					</div>
				{/if}
			{/key}
			{#if !settings.get('ui.rail')}
				<button
					class="icon show-rail"
					title="Show the sidebar (Ctrl+\)"
					aria-label="Show the sidebar"
					onclick={() => settings.set('ui.rail', true)}><PanelLeft size={18} /></button
				>
			{/if}
			{#if library.page}<Toolbar {controller} oninsert={() => picker?.click()} />{/if}
			{#if claude && !asking && library.page}
				<button class="ask" title="Ask Claude (Ctrl+J)" onclick={() => (asking = true)}>
					<MessageCircle size={17} /> Ask Claude
				</button>
			{/if}
			{#if testing}<PenTest onclose={() => (testing = false)} />{/if}
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		</main>
		{#if claude && asking && library.page}
			{#await import('#lib/claude/Panel.svelte') then { default: Panel }}
				<Panel page={library.page} {controller} onclose={() => (asking = false)} />
			{/await}
		{/if}
	</div>
	<input
		bind:this={picker}
		type="file"
		multiple
		accept={ACCEPT}
		hidden
		onchange={(e) => {
			add([...(e.currentTarget.files ?? [])]);
			e.currentTarget.value = '';
		}}
	/>
	{#if dialog === 'trash'}
		<TrashDialog onclose={close} />
	{:else if dialog === 'settings'}
		<SettingsDialog
			onclose={close}
			onpentest={() => {
				close();
				testing = true;
			}}
		/>
	{:else if dialog === 'finder'}
		<Finder
			{commands}
			onclose={close}
			onopen={(page, object) => {
				library.open(page);
				if (object) goal = { page, object };
			}}
		/>
	{/if}
	<Toasts />
{:catch error}
	<p class="problem" role="alert">InkFlow couldn’t open your library. {error.message}</p>
{/await}

<style>
	main.dropping::after {
		content: 'Drop to add to this page';
		position: absolute;
		z-index: 20;
		inset: 10px;
		display: grid;
		place-items: center;
		border: 2px solid var(--accent);
		border-radius: 14px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 17px;
		font-weight: 650;
		pointer-events: none;
	}
	.app {
		display: flex;
		height: 100%;
	}
	main {
		position: relative;
		flex: 1;
		min-width: 0;
	}
	.new {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 8px;
		height: 32px;
		padding: 0 10px;
		border-radius: 8px;
		font-weight: 550;
	}
	.new:hover:not(:disabled) {
		background: var(--hover);
	}
	.new:disabled {
		opacity: 0.4;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	.icon:hover {
		background: var(--hover);
		color: var(--ink);
	}
	.update {
		height: 28px;
		margin: 2px 4px 2px auto;
		padding: 0 11px;
		border-radius: 8px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 13px;
		font-weight: 550;
	}
	.show-rail {
		position: absolute;
		top: 10px;
		left: 10px;
	}
	.ask {
		position: absolute;
		top: 10px;
		right: 12px;
		display: flex;
		align-items: center;
		gap: 7px;
		height: 32px;
		padding: 0 12px;
		border-radius: 9px;
		background: var(--raised);
		box-shadow: var(--shadow);
		font-weight: 550;
	}
	.ask:hover {
		color: var(--accent);
	}
	.empty {
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 8px;
		height: 100%;
		color: var(--ink-soft);
	}
	.empty .new {
		flex: none;
		background: var(--accent);
		color: var(--on-accent);
	}
	.problem {
		position: absolute;
		z-index: 20;
		top: 12px;
		left: 50%;
		margin: 0;
		padding: 8px 14px;
		border-radius: 10px;
		background: var(--danger);
		color: var(--paper);
		transform: translateX(-50%);
	}
</style>
