/** Asks Claude through claude.ai, on the plan of whoever has the preview open. */
import { Preview } from 'web-preview';
import type { Ask, AskEvent, CardDraft, ChatMessage, ExamSet, HandMath, HandText, Make, OnWork, PartMarks, Practice, QuizDraft, TidyPart } from '#lib/ipc.ts';

interface Options {
	modelTier?: 'default' | 'complex';
	images?: Blob[];
	signal?: AbortSignal;
	cache?: false;
	onText?: (part: { text: string; delta: string }) => void;
}
type Turn = { role: 'user' | 'assistant'; content: string };
interface Sample {
	(input: Turn[], options: Options): Promise<{ text: string; truncated: boolean }>;
	json(input: string, options: Options): Promise<unknown>;
}
type Host = { use(name: 'sample'): Promise<Sample | null> };

/** Null where the page isn't shown by claude.ai, or Claude isn't allowed there. */
const sample: Promise<Sample | null> =
	(globalThis as { claude?: Host }).claude?.use('sample').catch(() => null) ?? Promise.resolve(null);

/** The host can take a minute to say no, so an answer that takes long counts as one. */
export const canAsk = (): Promise<boolean> =>
	Promise.race([
		sample.then((s) => s !== null),
		new Promise<boolean>((resolve) => setTimeout(resolve, 8000, false))
	]);

const MOST_TURNS = 12;
const running = new Map<string, AbortController>();
export const stop = (page: string) => running.get(page)?.abort();

function explain(e: unknown): { kind: string; message: string } {
	const { code, message } = (e ?? {}) as { code?: string; message?: string };
	if (code === 'not_granted') return { kind: 'ai_off', message: 'Allow this page to ask Claude, then try again.' };
	if (code === 'rate_limited') return { kind: 'ai_busy', message: 'Your Claude plan has reached its limit for now. Try again later.' };
	return { kind: 'ai', message: message ?? 'Claude couldn’t answer. Try again.' };
}

async function ready(): Promise<Sample> {
	const found = await sample;
	if (!found) throw { kind: 'ai_off', message: 'Claude can only be asked when this preview is open on claude.ai.' };
	return found;
}

function picture(base64: string | undefined): Blob[] | undefined {
	if (!base64) return undefined;
	const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
	return [new Blob([bytes], { type: 'image/jpeg' })];
}

const about = (selection: string | undefined) =>
	selection === undefined
		? ''
		: `This is about what the student has selected. The image, if any, shows only the selection.\n<selection>\n${selection}\n</selection>\n\n`;

export async function ask(core: Preview, ask: Ask, emit: (event: AskEvent) => void): Promise<void> {
	const claude = await ready();
	const question = ask.question.trim();
	const context = JSON.parse(core.context(ask.page_id, ask.title, JSON.stringify(ask.items), question)) as string;
	const { chat, before, asked } = JSON.parse(core.chat_ask(ask.page_id, question)) as {
		chat: string;
		before: ChatMessage[];
		asked: ChatMessage;
	};
	emit({ type: 'started', question: asked });
	const model = ask.tier === 'best' ? 'claude-opus-5-6' : '';
	emit({ type: 'model', model });
	const turns: Turn[] = [
		{ role: 'user', content: `${Preview.prompt('answer')}\n\n${context}` },
		{ role: 'assistant', content: 'I have read the page.' },
		...before.slice(-MOST_TURNS).map(({ role, content }) => ({ role, content })),
		{ role: 'user', content: about(ask.selection) + question }
	];
	const control = new AbortController();
	running.set(ask.page_id, control);
	let written = '';
	try {
		const done = await claude(turns, {
			modelTier: ask.tier === 'best' ? 'complex' : 'default',
			images: picture(ask.image),
			signal: control.signal,
			cache: false,
			onText: ({ text }) => {
				// The host says "Thinking..." until the first words arrive.
				if (!text.startsWith(written) || text === 'Thinking...') return;
				emit({ type: 'text', text: text.slice(written.length) });
				written = text;
			}
		});
		written = done.text;
	} catch (e) {
		if (!control.signal.aborted || !written) {
			core.chat_forget(asked.id);
			throw control.signal.aborted ? { kind: 'ai_empty', message: 'Stopped.' } : explain(e);
		}
	} finally {
		running.delete(ask.page_id);
	}
	emit({ type: 'done', answer: JSON.parse(core.chat_answer(chat, written.trim(), model)), cost: 0 });
}

const SHAPES = {
	cards: '{"cards": [{"front": string, "back": string, "source": string}]}',
	math: '{"equations": string[], "unsure": string}',
	text: '{"text": string, "unsure": string}',
	quiz: '{"title": string, "questions": [{"question": string, "choices": string[], "answer": string, "why": string, "source": string}]}'
};

