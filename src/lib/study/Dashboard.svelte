<script lang="ts" module>
	import { call, type Quiz } from '#lib/ipc.ts';
	import { cards } from './cards.svelte.ts';
	import { dayName, dayStart, streak } from './days.ts';
	import { quizzes } from './quizzes.svelte.ts';

	const PAST_DAYS = 400;
	const AHEAD_DAYS = 14;
	const WEEKS = 26;

	const range = (from: number, to: number) =>
		Array.from({ length: to - from + 1 }, (_, i) => from + i);

	/** Goes up when something on this page may have changed. */
	const version = () => cards.version + quizzes.version;

	/** Reads what this page shows. */
	export async function read() {
		const at = version();
		const [stats, all] = await Promise.all([
			call('study_stats', {
				past: range(1 - PAST_DAYS, 1).map((d) => dayStart(d)),
				ahead: range(0, AHEAD_DAYS).map((d) => dayStart(d)),
				since_day: dayName(-6)
			}),
			call('quiz_list', {})
		]);
		return { at, stats, recent: all.slice(0, 6) };
	}
</script>

<script lang="ts">
	import { library } from '#lib/library.svelte.ts';
	import { toasts } from '#lib/ui/toast.svelte.ts';
	import type { Scope } from './session.svelte.ts';

	let {
		first,
		onstudy,
		onquiz
	}: {
		/** What was read before this page was opened. */
		first: Awaited<ReturnType<typeof read>>;
		onstudy: (scope: Scope) => void;
		onquiz: (quiz: Quiz) => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let now = $state.raw(first);
	const { stats, recent } = $derived(now);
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

	const due = $derived(stats?.ahead[0] ?? 0);
	const nextDay = $derived(stats?.ahead.findIndex((n, i) => i > 0 && n > 0) ?? -1);
	const days = $derived(streak(stats?.answers ?? []));
	const total = $derived(stats?.notebooks.reduce((n, b) => n + b.cards, 0) ?? 0);

	/** Names and colors come from the library, as the sidebar can change them while this is open. */
	const notebooks = $derived(
		(stats?.notebooks ?? []).map((book) => {
			const { name, color } = library.getNotebook(book.id) ?? book;
			return { ...book, name, color };
		})
	);

	const mostTime = $derived(Math.max(1, ...(stats?.notebooks.map((n) => n.ms) ?? [])));
	function timeText(ms: number): string {
		const minutes = Math.round(ms / 60_000);
		if (minutes < 60) return `${minutes} min`;
		return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
	}

	const mostAhead = $derived(Math.max(1, ...(stats?.ahead ?? [])));

	/** The last weeks, one column each, from Sunday to Saturday. Null after today. */
	const calendar = $derived.by(() => {
		const today = dateOf(0).getDay();
		return Array.from({ length: WEEKS }, (_, week) =>
			Array.from({ length: 7 }, (_, day) => {
				const offset = (week - WEEKS + 1) * 7 + day - today;
				return offset > 0 ? null : { offset, n: stats?.answers.at(offset - 1) ?? 0 };
			})
		);
	});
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
	{#if stats}
		<div class="page">
			<section class="today" aria-label="Today">
				<h1>{due > 0 ? `${count(due, 'card')} to study today` : 'Nothing left for today'}</h1>
				<p>
					{#if total === 0}
						Open a page and make flashcards from it. They come back here right before you would
						forget them.
					{:else}
						{days > 0 ? `${count(days, 'day')} in a row. ` : ''}{stats.recalled[1] > 0
							? `You remembered ${Math.round((stats.recalled[0] / stats.recalled[1]) * 100)}% of learned cards in the last 30 days. `
							: ''}{due === 0 && nextDay > 0
							? `${count(stats.ahead[nextDay]!, 'card')} will be due ${longDay(nextDay)}.`
							: ''}
					{/if}
				</p>
				{#if due > 0}<button class="go" onclick={() => onstudy({})}>Start studying</button>{/if}
			</section>

			<section>
				<table>
					<thead>
						<tr>
							<th>Notebook</th><th class="n">Due</th><th class="n">Cards</th>
							<th class="time">Time, last 7 days</th><th aria-label="Study"></th>
						</tr>
					</thead>
					<tbody>
						{#each notebooks as book (book.id)}
							<tr>
								<td class="name">
									<i style="background:var(--tab-{book.color})"></i>{book.name || 'Untitled notebook'}
								</td>
								<td class="n">{book.due}</td>
								<td class="n">{book.cards}</td>
								<td class="time">
									<div>
										{#if book.ms > 0}<b style="width:{(book.ms / mostTime) * 62}%"></b>{/if}
										{timeText(book.ms)}
									</div>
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

			{#if total > 0}
				<section>
					<h2>Cards coming due</h2>
					<ol class="ahead" aria-label="Cards coming due, by day">
						{#each stats.ahead as n, i (i)}
							<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
							<li
								tabindex="0"
								aria-label="{count(n, 'card')} {longDay(i)}"
								onpointerenter={(e) => point(e.currentTarget, count(n, 'card'), longDay(i))}
								onfocus={(e) => point(e.currentTarget, count(n, 'card'), longDay(i))}
								onpointerleave={leave}
								onblur={leave}
							>
								<div class="slot">
									{#if n > 0 && (i === 0 || n === mostAhead)}<small>{n}</small>{/if}
									<div class="bar" style="height:{(n / mostAhead) * 82}px"></div>
								</div>
								<span>{i === 0 ? 'Today' : say(i, { weekday: 'short' })}</span>
							</li>
						{/each}
					</ol>
				</section>
			{/if}

			<section>
				<h2>Answers in the last {WEEKS} weeks</h2>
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
	{/if}
	{#if tip}
		<div class="tip" style="left:{tip.x}px;top:{tip.y}px"><b>{tip.value}</b> {tip.label}</div>
	{/if}
</div>

<style>
	.scroll {
		height: 100%;
		overflow: hidden auto;
	}
	.page {
		animation: rise-in 240ms var(--ease);
		display: grid;
		gap: 44px;
		width: min(760px, 100% - 64px);
		margin: 0 auto;
		padding: 56px 0 72px;
	}
	h1 {
		margin: 0;
		font-size: 34px;
		font-weight: 700;
		letter-spacing: -0.022em;
		line-height: 1.15;
	}
	h2 {
		margin: 0 0 14px;
		font-size: 16px;
		font-weight: 650;
	}
	.today p {
		max-width: 60ch;
		margin: 8px 0 0;
		color: var(--ink-soft);
		font-size: 15px;
	}
	.go {
		height: 42px;
		margin-top: 20px;
		padding: 0 22px;
		border-radius: 11px;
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
		padding: 0 0 7px;
		color: var(--ink-soft);
		font-size: 13px;
		font-weight: 400;
		text-align: left;
	}
	td {
		height: 42px;
		padding: 0;
		border-top: 1px solid var(--line);
	}
	.name {
		max-width: 220px;
		padding-right: 16px;
		overflow: hidden;
		font-weight: 550;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.name i {
		display: inline-block;
		width: 8px;
		height: 18px;
		margin-right: 11px;
		border-radius: 3px;
		vertical-align: -4px;
	}
	.n {
		width: 62px;
		font-variant-numeric: tabular-nums;
		text-align: right;
	}
	.time {
		padding-left: 40px;
	}
	.time div {
		display: flex;
		align-items: center;
		gap: 8px;
		color: var(--ink-soft);
		font-size: 13px;
		white-space: nowrap;
	}
	.time b {
		min-width: 3px;
		height: 10px;
		border-radius: 0 4px 4px 0;
		background: var(--accent);
	}
	.act {
		width: 74px;
		text-align: right;
	}
	.act button {
		height: 28px;
		padding: 0 12px;
		border-radius: 8px;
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
		border-radius: 6px;
		text-align: center;
	}
	.slot {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		height: 104px;
		border-bottom: 1px solid var(--line);
	}
	.bar {
		width: min(24px, 62%);
		border-radius: 4px 4px 0 0;
		background: var(--accent);
		transform-origin: 50% 100%;
		animation: grow 360ms var(--ease);
	}
	@keyframes grow {
		from {
			scale: 1 0;
		}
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
	}
	.month {
		width: 0;
		color: var(--ink-soft);
		font-size: 12px;
		white-space: nowrap;
	}
	.day {
		aspect-ratio: 1;
		border-radius: 4px;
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
		width: 12px;
	}
	.scale i:first-of-type {
		margin-left: 4px;
	}
	.scale i:last-of-type {
		margin-right: 4px;
	}

	ul button {
		display: flex;
		align-items: baseline;
		gap: 12px;
		width: calc(100% + 20px);
		margin: 0 -10px;
		padding: 9px 10px;
		border-radius: 8px;
		text-align: left;
	}
	ul button:hover {
		background: var(--hover);
	}
	ul strong {
		font-weight: 550;
	}
	ul span {
		color: var(--ink-soft);
		font-size: 13px;
	}
	.score {
		margin-left: auto;
		white-space: nowrap;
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
</style>
