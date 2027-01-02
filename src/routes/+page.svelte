<script lang="ts">
	import PanelLeft from '@lucide/svelte/icons/panel-left-open';
	import Cards from '@lucide/svelte/icons/gallery-vertical-end';
	import FilePlus from '@lucide/svelte/icons/file-plus-2';
	import GraduationCap from '@lucide/svelte/icons/graduation-cap';
	import MessageCircle from '@lucide/svelte/icons/message-circle-question-mark';
	import ImagePlus from '@lucide/svelte/icons/image-plus';
	import BookPlus from '@lucide/svelte/icons/book-plus';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import Moon from '@lucide/svelte/icons/moon';
	import Search from '@lucide/svelte/icons/search';
	import SettingsIcon from '@lucide/svelte/icons/settings';
	import CloudOff from '@lucide/svelte/icons/cloud-off';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Table from '@lucide/svelte/icons/table';
	import Sun from '@lucide/svelte/icons/sun';
	import Trash from '@lucide/svelte/icons/trash-2';
	import { onMount, tick, untrack, type ComponentProps } from 'svelte';
	import { claudeApp } from '#lib/claude/app.svelte.ts';
	import PageView from '#lib/canvas/PageView.svelte';
	import { showFound } from '#lib/find/show.ts';
	import { front, STUDY } from '#lib/front.svelte.ts';
	import { call, web, type Page, type Quiz } from '#lib/ipc.ts';
	import { library } from '#lib/library.svelte.ts';
	import { ACCEPT, importFiles } from '#lib/import-files.ts';
	import Rail from '#lib/rail/Rail.svelte';
	import { settings } from '#lib/settings.svelte.ts';
	import PenTest from '#lib/ui/PenTest.svelte';
	import { cards, markedText } from '#lib/study/cards.svelte.ts';
	import { Session, type Scope } from '#lib/study/session.svelte.ts';
	import { trackTime } from '#lib/study/time.ts';
	import Finder, { type Command } from '#lib/ui/Finder.svelte';
	import { roomForDrawer } from '#lib/ui/bar-place.ts';
	import Drawer from '#lib/ui/Drawer.svelte';
	import { frame, PHONE } from '#lib/ui/frame.svelte.ts';
	import SettingsDialog, { type SettingsPart } from '#lib/ui/SettingsDialog.svelte';
	import type { Side } from '#lib/ui/SidePanel.svelte';
	import { copySelection, isForPage, pasteClip } from '#lib/ui/clipboard.ts';
	import PageMenu from '#lib/ui/PageMenu.svelte';
	import { canvasKey, typing } from '#lib/ui/shortcuts.ts';
	import { makeRoomForKeyboard } from '#lib/ui/keyboard.ts';
	import { sync } from '#lib/sync.svelte.ts';
	import Elsewhere from '#lib/web/Elsewhere.svelte';
	import LinkCode from '#lib/web/LinkCode.svelte';
	import { link } from '#lib/web/link.svelte.ts';
	import { install } from '#lib/web/install.svelte.ts';
	import { tab } from '#lib/web/tab.svelte.ts';
	import { fadeIn, fadeOut, fadeOver } from '#lib/ui/motion.ts';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { saveBeforeClosing, updates } from '#lib/updates.svelte.ts';
	import StudyTabs from '#lib/ui/StudyTabs.svelte';
	import Toasts from '#lib/ui/Toasts.svelte';
	import Toolbar from '#lib/ui/Toolbar.svelte';
	import TrashDialog from '#lib/ui/TrashDialog.svelte';

	/** The page that was just made, so its title is ready to type. */
	let fresh = $state<string | null>(null);
	let problem = $state<string | null>(null);
	let testing = $state(false);
	let dialog = $state<'trash' | 'settings' | 'finder' | null>(null);
	let side = $state<Side | null>(null);
	/** Marked text on its way to the flashcards panel. */
	let seed = $state.raw<ReturnType<typeof markedText>>(null);
	/** Cards or a quiz in front of everything. */
	let stage = $state.raw<
		| { Review: typeof import('#lib/study/Review.svelte').default; session: Session }
		| { QuizStage: typeof import('#lib/study/Quiz.svelte').default; quiz: Quiz }
		| null
	>(null);
	let windowWidth = $state(innerWidth);
	let windowHeight = $state(innerHeight);
	/** Too narrow for the sidebar, the page with its text at full size, and the tabs beside each other. */
	const narrow = $derived(windowWidth < 264 + 704 + 46 || (settings.touchOnly && windowHeight < 480));
	let railOut = $state(false);
	const rail = $derived(narrow ? railOut : settings.get('ui.rail'));
	function showRail(show: boolean) {
		if (narrow) railOut = show;
		else settings.set('ui.rail', show);
	}
	$effect(() => {
		// Choosing a page, the study page, or a window is what the sidebar was brought in for.
		void [library.pageId, library.dashboard, side];
		railOut = false;
	});
	$effect(() => makeRoomForKeyboard());

	const picked = $derived(library.dashboard ? STUDY : library.pageId);
	$effect(() => {
		void front.show(picked);
		// Only the first look at a new page starts in its title.
		if (picked !== fresh) fresh = null;
	});
	const { page, controller } = $derived(front);

	// The page lies in a frame: the sidebar on its left, a row of tools above it, and tabs on its
	// right edge. Nothing here changes while someone works on the page, so the page keeps its place.

	/** The page, the row above it, and the tabs beside it. */
	let desk = $state({ width: 0, height: 0 });
	$effect.pre(() => {
		frame.phone = desk.width > 0 && desk.width < PHONE;
		frame.height = desk.height;
	});
	let bar = $state.raw<ComponentProps<typeof Toolbar>['stands']>(null);
	/** The row is as tall with small buttons as with large ones, which come with the first stroke of a pen. */
	const ROW = 52;
	const strip = $derived(!page || frame.phone ? 0 : 46);
	/** What is above the page. A toolbar that was dragged off leaves that room to the page. */
	const above = $derived.by(() => {
		if (!page) return 0;
		const floats = bar ? bar.place : settings.get('ui.toolbar');
		return !frame.phone && (floats || controller?.typesOnScreen) ? 0 : ROW;
	});
	let aboveBefore = 0;
	$effect.pre(() => {
		const moved = above - aboveBefore;
		aboveBefore = above;
		if (moved) untrack(() => controller?.topMoved(moved));
	});

	const drawerRoom = $derived(
		roomForDrawer(bar ?? null, { width: desk.width - strip, height: desk.height }, settings.get('ui.claudeWidth'))
	);
	$effect(() => {
		if (controller) controller.behind = side ? settings.get('ui.claudeWidth') : 0;
	});
	/**
	 * The windows that were opened. They are kept, so that nothing typed in one is lost in another or
	 * on the study page.
	 */
	let opened = $state.raw<readonly Side[]>([]);
	$effect.pre(() => {
		if (side && !untrack(() => opened.includes(side!))) opened = [...opened, side];
	});
	/** The page they are about. */
	let about = $state.raw<Page | null>(null);
	$effect.pre(() => {
		if (page) about = page;
	});
	const windows = {
		claude: () => import('#lib/claude/Panel.svelte'),
		cards: () => import('#lib/study/Panel.svelte'),
		quizzes: () => import('#lib/study/QuizPanel.svelte'),
		practice: () => import('#lib/practice/PracticePanel.svelte')
	};
	const stages = {
		review: () => import('#lib/study/Review.svelte'),
		quiz: () => import('#lib/study/Quiz.svelte')
	};
	// Fetched once the app has started, so that the first one opens at once too. What can't be had
	// now, such as while the app is being closed, is asked for again when it is opened.
	onMount(() => {
		const wait = setTimeout(() => {
			const dashboard = () => import('#lib/study/Dashboard.svelte');
			for (const fetch of [...Object.values({ ...windows, ...stages }), dashboard]) fetch().catch(() => {});
		}, 1500);
		return () => clearTimeout(wait);
	});
	const closeSide = () => (side = null);
	function pressSide(id: Side) {
		// Marked text becomes a card even while the cards are open.
		if (id === 'cards' && (side !== 'cards' || markedText())) newCard();
		else side = side === id ? null : id;
	}
	// Both are complete when they show up, so that the card on top of the pile can become the first.
	async function study(scope: Scope) {
		const [{ default: Review }, session] = await Promise.all([stages.review(), Session.start(scope)]);
		if (!stage) fadeOver(() => (stage = { Review, session }));
	}
	async function takeQuiz(quiz: Quiz) {
		const { default: QuizStage } = await stages.quiz();
		if (!stage) fadeOver(() => (stage = { QuizStage, quiz }));
	}
	const leaveStage = () => (stage = null);
	const claude = $derived(settings.get('ai.on'));
	$effect(() => {
		// Without Claude its windows are empty, and they have no tab that would close them.
		if (!claude && side !== 'cards') closeSide();
	});
	const close = () => (dialog = null);
	let settingsPart = $state<SettingsPart>('general');
	function openSettings(part: SettingsPart = 'general') {
		settingsPart = part;
		dialog = 'settings';
	}
	/** An object to show once its page is open, and the words in it that were searched for. */
	let goal = $state.raw<{ page: string; object: string; words?: string } | null>(null);

	$effect(() => {
		if (!goal || controller?.pageId !== goal.page || controller.width === 0) return;
		const { object, words } = goal;
		const target = controller;
		goal = null;
		// Text has to be laid out to find words in it, which can't be done in the middle of an effect.
		attempt(tick().then(() => (words ? showFound(target, object, words) : target.reveal(object, { mark: true }))));
	});

	$effect(() => {
		const id = controller?.pageId;
		if (id && !stage) return trackTime(id);
	});

	/** Leaves whatever is on top of the notes and shows a page, or something on it. */
	function openAt(page: string, object: string | null) {
		leaveStage();
		library.open(page);
		if (object) goal = { page, object };
	}

	const flipTheme = () => fadeOver(() => settings.set('theme', settings.dark ? 'light' : 'dark'));
	/** What can be done with a page. */
	const aboutPage = $derived<Command[]>([
		...(claude
			? [{ label: 'Ask Claude', icon: MessageCircle, keys: 'Ctrl+J', run: () => (side = 'claude') }]
			: []),
		{ label: 'Flashcards for this page', icon: Cards, keys: 'Ctrl+Shift+K', run: newCard },
		...(claude
			? [
					{ label: 'Quizzes on this page', icon: ListChecks, run: () => (side = 'quizzes') },
					{ label: 'Make practice questions', icon: NotebookPen, run: () => (side = 'practice') }
				]
			: []),
		{ label: 'Add a table', icon: Table, keys: 'Shift+G', run: () => controller?.insertTable(3, 3) },
		{ label: 'Add images or PDFs', icon: ImagePlus, run: () => picker?.click() }
	]);
	const commands = $derived<Command[]>([
		{ label: 'New page', icon: FilePlus, keys: 'Ctrl+N', run: () => attempt(newPage()) },
		{ label: 'New notebook', icon: BookPlus, run: () => attempt(library.addNotebook('New notebook', 'slate')) },
		{ label: 'Study', icon: GraduationCap, run: () => (library.dashboard = true) },
		...(page ? aboutPage : []),
		{
			label: rail ? 'Hide the sidebar' : 'Show the sidebar',
			icon: PanelLeft,
			keys: 'Ctrl+\\',
			run: () => showRail(!rail)
		},
		{
			label: settings.dark ? 'Switch to light' : 'Switch to dark',
			icon: settings.dark ? Sun : Moon,
			run: flipTheme
		},
		{ label: 'Settings', icon: SettingsIcon, keys: 'Ctrl+K', run: () => openSettings() },
		{ label: 'Trash', icon: Trash, run: () => (dialog = 'trash') }
	]);

	const ready = settings.load().then(() => library.load());
	/** The window comes up in one piece, with the page in it. */
	const started = ready.then(() => front.show(picked));
	attempt(ready.then(() => cards.refresh()));
	attempt(claudeApp.load());
	attempt(ready.then(() => sync.start()));

	/** Shows what the Claude app added while the person was over there. */
	let outside = call('outside_changes', {});
	async function catchUp() {
		sync.soon();
		const before = outside;
		outside = call('outside_changes', {});
		if ((await before) === (await outside)) return;
		await Promise.all([library.reload(), cards.reload(), claudeApp.load()]);
	}
	attempt(updates.start());
	if (web) install.start();
	attempt(saveBeforeClosing());

	async function newPage(section = library.sectionId, parent?: string) {
		if (!section) return;
		const page = await library.addPage(section, parent);
		fresh = page.id;
		library.open(page.id);
	}

	/** Opens the flashcards panel, with a new card if some text is marked. */
	function newCard() {
		if (!page) return;
		seed = markedText();
		// Typing meant for the card must not replace the marked words while the panel loads.
		if (seed) (document.activeElement as HTMLElement | null)?.blur();
		side = 'cards';
	}

	/** Whether something is in front of the page, which then gets no keys. */
	const covered = () => !!stage || !!document.querySelector('dialog[open]');

	function keydown(e: KeyboardEvent) {
		if (covered()) return;
		const mod = e.ctrlKey || e.metaKey;
		const key = e.key.toLowerCase();
		if (mod && key === 'n') attempt(newPage());
		else if (mod && e.shiftKey && key === 'k') newCard();
		else if (mod && key === 'f') dialog = 'finder';
		else if (mod && key === 'j' && claude && page) side = side === 'claude' ? null : 'claude';
		else if (mod && (key === 'k' || key === ',')) openSettings();
		else if (mod && key === '\\') showRail(!rail);
		else if (!(controller && onCanvas(e.target) && canvasKey(e, controller))) return;
		e.preventDefault();
		e.stopPropagation();
	}
	/** Keys pressed while the rail, a menu, or the toolbar's handle has the focus belong to it. */
	const onCanvas = (target: EventTarget | null) =>
		!(target as Element | null)?.closest?.('nav, .menu, .drawer, .mover');

	/** The page that copying, cutting, and pasting are about, if it is what is in front. */
	const clipboardPage = (e: ClipboardEvent) =>
		!covered() && onCanvas(e.target) ? controller : null;

	function copy(e: ClipboardEvent, cut: boolean) {
		const page = clipboardPage(e);
		if (!page || typing(e.target) || !e.clipboardData) return;
		const clip = copySelection(page, cut);
		if (!clip) return;
		e.clipboardData.setData('text/html', clip.html);
		e.clipboardData.setData('text/plain', clip.text);
		e.preventDefault();
	}

	function paste(e: ClipboardEvent) {
		if (!clipboardPage(e) || !controller || !e.clipboardData) return;
		const data = e.clipboardData;
		const clip = { html: data.getData('text/html'), text: data.getData('text/plain'), files: [...data.files] };
		// What a text can't take goes on the page, even while someone types.
		if (typing(e.target) && !isForPage(clip)) return;
		if (pasteClip(clip, controller, (files) => add(files))) e.preventDefault();
	}

	let picker = $state<HTMLInputElement>();
	let dropping = $state(false);

	function add(files: File[], at?: { clientX: number; clientY: number }) {
		if (!controller || files.length === 0) return;
		attempt(importFiles(files, controller, at && controller.at(at)));
	}
	const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
