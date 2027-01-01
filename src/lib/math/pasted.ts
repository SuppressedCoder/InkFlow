/**
 * Copied equations as the LaTeX they were made from, which text boxes show as equations again. In web
 * pages, such as an answer of Claude, they are pieces of letters with the LaTeX hidden among them.
 */
export function keepMath(html: string): string {
	if (!/katex|<math/.test(html)) return html;
	const { body } = new DOMParser().parseFromString(html, 'text/html');
	for (const math of body.querySelectorAll('.equation, .katex-display, .katex, math')) {
		const source = math.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
		const tex = (source ?? (math.matches('.equation') ? math.ariaLabel : null))?.trim();
		// The pieces of an equation that was replaced are no longer part of the page.
		if (!tex || !math.isConnected) continue;
		const sign = math.matches('.display, .katex-display, [display="block"]') ? '$$' : '$';
		math.replaceWith(sign + tex + sign);
	}
	return body.innerHTML;
}
