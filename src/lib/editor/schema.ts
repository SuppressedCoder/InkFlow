import { getSchema, type Extensions } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { yXmlFragmentToProseMirrorRootNode } from '@tiptap/y-tiptap';
import type { XmlFragment } from 'yjs';
import { tableNodes } from './table.ts';
import { Equations, typesetBlocks } from './equations.ts';
import { TabKey } from './tab.ts';

/** What a text box can hold. Undo is off here because the whole page shares one history. */
export const textExtensions: Extensions = [
	StarterKit.configure({
		undoRedo: false,
		trailingNode: false,
		dropcursor: false,
		gapcursor: false,
		link: { openOnClick: false, protocols: ['http', 'https', 'mailto'], defaultProtocol: 'https' }
	}),
	...tableNodes,
	Equations,
	TabKey
];

export const textSchema = getSchema(textExtensions);
const serializer = DOMSerializer.fromSchema(textSchema);

export const textHtml = (body: XmlFragment) =>
	serializer.serializeFragment(yXmlFragmentToProseMirrorRootNode(body, textSchema).content);

/** Fills `host` with the finished text. Much lighter than keeping an editor open. */
export function renderText(body: XmlFragment, host: HTMLElement): void {
	host.replaceChildren(textHtml(body));
	typesetBlocks(host);
	for (const block of host.querySelectorAll('p:empty')) block.append(document.createElement('br'));
}
