<script lang="ts">
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import Square from '@lucide/svelte/icons/square';
	import SquarePen from '@lucide/svelte/icons/square-pen';
	import X from '@lucide/svelte/icons/x';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { importFiles } from '#lib/import-files.ts';
	import { hasClaudeKey, type ChatMessage, type Page } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import { attempt, toasts } from '#lib/ui/toast.svelte.ts';
	import Answer from './Answer.svelte';
	import { BEST_MODEL, chatFor, MODEL_NAMES } from './chat.svelte.ts';
	import KeyForm from './KeyForm.svelte';
	import { renderAnswer } from './markdown.ts';

	let {
		page,
		controller,
		onclose
	}: { page: Page; controller: PageController | null; onclose: () => void } = $props();

	const STARTERS = [
		'Summarize this page',
		'Explain the hardest part simply',
		'Quiz me on this page, one question at a time',
		'Draw a diagram of the main idea'
	];

	const chat = $derived(chatFor(page.id));
	let ready = $state<boolean | null>(null);
	let list = $state<HTMLElement>();
	let field = $state<HTMLTextAreaElement>();

	const checkKey = () =>
		hasClaudeKey().then(
			(has) => (ready = has),
			(e) => {
				ready = false;
				toasts.error(e);
			}
		);
	void checkKey();

	$effect(() => {
		if (ready) field?.focus();
	});

	// Follow the answer as it grows, unless the person has scrolled up to read.
	let following = true;
	$effect(() => {
		void chat.messages.length;
		void chat.writing?.text;
		if (following && list) list.scrollTop = list.scrollHeight;
	});

	const selected = $derived(controller?.selection.size ?? 0);

	function send(question = chat.draft) {
		if (!controller) return;
		following = true;
		void chat.ask(question, page.title || 'Untitled page', controller);
	}

	function askBest(index: number) {
		const question = chat.messages.slice(0, index).findLast((m) => m.role === 'user');
		if (!controller || !question) return;
		following = true;
		void chat.ask(question.content, page.title || 'Untitled page', controller, 'best');
	}

	/** The object an answer points to, by the start of its id. */
	function find(short: string): string | undefined {
		if (!controller) return undefined;
		for (const [id] of controller.scene.all()) if (id.startsWith(short)) return id;
		return undefined;
	}
	function cite(short: string): string | null {
		const id = find(short);
		const object = id && controller?.scene.get(id);
		if (!object) return null;
		return object.t === 'pdf' ? `p. ${object.page + 1}` : 'note';
	}
	function show(short: string) {
		const id = find(short);
		if (id) controller?.reveal(id, true);
	}

	function addDiagram(svg: string) {
		if (!controller) return;
		attempt(
			importFiles([new File([svg], 'Diagram.svg', { type: 'image/svg+xml' })], controller)
		);
	}

	function addText(message: ChatMessage) {
		const html = renderAnswer(message.content, cite, true)
			.map((part) => (part.kind === 'html' ? part.html : ''))
			.join('');
		controller?.insertHtml(html);
	}

	async function copy(message: ChatMessage) {
		await navigator.clipboard.writeText(message.content.replace(/\s?\[\[[\w-]+\]\]/g, ''));
		toasts.show('Copied');
	}

	let resizing: { x: number; w: number } | null = null;
	// svelte-ignore state_referenced_locally
	let width = $state(settings.get('ui.claudeWidth'));
</script>

