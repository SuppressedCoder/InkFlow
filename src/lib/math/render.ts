import katex from 'katex';
import 'katex/dist/katex.min.css';

/** Typeset math as HTML. LaTeX that has a mistake in it is shown as it was typed. */
export function mathHtml(tex: string, display: boolean): string {
	return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: 'html' });
}

export function isLatex(tex: string): boolean {
	try {
		katex.renderToString(tex, { throwOnError: true, output: 'html' });
		return true;
	} catch {
		return false;
	}
}

export function mathElement(tex: string, display: boolean): HTMLElement {
	const element = document.createElement('span');
	element.className = display ? 'equation display' : 'equation';
	element.setAttribute('role', 'math');
	element.setAttribute('aria-label', tex);
	element.innerHTML = mathHtml(tex, display);
	return element;
}
