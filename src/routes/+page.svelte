<script lang="ts">
	import PanelLeft from '@lucide/svelte/icons/panel-left-open';
	import FilePlus from '@lucide/svelte/icons/file-plus-2';
	import Gauge from '@lucide/svelte/icons/gauge';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import Trash from '@lucide/svelte/icons/trash-2';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import PageView from '#lib/canvas/PageView.svelte';
	import { library } from '#lib/library.svelte.ts';
	import { ACCEPT, importFiles } from '#lib/import-files.ts';
	import Rail from '#lib/rail/Rail.svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import PenTest from '#lib/ui/PenTest.svelte';
	import { canvasKey, copySelection, pasteObjects, typing } from '#lib/ui/shortcuts.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import Toasts from '#lib/ui/Toasts.svelte';
	import Toolbar from '#lib/ui/Toolbar.svelte';
	import TrashDialog from '#lib/ui/TrashDialog.svelte';

	let controller = $state.raw<PageController | null>(null);
	/** The page that was just made, so its title is ready to type. */
	let fresh = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let testing = $state(false);
	let trash = $state(false);

	const ready = settings.load().then(() => library.load());

	async function newPage(section = library.sectionId, parent?: string) {
		if (!section) return;
		const page = await library.addPage(section, parent);
		fresh = page.id;
		library.open(page.id);
	}

	function keydown(e: KeyboardEvent) {
		if (document.querySelector('dialog[open]')) return;
		const mod = e.ctrlKey || e.metaKey;
		const key = e.key.toLowerCase();
		if (mod && key === 'n') attempt(newPage());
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
		if (!controller || !library.pageId || files.length === 0) return;
		attempt(importFiles(files, library.pageId, controller, at && controller.at(at)));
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
				{/snippet}
				{#snippet foot()}
					<button class="icon" title="Trash" aria-label="Trash" onclick={() => (trash = true)}>
						<Trash size={17} />
					</button>
					<button
						class="icon"
						title={settings.dark ? 'Switch to light' : 'Switch to dark'}
						aria-label={settings.dark ? 'Switch to light' : 'Switch to dark'}
						onclick={() => settings.set('theme', settings.dark ? 'light' : 'dark')}
					>
						{#if settings.dark}<Sun size={17} />{:else}<Moon size={17} />{/if}
					</button>
					<button
						class="icon"
						title="Pen test"
						aria-label="Pen test"
						onclick={() => (testing = !testing)}><Gauge size={17} /></button
					>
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
			{#if testing}<PenTest onclose={() => (testing = false)} />{/if}
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
		</main>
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
	{#if trash}<TrashDialog onclose={() => (trash = false)} />{/if}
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
	.show-rail {
		position: absolute;
		top: 10px;
		left: 10px;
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
