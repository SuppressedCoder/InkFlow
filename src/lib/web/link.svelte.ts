/** Where this browser keeps who asked for a sign-in mail, and the secret its link needs. */
const ASKED = 'inkflow.asked';
/** The link in a mail works for an hour. */
const LASTS_MS = 3_600_000;
type Asked = { email: string; secret: string };

/** What the link from a sign-in mail brought to the web app's address. */
class Link {
	/** A code to type where the mail was asked for, because it wasn't here. */
	code = $state<string | null>(null);
	/** A code that signs this browser in. */
	own: string | null = null;
	problem: string | null = null;

	/** Reads and cleans the address. This must run before the router looks at it. */
	read(): void {
		const query = new URLSearchParams(location.search);
		const hash = new URLSearchParams(location.hash.slice(1));
		const code = query.get('code');
		if (this.asked) this.own = code;
		else this.code = code;
		this.problem = query.get('error_description') ?? hash.get('error_description');
		if (code || this.problem) history.replaceState(null, '', '/');
	}

	get asked(): Asked | null {
		const asked = JSON.parse(localStorage.getItem(ASKED) ?? 'null') as (Asked & { at: number }) | null;
		return asked && Date.now() - asked.at < LASTS_MS ? asked : null;
	}

	set asked(who: Asked | null) {
		if (who) localStorage.setItem(ASKED, JSON.stringify({ ...who, at: Date.now() }));
		else localStorage.removeItem(ASKED);
	}
}

export const link = new Link();
