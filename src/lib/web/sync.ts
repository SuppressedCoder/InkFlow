/** Decides when the web app syncs, and answers what `ipc.ts` asks about it. */
import type { WebSync } from 'web-preview';
import { toasts } from '#lib/ui/toast.svelte.ts';
import { link } from './link.svelte.ts';
import { tab } from './tab.svelte.ts';

const EVERY_MS = 30_000;
const LONGEST_MS = 300_000;
/** Waits for a pause in writing. */
const SETTLE_MS = 2000;

export class Syncing {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private wait = EVERY_MS;
	private round: Promise<void> | null = null;
	private again = false;

	/** `stored` runs after anything that sync may have written to the library. */
	constructor(
		private sync: WebSync,
		private stored: () => void,
		/** Stores the library at once. It says who is signed in, and the key is stored apart from it. */
		private save: () => Promise<void>
	) {
		document.addEventListener('visibilitychange', () => {
			if (document.visibilityState === 'visible') this.now();
		});
		addEventListener('online', () => this.now());
		void this.enter();
	}

	/** Signs in with the link that opened this page, if one did. */
	private async enter(): Promise<void> {
		if (link.problem) {
			toasts.show(`That link didn’t work. ${link.problem}`, { kind: 'error', sticky: true });
		} else if (link.own && link.asked) {
			try {
				const { email } = link.asked;
				await this.follow(link.own);
				toasts.show(`You are signed in as ${email}.`);
			} catch (e) {
				const { message } = JSON.parse(String(e)) as { message: string };
				toasts.show(`That link didn’t work. ${message}`, { kind: 'error', sticky: true });
			}
			link.own = null;
		}
		this.now();
	}

	/** Uses the code of the link in the mail that this browser asked for. */
	private async follow(code: string): Promise<void> {
		const { email, secret } = link.asked!;
		await this.sync.follow_link(email, code, secret);
		link.asked = null;
		await this.save();
	}

	/** Syncs once the person pauses. */
	soon(): void {
		this.plan(SETTLE_MS);
	}

	private now(): void {
		this.plan(0);
	}

	private plan(ms: number): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.run(), ms);
	}

	private async run(): Promise<void> {
		if (tab.elsewhere) return;
		if (this.round) {
			this.again = true;
			return;
		}
		const signedIn = (JSON.parse(this.sync.status()) as { email: string | null }).email;
		if (!signedIn) return;
		this.round = this.sync.round().then((fine) => {
			this.wait = fine ? EVERY_MS : Math.min(this.wait * 2, LONGEST_MS);
			this.stored();
		});
		await this.round;
		this.round = null;
		// Out of sight, a phone's battery matters more. Coming back starts a round.
		if (this.again) this.soon();
		else if (document.visibilityState === 'visible') this.plan(this.wait);
		this.again = false;
	}

	/** Lets a round that has begun come to its end, because another tab goes on from there. */
	async stop(): Promise<void> {
		clearTimeout(this.timer);
		await this.round;
	}

	file(hash: string): Promise<Uint8Array<ArrayBuffer>> {
		return this.sync.file(hash);
	}

	async answer(name: string, args: Record<string, string>): Promise<Response> {
		switch (name) {
			case 'status':
				return new Response(this.sync.status());
			case 'send_mail': {
				const email = args.email!.trim();
				const secret = JSON.parse(await this.sync.send_mail(email, `${location.origin}/`)) as string;
				link.asked = { email, secret };
				break;
			}
			case 'sign_in': {
				const email = args.email!.trim();
				// Someone may paste the whole link, or the code that the link showed.
				const code = /[?&]code=([^&#]+)/.exec(args.code!)?.[1] ?? args.code!.trim();
				if (!/^\d{4,10}$/.test(code) && link.asked?.email === email) await this.follow(code);
				else await this.sync.sign_in(email, code);
				link.asked = null;
				await this.save();
				this.now();
				break;
			}
			case 'sign_out':
				await this.sync.sign_out();
				await this.save();
				break;
			case 'nudge':
				this.now();
				break;
			case 'watch':
				return new Response(this.events());
		}
		return Response.json(null);
	}

	/** Everything sync has to tell, one JSON object per line. */
	private events(): ReadableStream<Uint8Array> {
		const encoder = new TextEncoder();
		return new ReadableStream({
			pull: async (out) => {
				const event = await this.sync.event();
				if (event === undefined) out.close();
				else out.enqueue(encoder.encode(`${event}\n`));
			}
		});
	}
}
