import { call, type QuizDraft } from '#lib/ipc.ts';

/** Quizzes, which are written by Claude and kept with the page they are about. */
class Quizzes {
	/** Counts changes, so that open lists know to read again. */
	version = $state(0);

	async add(page_id: string, { title, questions }: QuizDraft): Promise<void> {
		const fields = { page_id, title, questions: JSON.stringify(questions) };
		await call('node_create', { table: 'quiz', fields });
		this.version++;
	}

	/** Deletes softly. Returns how to undo it. */
	async remove(id: string): Promise<() => Promise<void>> {
		const set = async (deleted_at: number | null) => {
			await call('node_patch', { table: 'quiz', id, fields: { deleted_at } });
			this.version++;
		};
		await set(Date.now());
		return () => set(null);
	}

	async finish(id: string, answers: boolean[]): Promise<void> {
		await call('quiz_finish', { id, answers });
		this.version++;
	}
}

export const quizzes = new Quizzes();
