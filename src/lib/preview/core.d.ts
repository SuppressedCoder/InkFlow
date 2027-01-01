/** What `wasm-bindgen` makes from `crates/web-preview`, which only the web app and the preview are built with. */
declare module 'web-preview' {
	/** Failures are thrown as JSON text, and results are JSON text too. */
	export class Preview {
		constructor(saved?: Uint8Array);
		bytes(): Uint8Array;
		changes(): number;
		invoke(request: string): string;
		static is_change(request: string): boolean;
		sync(read: (hash: string) => Promise<Uint8Array | undefined>, url?: string): WebSync | undefined;
		import(name: string, mime: string, data: Uint8Array): string;
		write_page(section: string, title: string, text: string): string;
		context(page: string, title: string, items: string, question: string): string;
		chat_ask(page: string, question: string): string;
		chat_answer(chat: string, text: string, model: string): string;
		chat_forget(message: string): string;
		static practice_prompt(wanted: string): string;
		static practice_set(wanted: string, reply: string): string;
		static check_prompt(work: string): string;
		static check_marks(work: string, reply: string): string;
		static tidy_prompt(work: string): string;
		static tidied(work: string, reply: string): string;
		static mend_latex(text: string): string;
		static prompt(kind: 'answer' | 'cards' | 'quiz' | 'math' | 'text'): string;
	}
	export class WebSync {
		status(): string;
		send_mail(email: string, back: string): Promise<string>;
		follow_link(email: string, code: string, secret: string): Promise<string>;
		sign_in(email: string, code: string): Promise<string>;
		sign_out(): Promise<string>;
		round(): Promise<boolean>;
		file(hash: string): Promise<Uint8Array<ArrayBuffer>>;
		event(): Promise<string | undefined>;
	}
	export default function init(options: { module_or_path: string }): Promise<unknown>;
}
declare module 'web-preview/wasm' {
	const url: string;
	export default url;
}
