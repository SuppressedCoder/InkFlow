<script lang="ts">
	import Paperclip from '@lucide/svelte/icons/paperclip';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import X from '@lucide/svelte/icons/x';
	import type { PageController } from '#lib/canvas/controller.svelte.ts';
	import { monthStart, pageForClaude } from '#lib/claude/page.ts';
	import { ACCEPT } from '#lib/import-files.ts';
	import { makePractice, type CoreError, type Page, type Wanted } from '#lib/ipc.ts';
	import { settings } from '#lib/settings.svelte.ts';
	import Problem from '#lib/study/Problem.svelte';
	import SidePanel from '#lib/ui/SidePanel.svelte';
	import { attempt } from '#lib/ui/toast.svelte.ts';
	import { placeQuestions } from './place.ts';
	import { MOST_PAGES, openSource, readSource, type Source } from './source.ts';

	let {
		page,
		controller,
		onclose
	}: { page: Page; controller: PageController | null; onclose: () => void } = $props();

	const EXAMS = [
		'AP Biology', 'AP Calculus AB', 'AP Calculus BC', 'AP Chemistry', 'AP Computer Science A',
		'AP Environmental Science', 'AP Human Geography', 'AP Macroeconomics', 'AP Microeconomics',
		'AP Physics 1', 'AP Physics 2', 'AP Physics C: Electricity and Magnetism', 'AP Physics C: Mechanics',
		'AP Precalculus', 'AP Psychology', 'AP Statistics', 'AP U.S. Government and Politics',
		'AP U.S. History', 'AP World History: Modern'
	];

	let keep = $state(false);
	let request = $state('');
	let exam = $state(settings.get('practice.exam'));
	let kinds = $state<Wanted['kinds']>('frq');
	let count = $state(1);
	let withPage = $state(false);
	let source = $state.raw<Source | null>(null);
	let first = $state(1);
	let last = $state(1);
	let making = $state(false);
	let note = $state('');
	let problem = $state.raw<CoreError | null>(null);
	let picker = $state<HTMLInputElement>();
	let dropping = $state(false);

	const selected = $derived((controller?.selection.size ?? 0) > 0);
	/** With nothing else to go by, the page is what the questions are about. */
	const usesPage = $derived(withPage || selected || (!request.trim() && !source));
	const tooMany = $derived(last - first + 1 > MOST_PAGES);
	const pagesWrong = $derived(
		!!source && (tooMany || !(first >= 1) || !(last >= first) || last > source.pages)
	);

	async function attach(file: File | undefined) {
		if (!file) return;
		const opened = await openSource(file);
		source = opened;
		first = 1;
		last = Math.min(MOST_PAGES, opened.pages);
	}

	async function make() {
		if (!controller || making || pagesWrong) return;
		// The page can be left while Claude is still writing. The questions go where they were asked for.
		const target = controller;
		const { id, title } = page;
		making = true;
		problem = null;
		note = '';
		settings.set('practice.exam', exam.trim());
		try {
			const seen = usesPage
				? await pageForClaude(target)
				: { items: [], month_start: monthStart() };
			const file = source ? await readSource(source, first, last) : null;
			const work = async () => {
				const set = await makePractice({
					page_id: id,
					title: title || 'Untitled page',
					...seen,
					images: file?.images ?? [],
					existing: [],
					tier: 'hard',
					wanted: {
						request,
						exam,
						kinds,
						count,
						keep,
						file_name: source?.file.name ?? '',
						file_text: file?.text ?? '',
						from_page: usesPage
					}
				});
				await placeQuestions(target, set, exam.trim());
				return set.note;
			};
			note = await target.page.hold(work());
			request = '';
			source = null;
		} catch (e) {
			problem = e as CoreError;
		} finally {
			making = false;
		}
	}
</script>