<aside class="panel" aria-label="Ask Claude" style="width:{width}px">
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="edge"
		onpointerdown={(e) => {
			resizing = { x: e.clientX, w: width };
			e.currentTarget.setPointerCapture(e.pointerId);
		}}
		onpointermove={(e) => {
			if (resizing) width = Math.max(300, Math.min(720, resizing.w + resizing.x - e.clientX));
		}}
		onpointerup={() => {
			resizing = null;
			settings.set('ui.claudeWidth', width);
		}}
	></div>
	<header>
		<h2>Ask Claude</h2>
		{#if chat.messages.length > 0}
			<button
				class="icon"
				title="Start a new chat"
				aria-label="Start a new chat"
				disabled={!!chat.writing}
				onclick={() => chat.load(true)}><SquarePen size={17} /></button
			>
		{/if}
		<button class="icon" title="Close (Ctrl+J)" aria-label="Close Claude" onclick={onclose}>
			<X size={18} />
		</button>
	</header>

	{#if ready === false}
		<div class="setup">
			<p>Claude can read the page you have open, explain it, quiz you, and draw diagrams.</p>
			<KeyForm onsaved={checkKey} />
		</div>
	{:else if ready}
		<div
			class="list"
			bind:this={list}
			role="log"
			onscroll={(e) => {
				const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
				following = scrollHeight - scrollTop - clientHeight < 40;
			}}
		>
			{#each chat.messages as message, i (message.id)}
				{#if message.role === 'user'}
					<p class="question">{message.content}</p>
				{:else}
					<article>
						<Answer text={message.content} {cite} oncite={show} ondiagram={addDiagram} />
						<footer>
							<button onclick={() => addText(message)}>Add to page</button>
							<button onclick={() => attempt(copy(message))}>Copy</button>
							{#if i === chat.messages.length - 1 && message.model !== BEST_MODEL && !chat.writing}
								<button
									title="Asks Claude Opus, which costs about 40 times more"
									onclick={() => askBest(i)}>Ask a smarter model</button
								>
							{/if}
							<span>{MODEL_NAMES[message.model] ?? ''}</span>
						</footer>
					</article>
				{/if}
			{/each}
			{#if chat.writing}
				<article aria-busy="true">
					{#if chat.writing.text}
						<Answer text={chat.writing.text} {cite} oncite={show} />
					{:else}
						<p class="thinking">
							{chat.writing.model && chat.writing.model !== 'claude-haiku-5-5'
								? `${MODEL_NAMES[chat.writing.model]} is thinking this through…`
								: 'Reading the page…'}
						</p>
					{/if}
				</article>
			{:else if chat.messages.length === 0}
				<div class="starters">
					{#each STARTERS as starter (starter)}
						<button onclick={() => send(starter)} disabled={!controller}>{starter}</button>
					{/each}
				</div>
			{/if}
			{#if chat.error}
				<div class="problem" role="alert">
					<p>{chat.error.message}</p>
					{#if chat.error.kind === 'ai_key'}<KeyForm onsaved={() => (chat.error = null)} />{/if}
				</div>
			{/if}
		</div>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				send();
			}}
		>
			{#if selected > 0}
				<p class="about">
					About your selection
					<button
						type="button"
						aria-label="Ask about the whole page"
						title="Ask about the whole page"
						onclick={() => controller?.select([])}><X size={13} /></button
					>
				</p>
			{/if}
			<textarea
				bind:this={field}
				bind:value={chat.draft}
				rows="1"
				placeholder={selected > 0 ? 'Ask about your selection' : 'Ask about this page'}
				aria-label="Question"
				onkeydown={(e) => {
					if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
					e.preventDefault();
					send();
				}}
			></textarea>
			{#if chat.writing}
				<button type="button" class="send" aria-label="Stop" title="Stop" onclick={() => chat.stop()}>
					<Square size={13} fill="currentColor" />
				</button>
			{:else}
				<button
					class="send"
					aria-label="Send"
					title="Send"
					disabled={!chat.draft.trim() || !controller}><ArrowUp size={17} /></button
				>
			{/if}
		</form>
	{/if}
</aside>

<style>
	.panel {
		position: relative;
		display: flex;
		flex: none;
		flex-direction: column;
		max-width: 60vw;
		border-left: 1px solid var(--line);
		background: var(--rail);
	}
	.edge {
		position: absolute;
		z-index: 2;
		inset: 0 auto 0 -4px;
		width: 8px;
		cursor: ew-resize;
		touch-action: none;
	}
	header {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 10px 10px 6px 16px;
	}
	h2 {
		flex: 1;
		margin: 0;
		font-size: 15px;
		font-weight: 650;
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
	.setup {
		display: grid;
		gap: 16px;
		padding: 8px 16px;
	}
	.setup > p {
		margin: 0;
	}
	.list {
		flex: 1;
		overflow: hidden auto;
		padding: 6px 16px 16px;
	}
	.question {
		width: fit-content;
		max-width: 88%;
		margin: 14px 0 12px auto;
		padding: 8px 12px;
		border-radius: 13px 13px 4px;
		background: var(--accent-soft);
		overflow-wrap: anywhere;
		user-select: text;
		-webkit-user-select: text;
		white-space: pre-wrap;
	}
	footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 2px;
		margin: 7px 0 0 -7px;
		color: var(--ink-faint);
		font-size: 12px;
	}
	footer button {
		padding: 3px 7px;
		border-radius: 6px;
		color: var(--ink-soft);
	}
	footer button:hover {
		background: var(--hover);
		color: var(--ink);
	}
	footer span {
		margin-left: auto;
	}
	.thinking {
		margin: 0;
		color: var(--ink-soft);
		animation: breathe 1.6s ease-in-out infinite alternate;
	}
	@keyframes breathe {
		to {
			opacity: 0.45;
		}
	}
	.starters {
		display: grid;
		justify-items: start;
		gap: 2px;
		margin: 4px -9px 0;
	}
	.starters button {
		padding: 7px 9px;
		border-radius: 8px;
		color: var(--accent);
		text-align: left;
	}
	.starters button:hover {
		background: var(--accent-soft);
	}
	.problem {
		display: grid;
		gap: 12px;
		margin-top: 14px;
		padding: 11px 13px;
		border: 1px solid var(--danger);
		border-radius: 10px;
	}
	.problem > p {
		margin: 0;
	}
	form {
		position: relative;
		margin: 0 12px 12px;
		border: 1px solid var(--line);
		border-radius: 13px;
		background: var(--raised);
	}
	.panel > form:focus-within {
		border-color: var(--accent);
	}
	.about {
		display: flex;
		align-items: center;
		gap: 4px;
		width: fit-content;
		margin: 8px 0 0 9px;
		padding: 2px 4px 2px 9px;
		border-radius: 7px;
		background: var(--accent-soft);
		color: var(--accent);
		font-size: 12px;
	}
	.about button {
		display: grid;
		place-items: center;
		width: 18px;
		height: 18px;
	}
	textarea {
		display: block;
		width: 100%;
		min-height: 44px;
		max-height: 200px;
		padding: 11px 48px 11px 13px;
		border: 0;
		outline: none;
		background: none;
		field-sizing: content;
		resize: none;
	}
	textarea::placeholder {
		color: var(--ink-faint);
	}
	.send {
		position: absolute;
		right: 7px;
		bottom: 7px;
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		border-radius: 9px;
		background: var(--accent);
		color: var(--on-accent);
	}
	.send:disabled {
		opacity: 0.35;
	}
</style>
