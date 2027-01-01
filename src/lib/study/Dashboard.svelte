<script lang="ts" module>
	import { call, type Quiz } from '#lib/ipc.ts';
	import { cards } from './cards.svelte.ts';
	import { dayEnd, dayName, dayStart, streak } from './days.ts';
	import { quizzes } from './quizzes.svelte.ts';
	import { nextOf, type Scope } from './session.svelte.ts';

	const PAST_DAYS = 400;
	const AHEAD_DAYS = 90;

	const range = (from: number, to: number) =>
		Array.from({ length: to - from + 1 }, (_, i) => from + i);

	/** Goes up when something on this page may have changed. */
	const version = () => cards.version + quizzes.version;

	/** Reads what this page shows. */
	export async function read() {
		const at = version();
		const [stats, due, all] = await Promise.all([
			call('study_stats', {
				past: range(1 - PAST_DAYS, 1).map((d) => dayStart(d)),
				ahead: range(0, AHEAD_DAYS + 1).map((d) => dayStart(d)),
				since_day: dayName(-6)
			}),
			call('card_due', { until: dayEnd() }),
			call('quiz_list', {})
		]);
		return { at, stats, due: due.length, top: nextOf(due), recent: all.slice(0, 6) };
	}
</script>

<script lang="ts">
	import { library } from '#lib/library.svelte.ts';
	import { toasts } from '#lib/ui/toast.svelte.ts';
	import Pile from './Pile.svelte';

	let {
		first,
		onstudy,
		onquiz,
		onmake
	}: {
		/** What was read before this page was opened. */
		first: Awaited<ReturnType<typeof read>>;
		onstudy: (scope: Scope) => void;
		onquiz: (quiz: Quiz) => void;
		/** Opens the page that was open last, with its flashcards. */
		onmake: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let now = $state.raw(first);
	const { stats, due, top, recent } = $derived(now);
	$effect(() => {
		if (version() !== now.at) read().then((fresh) => (now = fresh), (e) => toasts.error(e));
	});

	const dateOf = (offset: number) => new Date(dayStart(offset));
	const say = (offset: number, options: Intl.DateTimeFormatOptions) =>
		dateOf(offset).toLocaleDateString(undefined, options);
	const longDay = (offset: number) =>
		offset === 0
			? 'today'
			: offset === 1
				? 'tomorrow'
				: say(offset, { weekday: 'long', month: 'long', day: 'numeric' });
	const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
	const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

	const total = $derived(sum(stats.notebooks.map((n) => n.cards)));
	const days = $derived(streak(stats.answers));
	/** What there is to say about it, one sentence each. */
	const news = $derived.by(() => {
		if (total === 0) {
			return ['Make some from a page of notes. They come back here right before you would forget them.'];
		}
		const said = [];
		if (days > 0) said.push(`${count(days, 'day')} in a row.`);
		const [known, asked] = stats.recalled;
		if (asked > 0) {
			said.push(`You remembered ${Math.round((known / asked) * 100)}% of learned cards in the last 30 days.`);
		}
		const next = stats.ahead.findIndex((n, i) => i > 0 && n > 0);
		if (due === 0 && next > 0) {
			said.push(`${count(stats.ahead[next]!, 'card')} will be due ${longDay(next)}.`);
		}
		return said;
	});
	const colorOf = (page: string) => {
		const section = library.getSection(library.getPage(page)?.section_id ?? '');
		return library.getNotebook(section?.notebook_id ?? '')?.color ?? 'slate';
	};

	/** Those with something to show. Names and colors can change in the sidebar while this is open. */
	const notebooks = $derived(
		stats.notebooks
			.filter((book) => book.cards > 0 || book.ms > 0)
			.map((book) => {
				const { name, color } = library.getNotebook(book.id) ?? book;
				return { ...book, name: name || 'Untitled notebook', color };
			})
	);
	const mostTime = $derived(Math.max(1, ...notebooks.map((n) => n.ms)));
	function timeText(ms: number): string {
		const minutes = Math.round(ms / 60_000);
		if (minutes < 60) return `${minutes} min`;
		return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
	}

	/** Cards for each of the next 14 days. Those for today are the pile. */
	const ahead = $derived(stats.ahead.slice(1, 15));
	const mostAhead = $derived(Math.max(...ahead));

	/** As many weeks as there is something to see, within reason. */
	const weeks = $derived.by(() => {
		const since = stats.answers.findIndex((n) => n > 0);
		return since < 0 ? 0 : Math.max(12, Math.min(26, Math.ceil((stats.answers.length - since) / 7) + 1));
	});
	/** One column for each week, from Sunday to Saturday. Null after today. */
	const calendar = $derived.by(() => {
		const today = dateOf(0).getDay();
		return Array.from({ length: weeks }, (_, week) =>
			Array.from({ length: 7 }, (_, day) => {
				const offset = (week - weeks + 1) * 7 + day - today;
				return offset > 0 ? null : { offset, n: stats.answers.at(offset - 1) ?? 0 };
			})
		);
	});
	const answered = $derived(sum(calendar.flat().map((day) => day?.n ?? 0)));
	const months = $derived(
		calendar.map((week, i) => {
			const monthOf = (w: typeof week | undefined) => w && dateOf(w[0]!.offset).getMonth();
			const month = monthOf(week);
			// A month with a single week here has no room for its name.
			const named = month !== monthOf(calendar[i - 1]) && month === monthOf(calendar[i + 1]);
			return named ? say(week[0]!.offset, { month: 'short' }) : '';
		})
	);
	const LEVELS = [1, 10, 30, 60];
	const levelOf = (n: number) => LEVELS.filter((least) => n >= least).length;

	let tip = $state.raw<{ value: string; label: string; x: number; y: number } | null>(null);
	function point(target: EventTarget | null, value: string, label: string) {
		const mark = target as Element;
		const box = (mark.querySelector('.bar') ?? mark).getBoundingClientRect();
		tip = { value, label, x: box.x + box.width / 2, y: box.y };
	}
	const leave = () => (tip = null);
</script>

<div class="scroll" onscroll={leave}>
	<div class="page">
		<section class="today" aria-label="Today">
			<div class="start">
				<div class="words">
					<h1>
						{due > 0
							? `${count(due, 'card')} to study today`
							: total > 0
								? 'Nothing left for today'
								: 'No flashcards yet'}
					</h1>
					{#if news.length > 0}<p>{news.join(' ')}</p>{/if}
				</div>
				{#if due > 0}
					<button class="go" onclick={() => onstudy({})}>Start studying</button>
				{:else if total === 0 && library.page}
					<button class="go" onclick={onmake}>
						Make flashcards from {library.page.title ? `“${library.page.title}”` : 'the last page'}
					</button>
				{/if}
			</div>
			<div class="pile">
				<Pile {top} count={due} color={top ? colorOf(top.page_id) : ''} onpress={() => onstudy({})} />
			</div>
		</section>

		<div class="side">
			{#if notebooks.length > 0}
				<section>
					<table>
						<thead>
							<tr>
								<th><h2>Notebooks</h2></th><th class="n">Due</th><th class="n">Cards</th>
								<th class="time">Last 7 days</th><th aria-label="Study"></th>
							</tr>
						</thead>
						<tbody>
							{#each notebooks as book (book.id)}
								<tr>
									<td class="name"><i style="background:var(--tab-{book.color})"></i>{book.name}</td>
									<td class={['n', { none: !book.due }]}>{book.due}</td>
									<td class="n">{book.cards}</td>
									<td class="time">
										{#if book.ms > 0}
											<div>
												<b style="width:{(book.ms / mostTime) * 50}%"></b>{timeText(book.ms)}
											</div>
										{/if}
									</td>
									<td class="act">
										{#if book.due > 0}
											<button
												aria-label="Study {book.name}"
												onclick={() => onstudy({ notebook_id: book.id })}>Study</button
											>
										{/if}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</section>
			{/if}
			{#if recent.length > 0}
				<section>
					<h2>Quizzes</h2>
					<ul>
						{#each recent as quiz (quiz.id)}
							<li>
								<button onclick={() => onquiz(quiz)}>
									<strong>{quiz.title}</strong>
									<span>{quiz.page || 'Untitled page'}</span>
									<span class="score">
										{quiz.last ? `${quiz.last[0]} of ${quiz.last[1]} right` : 'Not taken yet'}
									</span>
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>

		<div class="side">
			{#if mostAhead > 0}
				<section>
					<h2>Due in the next two weeks <span>{count(sum(ahead), 'card')}</span></h2>
					<ol class="ahead" aria-label="Cards coming due, by day">
						{#each ahead as n, i (i)}
							{const day = i + 1}
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<li
								tabindex="0"
								aria-label="{count(n, 'card')} {longDay(day)}"
								onpointerenter={(e) => point(e.currentTarget, count(n, 'card'), longDay(day))}
								onfocus={(e) => point(e.currentTarget, count(n, 'card'), longDay(day))}
								onpointerleave={leave}
								onblur={leave}
							>
								<div class="slot">
									{#if n === mostAhead && ahead.indexOf(n) === i}<small>{n}</small>{/if}
									<div class="bar" style="height:{(n / mostAhead) * 72}px"></div>
								</div>
								<span>{say(day, { weekday: 'narrow' })}</span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}
			{#if weeks > 0}
				<section>
					<h2>Answers in the last {weeks} weeks <span>{answered.toLocaleString()}</span></h2>
					<div class="calendar" role="table" aria-label="Answers per day">
						{#each calendar as week, i (i)}
							<div class="week" role="row">
								<span class="month" role="rowheader">{months[i]}</span>
								{#each week as day, d (d)}
									{#if day}
										<div
											role="cell"
											tabindex="-1"
											class="day l{levelOf(day.n)}"
											aria-label="{count(day.n, 'answer')} {longDay(day.offset)}"
											onpointerenter={(e) =>
												point(e.currentTarget, count(day.n, 'answer'), longDay(day.offset))}
											onpointerleave={leave}
										></div>
									{/if}
								{/each}
							</div>
						{/each}
					</div>
					<p class="scale">
						Fewer {#each [0, 1, 2, 3, 4] as level (level)}<i class="day l{level}"></i>{/each} More
					</p>
				</section>
			{/if}
		</div>
	</div>
	{#if tip}
		<div class="tip" style="left:{tip.x}px;top:{tip.y}px"><b>{tip.value}</b> {tip.label}</div>
	{/if}
</div>

<style>
	.scroll {
		container-type: inline-size;
		height: 100%;
		overflow: hidden auto;
	}
	/* What to do is on the left, and how it goes is on the right. */
	.page {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 35%;
		gap: 52px 64px;
		width: min(1040px, 100% - 96px);
		margin: 0 auto;
		padding: 64px 0 72px;
	}
	.today {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: subgrid;
		align-items: center;
	}
	.side {
		display: grid;
		gap: 44px;
		align-content: start;
	}
	h1 {
		margin: 0;
		font-size: 34px;
		font-weight: 700;
		letter-spacing: -0.022em;
		line-height: 1.15;
	}
	h2 {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 16px;
		margin: 0 0 14px;
		font-size: 15px;
		font-weight: 650;
	}
	h2 span {
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 400;
	}
	.words p {
		max-width: 46ch;
		margin: 10px 0 0;
		color: var(--ink-soft);
		font-size: 15px;
	}
	.go {
		max-width: 100%;
		min-height: 44px;
		margin-top: 22px;
		padding: 8px 22px;
		border-radius: 12px;
		background: var(--accent);
		color: var(--on-accent);
		font-size: 15px;
		font-weight: 600;
	}
	.go:active {
		scale: 0.98;
	}

	table {
		width: 100%;
		border-collapse: collapse;
	}
	th {
		padding: 0 0 8px;
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 400;
		text-align: left;
		white-space: nowrap;
	}
	th h2 {
		margin: 0;
		color: var(--ink);
	}
	td {
		height: 44px;
		padding: 0;
		border-top: 1px solid var(--line);
	}
	.name {
		max-width: 0;
		width: 100%;
		padding-right: 12px;
		overflow: hidden;
		font-weight: 550;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name i {
		display: inline-block;
		width: 6px;
		height: 18px;
		margin-right: 12px;
		border-radius: 2px;
		vertical-align: -4px;
	}
	.n {
		min-width: 54px;
		padding-left: 16px;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.n.none {
		color: var(--ink-faint);
	}
	.time {
		padding-left: 32px;
	}
	.time div {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 156px;
		color: var(--ink-soft);
		font-size: 13px;
		white-space: nowrap;
	}
	.time b {
		min-width: 3px;
		height: 10px;
		border-radius: 0 3px 3px 0;
		background: var(--accent);
	}
	.act {
		min-width: 76px;
		text-align: right;
	}
	.act button {
		height: 32px;
		padding: 0 13px;
		border-radius: 9px;
		background: var(--hover);
		font-weight: 550;
	}
	.act button:hover {
		background: var(--pressed);
	}

	ol,
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.ahead {
		display: flex;
	}
	.ahead li {
		flex: 1;
		min-width: 0;
		border-radius: 6px;
		text-align: center;
	}
	.slot {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		height: 92px;
		border-bottom: 1px solid var(--line);
	}
	.bar {
		width: min(18px, 64%);
		border-radius: 4px 4px 0 0;
		background: var(--accent);
	}
	.ahead li:hover .bar {
		background: color-mix(in srgb, var(--accent) 80%, var(--ink));
	}
	.ahead small {
		margin-bottom: 3px;
		font-size: 12px;
		font-weight: 600;
	}
	.ahead span {
		display: block;
		margin-top: 6px;
		color: var(--ink-soft);
		font-size: 12px;
	}

	.calendar {
		display: flex;
		gap: 3px;
	}
	.week {
		display: grid;
		flex: 1;
		grid-template-rows: 18px;
		gap: 3px;
		align-content: start;
		min-width: 0;
		max-width: 18px;
	}
	.month {
		width: 0;
		color: var(--ink-soft);
		font-size: 12px;
		white-space: nowrap;
	}
	.day {
		aspect-ratio: 1;
		border-radius: 3px;
		background: var(--hover);
	}
	.l1 {
		background: color-mix(in srgb, var(--accent) 28%, var(--paper));
	}
	.l2 {
		background: color-mix(in srgb, var(--accent) 50%, var(--paper));
	}
	.l3 {
		background: color-mix(in srgb, var(--accent) 74%, var(--paper));
	}
	.l4 {
		background: var(--accent);
	}
	.week .day:hover {
		outline: 1.5px solid var(--ink-soft);
	}
	.scale {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 3px;
		margin: 10px 0 0;
		color: var(--ink-soft);
		font-size: 12px;
	}
	.scale i {
		width: 11px;
	}
	.scale i:first-of-type {
		margin-left: 4px;
	}
	.scale i:last-of-type {
		margin-right: 4px;
	}

	li:has(> button) {
		border-top: 1px solid var(--line);
	}
	ul button {
		display: flex;
		align-items: center;
		gap: 12px;
		width: calc(100% + 20px);
		min-height: 40px;
		margin: 2px -10px;
		padding: 4px 10px;
		border-radius: 9px;
		text-align: left;
	}
	ul button:hover {
		background: var(--hover);
	}
	ul strong {
		font-weight: 550;
	}
	ul span {
		overflow: hidden;
		color: var(--ink-soft);
		font-size: 13px;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	ul .score {
		flex: none;
		margin-left: auto;
	}
	.tip {
		position: fixed;
		z-index: 30;
		padding: 5px 10px;
		border-radius: 8px;
		background: var(--ink);
		color: var(--paper);
		font-size: 13px;
		pointer-events: none;
		transform: translate(-50%, calc(-100% - 6px));
		white-space: nowrap;
	}

	/* One below the other. */
	@container (max-width: 980px) {
		.page {
			grid-template-columns: minmax(0, 1fr);
			gap: 44px;
			width: min(600px, 100% - 64px);
		}
		.today {
			grid-template-columns: minmax(0, 1fr) 240px;
			column-gap: 32px;
		}
		h1 {
			font-size: 28px;
		}
	}
	@container (max-width: 560px) {
		.page {
			width: calc(100% - 40px);
			padding-top: 72px;
		}
		.today {
			grid-template-columns: minmax(0, 1fr);
		}
		.start {
			display: contents;
		}
		.pile {
			margin-top: 28px;
		}
		.go {
			order: 1;
		}
		/* Names come first where there is no room for everything. */
		.time,
		ul span:not(.score) {
			display: none;
		}
	}
</style>