<SidePanel name="practice" {onclose}>
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<form
		class={{ dropping }}
		aria-label="Make practice questions"
		onsubmit={(e) => {
			e.preventDefault();
			void make();
		}}
		ondragover={(e) => {
			if (!e.dataTransfer?.types.includes('Files')) return;
			e.preventDefault();
			dropping = true;
		}}
		ondragleave={() => (dropping = false)}
		ondrop={(e) => {
			e.preventDefault();
			dropping = false;
			attempt(attach(e.dataTransfer?.files[0]));
		}}
	>
		<div class="choice" role="group" aria-label="What to do">
			<button type="button" aria-pressed={!keep} onclick={() => (keep = false)}>Write new</button>
			<button type="button" aria-pressed={keep} onclick={() => (keep = true)}>Format mine</button>
		</div>
		<label>
			{keep ? 'Your question' : 'What about?'}
			<textarea
				rows="3"
				bind:value={request}
				placeholder={keep
					? 'Paste a question, or attach a PDF or picture of it'
					: 'Related rates with a cone, medium difficulty'}
				onkeydown={(e) => {
					if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void make();
				}}
			></textarea>
		</label>
		{#if source}
			<div class="file">
				<Paperclip size={14} />
				<span title={source.file.name}>{source.file.name}</span>
				<button
					type="button"
					title="Remove"
					aria-label="Remove {source.file.name}"
					onclick={() => (source = null)}><X size={14} /></button
				>
			</div>
			{#if source.pages > 1}
				<div class="pages">
					Pages
					<input type="number" aria-label="First page" min="1" max={source.pages} bind:value={first} />
					to
					<input type="number" aria-label="Last page" min={first} max={source.pages} bind:value={last} />
					of {source.pages}
				</div>
				{#if tooMany}<p>Choose at most {MOST_PAGES} pages at a time.</p>{/if}
			{/if}
		{:else}
			<button type="button" class="attach" onclick={() => picker?.click()}>
				<Paperclip size={14} /> Attach a PDF or picture
			</button>
		{/if}
		<label class="check">
			{#if selected}
				<input type="checkbox" checked disabled /> Use what is selected
			{:else}
				<input
					type="checkbox"
					checked={usesPage}
					disabled={usesPage && !withPage}
					onchange={(e) => (withPage = e.currentTarget.checked)}
				/>
				Use what is on this page
			{/if}
		</label>
		<label>
			Exam
			<input list="exams" bind:value={exam} placeholder="AP Calculus AB" />
			<datalist id="exams">{#each EXAMS as name (name)}<option value={name}></option>{/each}</datalist>
		</label>
		{#if !keep}
			<div class="row">
				<label>
					Kind
					<select bind:value={kinds}>
						<option value="frq">Free response</option>
						<option value="mcq">Multiple choice</option>
						<option value="both">Both</option>
					</select>
				</label>
				<label>
					How many
					<select bind:value={count}>
						{#each [1, 2, 3, 5, 8, 10] as n (n)}<option value={n}>{n}</option>{/each}
					</select>
				</label>
			</div>
		{/if}
		<button class="main" disabled={!controller || making || pagesWrong}>
			<Sparkles size={15} />
			{making ? (keep ? 'Formatting…' : 'Writing questions…') : keep ? 'Format on this page' : 'Make questions'}
		</button>
		{#if problem}<Problem {problem} onretry={make} />{/if}
		{#if note}<p role="status">{note}</p>{/if}
		<p>
			{keep
				? 'The wording stays the same. Only the layout changes.'
				: 'New questions in the style of the exam. They are not real exam questions.'}
			Write your work in the box under each part, and use the space beside it for scratch work.
		</p>
	</form>
	<input
		bind:this={picker}
		type="file"
		accept={ACCEPT}
		aria-label="Question file"
		hidden
		onchange={(e) => {
			attempt(attach(e.currentTarget.files?.[0]));
			e.currentTarget.value = '';
		}}
	/>
</SidePanel>

<style>
	form {
		display: grid;
		flex: 1;
		align-content: start;
		gap: 12px;
		overflow: hidden auto;
		padding: 6px 16px 16px;
	}
	form.dropping {
		outline: 2px solid var(--accent);
		outline-offset: -4px;
	}
	label {
		display: grid;
		gap: 5px;
		color: var(--ink-soft);
		font-size: 13px;
	}
	textarea,
	select,
	input:not([type='checkbox']) {
		width: 100%;
		min-width: 0;
		height: calc(var(--press) + 2px);
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: 9px;
		background-color: var(--paper);
		color: var(--ink);
		font-size: 14px;
	}
	select {
		padding-right: 30px;
	}
	textarea {
		height: auto;
		max-height: 40vh;
		padding: 9px 11px;
		field-sizing: content;
		min-height: 80px;
		resize: none;
	}
	.choice {
		display: grid;
		grid-template-columns: 1fr 1fr;
		padding: 2px;
		border-radius: 9px;
		background: var(--hover);
	}
	.choice button {
		height: var(--press-inner);
		border-radius: 7px;
		color: var(--ink-soft);
		font-weight: 550;
	}
	.choice button[aria-pressed='true'] {
		background: var(--raised);
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.14);
		color: var(--ink);
	}
	.row {
		display: grid;
		grid-template-columns: 2fr 1fr;
		gap: 10px;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--ink);
		font-size: 14px;
	}
	.check input {
		margin: 0;
		accent-color: var(--accent);
	}
	.attach,
	.file {
		display: flex;
		align-items: center;
		justify-self: start;
		gap: 7px;
		max-width: 100%;
		height: var(--press);
		padding: 0 10px;
		border-radius: 8px;
		background: var(--hover);
	}
	.attach:hover {
		background: var(--pressed);
	}
	.file span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.file button {
		display: grid;
		place-items: center;
		width: var(--press-inner);
		height: var(--press-inner);
		margin-right: -8px;
		border-radius: 6px;
	}
	.file button:hover {
		background: var(--hover);
	}
	.pages {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.pages input {
		width: 64px !important;
	}
	.main {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		height: calc(var(--press) + 4px);
		border-radius: 9px;
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.main:hover:not(:disabled) {
		background: var(--accent-over);
	}
	.main:disabled {
		opacity: 0.5;
	}
	p {
		margin: 0;
		color: var(--ink-soft);
		font-size: 13px;
	}
</style>
