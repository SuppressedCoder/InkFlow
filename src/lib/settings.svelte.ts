import type { PaperSize } from './canvas/paper.ts';
import type { Unit } from './canvas/units.ts';
import { call } from './ipc.ts';
import type { BarPlace } from './ui/bar-place.ts';

/** Preferences, stored by the core and read once at startup. */
interface Values {
	theme: 'system' | 'light' | 'dark';
	/**
	 * Lets a finger draw. `auto` does where there is no pen or mouse, such as on a phone.
	 * Otherwise a finger moves the page and a resting palm does nothing.
	 */
	'ink.touch': boolean | 'auto';
	/** Whether a pen has ever touched this device. */
	'ink.penSeen': boolean;
	/** Turns a rough shape into a clean one when the pen rests at its end. */
	'ink.snap': boolean;
	/** How far ahead of the pen the line is drawn: 0 for not at all, 1 for as far as usual. See `guessAhead`. */
	'ink.ahead': number;
	/** Lets points snap to the anchors of other drawings. */
	'ink.anchors': boolean;
	'ink.pens': PenPreset[] | null;
	'ui.rail': boolean;
	'ui.railWidth': number;
	/** Ids of notebooks and section groups folded shut in the rail. */
	'ui.folded': string[];
	'ui.claudeWidth': number;
	/** Where the toolbar was moved to, or `null` while it lies along the top of the window. */
	'ui.toolbar': BarPlace | null;
	/** What sizes on the page are shown in. */
	'ui.unit': Unit;
	/** Shows everything that uses Claude. */
	'ai.on': boolean;
	/** Most dollars to spend on Claude in a month, or `none`. */
	'ai.cap': number | 'none';
	/** Turns math into LaTeX as it is typed. */
	'text.math': boolean;
	/** The exam that practice questions were last made for. */
	'practice.exam': string;
	'page.last': string | null;
	'page.template': Template;
	/** How new pages are laid out, or `null` for an infinite canvas. */
	'page.size': PaperSize | null;
}

export type Template = 'blank' | 'lined' | 'grid' | 'dotted';

export interface PenPreset {
	tool: 'pen' | 'pencil' | 'highlighter';
	color: string;
	width: number;
}

const DEFAULTS: Values = {
	theme: 'system',
	'ink.touch': 'auto',
	'ink.penSeen': false,
	'ink.snap': true,
	'ink.ahead': 1,
	'ink.anchors': true,
	'ink.pens': null,
	'ui.rail': true,
	'ui.railWidth': 264,
	'ui.folded': [],
	'ui.claudeWidth': 380,
	'ui.toolbar': null,
	'ui.unit': 'px',
	'ai.on': true,
	'ai.cap': 5,
	'text.math': true,
	'practice.exam': '',
	'page.last': null,
	'page.template': 'blank',
	'page.size': null
};

class Settings {
	private values = $state<Values>({ ...DEFAULTS });
	private systemDark = $state(false);
	/** Whether something finer than a finger is there, such as a mouse. */
	private pointed = $state(true);
	/** Whether the screen can be touched, even if a mouse or touchpad is there too. */
	private touchable = $state(false);

	constructor() {
		const query = matchMedia('(prefers-color-scheme: dark)');
		this.systemDark = query.matches;
		query.addEventListener('change', (e) => {
			this.systemDark = e.matches;
			this.showTheme();
		});
		const fine = matchMedia('(any-pointer: fine)');
		this.pointed = fine.matches;
		fine.addEventListener('change', (e) => (this.pointed = e.matches));
		const coarse = matchMedia('(any-pointer: coarse)');
		this.touchable = coarse.matches;
		this.showSize();
		coarse.addEventListener('change', (e) => {
			this.touchable = e.matches;
			this.showSize();
		});
	}

	async load(): Promise<void> {
		const stored = await call('settings_load', {});
		for (const key of Object.keys(DEFAULTS) as (keyof Values)[]) {
			if (key in stored) Object.assign(this.values, { [key]: stored[key] });
		}
		this.showTheme();
		this.showSize();
	}

	get<K extends keyof Values>(key: K): Values[K] {
		return this.values[key];
	}

	set<K extends keyof Values>(key: K, value: Values[K]): void {
		this.values[key] = value;
		if (key === 'theme') this.showTheme();
		if (key === 'ink.penSeen') this.showSize();
		void call('setting_set', { key, value: $state.snapshot(value) }).catch(() => {
			// The choice still applies until InkFlow closes.
		});
	}

	get dark(): boolean {
		const theme = this.values.theme;
		return theme === 'dark' || (theme === 'system' && this.systemDark);
	}

	/** Whether a finger draws with the tool in hand. */
	get fingerDraws(): boolean {
		const choice = this.values['ink.touch'];
		return choice === 'auto' ? !this.values['ink.penSeen'] && !this.pointed : choice;
	}

	/** Whether buttons should be large enough for a pen or a finger. */
	get largeButtons(): boolean {
		return this.touchable || this.values['ink.penSeen'];
	}

	/** Whether fingers are all there is to point with, as on a phone. */
	get touchOnly(): boolean {
		return !this.pointed;
	}

	/** Styles ask for `[data-large]`, as `pointer: coarse` is not true of a tablet with its keyboard on. */
	private showSize(): void {
		document.documentElement.toggleAttribute('data-large', this.largeButtons);
	}

	private showTheme(): void {
		const root = document.documentElement;
		root.dataset.theme = root.style.colorScheme = this.dark ? 'dark' : 'light';
		try {
			// For app.html, which has no time to ask the core. Without a choice it asks the system.
			const { theme } = this.values;
			if (theme === 'system') localStorage.removeItem('theme');
			else localStorage.setItem('theme', theme);
		} catch {
			// Where nothing can be kept, InkFlow starts in the theme of the system.
		}
	}
}

export const settings = new Settings();
