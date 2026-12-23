import type { Unit } from './canvas/units.ts';
import { call } from './ipc.ts';

/** Preferences, stored by the core and read once at startup. */
interface Values {
	theme: 'system' | 'light' | 'dark';
	/** Lets a finger draw. Off by default, so a finger pans and a resting palm does nothing. */
	'ink.touch': boolean;
	/** Turns a rough shape into a clean one when the pen rests at its end. */
	'ink.snap': boolean;
	/** Lets points snap to the anchors of other drawings. */
	'ink.anchors': boolean;
	'ink.pens': PenPreset[] | null;
	'ui.rail': boolean;
	'ui.railWidth': number;
	/** Ids of notebooks and section groups folded shut in the rail. */
	'ui.folded': string[];
	'ui.claudeWidth': number;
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
}

export type Template = 'blank' | 'lined' | 'grid' | 'dotted';

export interface PenPreset {
	tool: 'pen' | 'pencil' | 'highlighter';
	color: string;
	width: number;
}

const DEFAULTS: Values = {
	theme: 'system',
	'ink.touch': false,
	'ink.snap': true,
	'ink.anchors': true,
	'ink.pens': null,
	'ui.rail': true,
	'ui.railWidth': 264,
	'ui.folded': [],
	'ui.claudeWidth': 380,
	'ui.unit': 'px',
	'ai.on': true,
	'ai.cap': 5,
	'text.math': true,
	'practice.exam': '',
	'page.last': null,
	'page.template': 'blank'
};

class Settings {
	private values = $state<Values>({ ...DEFAULTS });
	private systemDark = $state(false);

	constructor() {
		const query = matchMedia('(prefers-color-scheme: dark)');
		this.systemDark = query.matches;
		query.addEventListener('change', (e) => {
			this.systemDark = e.matches;
			this.showTheme();
		});
	}

	async load(): Promise<void> {
		const stored = await call('settings_load', {});
		for (const key of Object.keys(DEFAULTS) as (keyof Values)[]) {
			if (key in stored) Object.assign(this.values, { [key]: stored[key] });
		}
		this.showTheme();
	}

	get<K extends keyof Values>(key: K): Values[K] {
		return this.values[key];
	}

	set<K extends keyof Values>(key: K, value: Values[K]): void {
		this.values[key] = value;
		if (key === 'theme') this.showTheme();
		void call('setting_set', { key, value: $state.snapshot(value) }).catch(() => {
			// The choice still applies until InkFlow closes.
		});
	}

	get dark(): boolean {
		const theme = this.values.theme;
		return theme === 'dark' || (theme === 'system' && this.systemDark);
	}

	private showTheme(): void {
		document.documentElement.dataset.theme = this.dark ? 'dark' : 'light';
	}
}

export const settings = new Settings();