</script>

{#snippet showRailButton()}
	<button
		class="icon show-rail"
		title="Show the sidebar (Ctrl+\)"
		aria-label="Show the sidebar"
		onclick={() => showRail(true)}><PanelLeft size={18} /></button
	>
{/snippet}

{#snippet sideWindow(id: Side, page: Page)}
	{#if id === 'claude'}
		{#await windows.claude() then { default: Panel }}
			<Panel {page} {controller} open={side === id} onclose={closeSide} />
		{/await}
	{:else if id === 'quizzes'}
		{#await windows.quizzes() then { default: QuizPanel }}
			<QuizPanel {page} {controller} onclose={closeSide} onquiz={(quiz) => attempt(takeQuiz(quiz))} />
		{/await}
	{:else if id === 'practice'}
		{#await windows.practice() then { default: PracticePanel }}
			<PracticePanel {page} {controller} onclose={closeSide} />
		{/await}
	{:else}
		{#await windows.cards() then { default: Panel }}
			<Panel {page} {controller} bind:seed onclose={closeSide} onstudy={(page_id) => attempt(study({ page_id }))} />
		{/await}
	{/if}
{/snippet}

<svelte:window
	bind:innerWidth={windowWidth}
	bind:innerHeight={windowHeight}
	onfocus={() => attempt(ready.then(catchUp))}
	onkeydowncapture={keydown}
	onkeyup={(e) => e.key === ' ' && controller?.holdSpace(false)}
	onblur={() => controller?.holdSpace(false)}
	oncopy={(e) => copy(e, false)}
	oncut={(e) => copy(e, true)}
	onpastecapture={paste}
	ondragover={(e) => hasFiles(e) && e.preventDefault()}
	ondrop={(e) => hasFiles(e) && e.preventDefault()}
/>

{#await started then}
	<div class="app">
		{#if rail}
			{#if narrow}
				<button class="shade" aria-label="Hide the sidebar" in:fadeIn|global out:fadeOut|global onclick={() => showRail(false)}></button>
			{/if}
			<Rail onhide={() => showRail(false)} onnewpage={(section, parent) => attempt(newPage(section, parent))}>
				{#snippet top()}
					<button class="search" title="Search (Ctrl+F)" onclick={() => (dialog = 'finder')}>
						<Search size={16} /> Search
					</button>
					<button
						class="icon"
						title="New page (Ctrl+N)"
						aria-label="New page"
						disabled={!library.sectionId}
						onclick={() => attempt(newPage())}><FilePlus size={18} /></button
					>
				{/snippet}
				{#snippet study()}
					<button
						class={['study', { current: library.dashboard }]}
						title="What to study today"
						onclick={() => (library.dashboard = true)}
					>
						<GraduationCap size={18} /> Study
						{#if cards.due > 0}<span aria-label="{cards.due} due">{cards.due}</span>{/if}
					</button>
				{/snippet}
				{#snippet foot()}
					<button
						class="icon"
						title="Settings (Ctrl+K)"
						aria-label="Settings"
						onclick={() => openSettings()}><SettingsIcon size={17} /></button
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
					{#if sync.status?.email && sync.status.problem}
						<button
							class="icon"
							title="Not synced. {sync.status.problem}"
							aria-label="Not synced"
							onclick={() => openSettings('sync')}><CloudOff size={17} /></button
						>
					{/if}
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
		<div
			class={['desk', { framed: page }]}
			bind:clientWidth={desk.width}
			bind:clientHeight={desk.height}
			style="--above:{above}px;--row:{ROW}px;--strip:{strip}px"
		>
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
				{#key front.view}
					{#if front.view?.is === 'study'}
						{const { Dashboard, first } = front.view}
						<Dashboard
							{first}
							onstudy={(scope) => attempt(study(scope))}
							onquiz={(quiz) => attempt(takeQuiz(quiz))}
							onmake={() => {
								library.dashboard = false;
								side = 'cards';
							}}
						/>
					{:else if front.view?.is === 'page' && page}
						<PageView
							{page}
							opened={front.view.controller}
							naming={page.id === fresh}
							onnaming={(title) => (library.naming = title)}
							onrename={(id, title) => attempt(library.patch('page', id, { title }))}
							onresize={(id, paper_size) => attempt(library.patch('page', id, { paper_size }))}
							onerror={(message) => (problem = message)}
						/>
					{:else if front.view?.is === 'problem'}
						<div class="empty" role="alert">
							<p>
								{front.view.page
									? 'InkFlow couldn’t open this page. Nothing in it was changed.'
									: 'InkFlow couldn’t open the study page.'}
							</p>
							<p>{front.view.problem}</p>
						</div>
					{:else if !picked}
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
				{#if testing}<PenTest onclose={() => (testing = false)} />{/if}
				{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			</main>
			{#if page}
				<Toolbar
					{controller}
					room={desk.width}
					row={ROW}
					{strip}
					railButton={rail || frame.phone ? undefined : showRailButton}
					oninsert={() => picker?.click()}
					bind:stands={bar}
				/>
				<StudyTabs
					{side}
					away={controller?.typesOnScreen}
					rests={() => controller?.justWrote ?? false}
					onpress={pressSide}
				/>
			{/if}
			{#if about}
				<Drawer side={page && side} room={drawerRoom} onclose={closeSide}>
					{#each opened as id (id)}
						{#if claude || id === 'cards'}
							<div class="window" hidden={id !== side}>{@render sideWindow(id, about)}</div>
						{/if}
					{/each}
				</Drawer>
			{/if}
			{#if !rail && (!page || frame.phone)}{@render showRailButton()}{/if}
		</div>
	</div>
	{#if controller}
		<PageMenu {controller} onfiles={(files, at) => controller && attempt(importFiles(files, controller, at))} />
	{/if}
	{#if stage && 'session' in stage}
		<stage.Review session={stage.session} onclose={leaveStage} onopen={openAt} />
	{:else if stage}
		<stage.QuizStage quiz={stage.quiz} onclose={leaveStage} onopen={openAt} />
	{/if}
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
			at={settingsPart}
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
			onopen={(page, object, words) => {
				library.open(page);
				if (object) goal = { page, object, words };
			}}
		/>
	{/if}
	<Toasts
		left={stage ? 0 : windowWidth - desk.width}
		bottom={page && !stage && controller ? controller.covered.bottom : 24}
	/>
	{#if link.code}<LinkCode code={link.code} />{/if}
	{#if tab.elsewhere}<Elsewhere />{/if}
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
		animation: fade-in 120ms;
	}
	.app {
		position: relative;
		display: flex;
		height: 100%;
		/* Not hidden, as a field that gets the focus in a panel on its way in would scroll the app. */
		overflow: clip;
		padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
			env(safe-area-inset-left);
		background: var(--paper);
	}
	.shade {
		position: absolute;
		z-index: 11;
		inset: 0;
		background: rgb(0 0 0 / 0.25);
	}
	.shade + :global(nav) {
		position: absolute;
		z-index: 12;
		max-width: calc(100% - 48px);
		box-shadow: var(--shadow);
	}
	.desk {
		container-type: inline-size;
		position: relative;
		/* What lies over the page stays under the sidebar where that slides in. */
		isolation: isolate;
		display: grid;
		flex: 1;
		grid-template: var(--above) minmax(0, 1fr) / minmax(0, 1fr) auto;
		min-width: 0;
	}
	main {
		position: relative;
		grid-area: 2 / 1;
		background: var(--paper);
	}
	/* The edge of the page, in front of the pens that stand behind it. */
	.framed {
		background: var(--frame);
	}
	.framed::after {
		content: '';
		position: absolute;
		z-index: 17;
		top: calc(var(--above) - 1px);
		left: 0;
		width: calc(100% - var(--strip));
		height: 1px;
		background: var(--line);
		pointer-events: none;
	}
	.window {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}
	.window[hidden] {
		display: none;
	}
	.search {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 8px;
		min-width: 0;
		height: 32px;
		margin-right: 4px;
		padding: 0 11px;
		border-radius: 9px;
		background: var(--hover);
		color: var(--ink-soft);
	}
	.search:hover {
		background: var(--pressed);
		color: var(--ink);
	}
	.study {
		display: flex;
		flex: none;
		align-items: center;
		gap: 10px;
		height: 32px;
		margin-left: 8px;
		padding: 0 14px 0 11px;
		border-radius: 9px 0 0 9px;
		font-weight: 500;
	}
	.study:hover {
		background: var(--hover);
	}
	/* One piece with the page beside it, like the row of an open page. */
	.study.current {
		background: var(--paper);
		font-weight: 600;
	}
	.study span {
		min-width: 22px;
		margin-left: auto;
		padding: 0 7px;
		border-radius: 11px;
		background: var(--accent-soft);
		/* The accent alone is too light here to read well. */
		color: color-mix(in srgb, var(--accent) 80%, var(--ink));
		font-size: 12px;
		font-weight: 600;
		line-height: 20px;
		text-align: center;
		font-variant-numeric: tabular-nums;
	}
	.icon {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 8px;
		color: var(--ink-soft);
	}
	.icon:hover:not(:disabled) {
		background: var(--hover);
		color: var(--ink);
	}
	.icon:disabled {
		opacity: 0.4;
	}
	.update {
		flex: 1 0 auto;
		height: 32px;
		margin: 0 4px;
		padding: 0 11px;
		border-radius: 8px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 13px;
		font-weight: 550;
		white-space: nowrap;
	}
	.desk > .show-rail {
		position: absolute;
		z-index: 16;
		top: 6px;
		left: 10px;
	}
	:global(:where([data-large])) {
		.icon {
			width: 44px;
			height: 44px;
		}
		.update {
			height: 44px;
		}
		.search {
			height: 38px;
		}
		.study {
			height: 42px;
		}
	}
	@container (max-width: 560px) {
		.desk > .show-rail {
			top: 4px;
			left: 4px;
			width: 44px;
			height: 44px;
		}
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
		display: flex;
		align-items: center;
		gap: 8px;
		height: 40px;
		padding: 0 16px 0 13px;
		border-radius: 10px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 550;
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