const contextOf = (core: Preview, make: Make) =>
	JSON.parse(
		core.context(make.page_id, make.title, JSON.stringify(make.items), make.selection ?? make.title)
	) as string;

/** Asks for JSON. The host takes one text, so everything goes into it. */
async function askJson(prompt: string, make: Make): Promise<unknown> {
	const claude = await ready();
	const images = [make.image, ...(make.images ?? [])].flatMap((image) => picture(image) ?? []);
	try {
		return await claude.json(prompt, {
			modelTier: make.tier && make.tier !== 'everyday' ? 'complex' : 'default',
			images: images.length > 0 ? images : undefined,
			cache: false
		});
	} catch (e) {
		throw explain(e);
	}
}

async function make<T>(core: Preview, kind: keyof typeof SHAPES, make: Make): Promise<T> {
	const known = make.existing.length
		? `\n\nThe page already has these cards, so make others:\n${make.existing.map((c) => `- ${c}\n`).join('')}`
		: '';
	const prompt = `${Preview.prompt(kind)}${known}\n\n${contextOf(core, make)}\n\n${about(make.selection)}Answer only with JSON of this shape: ${SHAPES[kind]}`;
	return (await askJson(prompt, make)) as T;
}

export async function makePractice(core: Preview, from: Practice): Promise<ExamSet> {
	const wanted = JSON.stringify(from.wanted);
	const prompt = JSON.parse(Preview.practice_prompt(wanted)) as string;
	const reply = await askJson(`${contextOf(core, from)}\n\n${about(from.selection)}${prompt}`, from);
	const set = JSON.parse(Preview.practice_set(wanted, JSON.stringify(reply))) as ExamSet | null;
	if (!set) throw { kind: 'ai_empty', message: 'Claude found no question there. Say what it should be about, or paste the whole question.' };
	return set;
}

export async function checkWork(from: OnWork): Promise<{ parts: PartMarks[] }> {
	const work = JSON.stringify(from.work);
	const reply = await askJson(JSON.parse(Preview.check_prompt(work)) as string, from);
	const marks = JSON.parse(Preview.check_marks(work, JSON.stringify(reply))) as { parts: PartMarks[] } | null;
	if (!marks) throw { kind: 'ai_empty', message: 'Claude’s score didn’t fit the rubric. Try once more.' };
	return marks;
}

export async function tidyWork(from: OnWork): Promise<{ parts: TidyPart[] }> {
	const work = JSON.stringify(from.work);
	const reply = await askJson(JSON.parse(Preview.tidy_prompt(work)) as string, from);
	const tidied = JSON.parse(Preview.tidied(work, JSON.stringify(reply))) as { parts: TidyPart[] } | null;
	if (!tidied) throw { kind: 'ai_empty', message: 'Claude couldn’t read this work. Try once more.' };
	return tidied;
}

const mend = (text: string) => Preview.mend_latex(text);

/** The whole id of the object Claude cites, because it only sees the start of each. */
const source = (from: Make, short: string) =>
	(short && from.items.find((item) => item.id.startsWith(short.replace(/[[\]]/g, '')))?.id) || '';

export async function makeCards(core: Preview, from: Make): Promise<CardDraft[]> {
	const { cards } = await make<{ cards: CardDraft[] }>(core, 'cards', from);
	const good = cards.filter((c) => c.front.trim() && c.back.trim());
	if (!good.length) throw { kind: 'ai_empty', message: 'Claude found nothing on this page to make cards from.' };
	return good.map((card) => ({
		front: mend(card.front),
		back: mend(card.back),
		source: source(from, card.source)
	}));
}

export async function makeQuiz(core: Preview, from: Make): Promise<QuizDraft> {
	const { title, questions } = await make<QuizDraft>(core, 'quiz', from);
	const good = questions.filter((q) => !q.choices.length || q.choices.includes(q.answer));
	if (!good.length) throw { kind: 'ai_empty', message: 'Claude found nothing on this page to ask about.' };
	return {
		title: mend(title),
		questions: good.map((q) => ({
			question: mend(q.question),
			choices: q.choices.map(mend),
			answer: mend(q.answer),
			why: mend(q.why),
			source: source(from, q.source)
		}))
	};
}

export async function readMath(core: Preview, from: Make): Promise<HandMath> {
	const { equations, unsure } = await make<HandMath>(core, 'math', from);
	const good = equations.map((tex) => mend(tex).replace(/^[\s$]+|[\s$]+$/g, '')).filter(Boolean);
	if (!good.length) throw { kind: 'ai_empty', message: 'Claude found no math in this handwriting.' };
	return { equations: good, unsure };
}

export async function readText(core: Preview, from: Make): Promise<HandText> {
	const { text, unsure } = await make<HandText>(core, 'text', from);
	const good = mend(text).trim();
	if (!good) throw { kind: 'ai_empty', message: 'Claude found no words in this handwriting.' };
	return { text: good, unsure };
}
