import { Extension } from '@tiptap/core';

/**
 * Keeps Tab in the text, where the browser would move on to the title. In lists it indents and in
 * tables it goes to the next cell, which they see to themselves before this is asked.
 */
export const TabKey = Extension.create({
	name: 'tabKey',
	priority: 10,
	addKeyboardShortcuts() {
		const { editor } = this;
		return {
			Tab: () => {
				// The first item of a list can't go any deeper.
				if (!editor.isActive('listItem')) editor.view.dispatch(editor.state.tr.insertText('\t').scrollIntoView());
				return true;
			},
			'Shift-Tab': () => {
				const { empty, $from } = editor.state.selection;
				const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset, '', ' ');
				if (empty && before === '\t') editor.view.dispatch(editor.state.tr.delete($from.pos - 1, $from.pos));
				return true;
			}
		};
	}
});
