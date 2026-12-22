import DOMPurify from 'dompurify';
import katex from 'katex';
import { Marked, type Tokens } from 'marked';

/** An answer in pieces: formatted text, and diagrams that need a frame of their own. */
export type Part = { kind: 'html'; html: string } | { kind: 'diagram'; svg: string | null };

const math = (tex: string, displayMode: boolean) =>
	katex.renderToString(tex, { displayMode, throwOnError: false, output: 'html' });

const escape = (text: string) =>
	text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * `cite` names the thing an id points to, or returns null for ids that no longer exist.
 * `plain` keeps math as source and leaves citations out, for text that goes onto a page.
 */
function parser(cite: (id: string) => string | null, plain: boolean): Marked {
	return new Marked({
		gfm: true,
		extensions: [
			{
				name: 'mathBlock',
				level: 'block',
				start: (src) => src.match(/\$\$|\\\[/)?.index,
				tokenizer(src) {
					const found = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])(?:\n|$)/.exec(src);
					if (!found) return undefined;
					return { type: 'mathBlock', raw: found[0], tex: (found[1] ?? found[2])!.trim() };
				},
				renderer: ({ tex }) =>
					plain ? `<p>$$${escape(tex)}$$</p>` : `<div class="math">${math(tex, true)}</div>`
			},
			{
				name: 'mathInline',
				level: 'inline',
				start: (src) => src.match(/\$|\\\(/)?.index,
				tokenizer(src) {
					// A dollar sign next to a space or a digit is money, not math.
					const found =
						/^\$\$([^\n]+?)\$\$/.exec(src) ??
						/^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(src) ??
						/^\\\((.+?)\\\)/.exec(src);
					return found ? { type: 'mathInline', raw: found[0], tex: found[1]!.trim() } : undefined;
				},
				renderer: ({ tex }) => (plain ? `$${escape(tex)}$` : math(tex, false))
			},
			{
				name: 'cite',
				level: 'inline',
				start: (src) => src.indexOf('[['),
				tokenizer(src) {
					const found = /^\[\[([\w-]{1,16})\]\]/.exec(src);
					return found ? { type: 'cite', raw: found[0], id: found[1]! } : undefined;
				},
				renderer({ id }) {
					const name = plain ? null : cite(id);
					return name ? `<button class="cite" data-cite="${id}">${escape(name)}</button>` : '';
				}
			}
		]
	});
}

const clean = (html: string) =>
	DOMPurify.sanitize(html, {
		FORBID_TAGS: ['img', 'picture', 'video', 'audio', 'style', 'form', 'input', 'iframe'],
		FORBID_ATTR: ['id', 'name']
	});

export function renderAnswer(
	text: string,
	cite: (id: string) => string | null,
	plain = false
): Part[] {
	const marked = parser(cite, plain);
	const parts: Part[] = [];
	const tokens = marked.lexer(text);
	let run: typeof tokens = Object.assign([], { links: tokens.links });
	const flush = () => {
		const html = clean(marked.parser(run));
		if (html.trim()) parts.push({ kind: 'html', html });
		run = Object.assign([], { links: tokens.links });
	};
	for (const token of tokens) {
		if (token.type === 'code' && /^(svg|xml|html)?$/.test((token as Tokens.Code).lang ?? '')) {
			const code = (token as Tokens.Code).text.trim();
			if (code.startsWith('<svg')) {
				flush();
				// Still being written, unless the closing tag is there.
				parts.push({ kind: 'diagram', svg: code.endsWith('</svg>') ? frameDiagram(code) : null });
				continue;
			}
		}
		run.push(token);
	}
	flush();
	return parts;
}

/**
 * Makes a drawing from an answer safe to keep and easy to see in both themes: it gets a
 * white background and loses anything that could run or load something.
 */
export function frameDiagram(source: string): string | null {
	const doc = new DOMParser().parseFromString(
		source.includes('xmlns=')
			? source
			: source.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'),
		'image/svg+xml'
	);
	const svg = doc.documentElement;
	if (svg.nodeName !== 'svg' || doc.querySelector('parsererror')) return null;
	for (const bad of svg.querySelectorAll('script, foreignObject, image, iframe, a')) bad.remove();
	for (const element of [svg, ...svg.querySelectorAll('*')]) {
		for (const { name } of [...element.attributes]) if (/^on/i.test(name)) element.removeAttribute(name);
	}
	const box = svg.getAttribute('viewBox')?.split(/[\s,]+/).map(Number) ?? [];
	const [x = 0, y = 0] = box;
	const w = box[2] || parseFloat(svg.getAttribute('width') ?? '') || 640;
	const h = box[3] || parseFloat(svg.getAttribute('height') ?? '') || 400;
	svg.setAttribute('viewBox', `${x} ${y} ${w} ${h}`);
	svg.setAttribute('width', String(w));
	svg.setAttribute('height', String(h));
	const paper = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
	for (const [key, value] of Object.entries({ x, y, width: w, height: h, fill: '#fff' })) {
		paper.setAttribute(key, String(value));
	}
	svg.prepend(paper);
	return new XMLSerializer().serializeToString(svg);
}
