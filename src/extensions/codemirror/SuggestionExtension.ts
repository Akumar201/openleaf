// src/extensions/codemirror/SuggestionExtension.ts
// Renders track-changes markers as CodeMirror decorations: proposed insertions are
// underlined, proposed deletions are struck through, and the marker tags themselves are
// hidden. Mirrors the structure of CommentExtension.ts.
import { Prec, RangeSet, StateEffect, StateField } from '@codemirror/state';
import {
	Decoration,
	EditorView,
	type Tooltip,
	WidgetType,
	keymap,
	showTooltip,
} from '@codemirror/view';

import { suggestionService } from '../../services/SuggestionService';
import type { SuggestionType } from '../../types/suggestions';

export const addSuggestion = StateEffect.define<{
	id: string;
	type: SuggestionType;
	positions: {
		openTag: { start: number; end: number };
		content: { start: number; end: number };
		closeTag: { start: number; end: number };
	};
}>();

export const clearSuggestions = StateEffect.define<null>();

// Zero-width widget that hides a marker tag while keeping it in the document.
class HiddenTagWidget extends WidgetType {
	constructor(private id: string) {
		super();
	}
	eq(other: HiddenTagWidget): boolean {
		return this.id === other.id;
	}
	toDOM(): HTMLElement {
		const span = document.createElement('span');
		span.className = 'cm-suggestion-tag';
		span.dataset.suggestionId = this.id;
		return span;
	}
	get estimatedHeight() {
		return 0;
	}
	ignoreEvent() {
		return true;
	}
}

interface SuggestionRange {
	id: string;
	openStart: number;
	openEnd: number;
	closeStart: number;
	closeEnd: number;
}

// Keep tag spans atomic so the cursor treats each hidden marker as one unit.
const suggestionRanges = StateField.define<SuggestionRange[]>({
	create() {
		return [];
	},
	update(ranges, tr) {
		let next = ranges.map((r) => ({
			id: r.id,
			openStart: tr.changes.mapPos(r.openStart),
			openEnd: tr.changes.mapPos(r.openEnd),
			closeStart: tr.changes.mapPos(r.closeStart),
			closeEnd: tr.changes.mapPos(r.closeEnd),
		}));

		for (const effect of tr.effects) {
			if (effect.is(clearSuggestions)) {
				next = [];
				break;
			}
		}

		for (const effect of tr.effects) {
			if (!effect.is(addSuggestion)) continue;
			const { id, positions } = effect.value;
			next = next.filter((r) => r.id !== id);
			next.push({
				id,
				openStart: positions.openTag.start,
				openEnd: positions.openTag.end,
				closeStart: positions.closeTag.start,
				closeEnd: positions.closeTag.end,
			});
		}

		next.sort((a, b) => a.openStart - b.openStart);
		return next;
	},
});

const atomicSuggestionRanges = EditorView.atomicRanges.of((view) => {
	const ranges = view.state.field(suggestionRanges, false);
	if (!ranges?.length) return RangeSet.empty;

	const decos = ranges
		.flatMap((r) => [
			{ from: r.openStart, to: r.openEnd },
			{ from: r.closeStart, to: r.closeEnd },
		])
		.filter((r) => r.from < r.to)
		.sort((a, b) => a.from - b.from)
		.map((r) => Decoration.mark({}).range(r.from, r.to));

	return RangeSet.of(decos);
});

function getDecorationSuggestionId(decoration: Decoration): string | undefined {
	const spec = (decoration as unknown as { spec?: any }).spec;
	return spec?.attributes?.['data-suggestion-id'] ?? spec?.widget?.id;
}

const suggestionState = StateField.define<RangeSet<Decoration>>({
	create() {
		return RangeSet.empty;
	},
	update(value, tr) {
		value = value.map(tr.changes);

		for (const effect of tr.effects) {
			if (effect.is(clearSuggestions)) value = RangeSet.empty;
		}

		const decorations: Array<{ decoration: Decoration; from: number; to: number; priority: number }> = [];

		for (const effect of tr.effects) {
			if (!effect.is(addSuggestion)) continue;
			const { id, type, positions } = effect.value;

			value = value.update({
				filter: (_f, _t, decoration) => getDecorationSuggestionId(decoration) !== id,
			});

			// Hide the open/close tags.
			decorations.push({
				decoration: Decoration.replace({ widget: new HiddenTagWidget(id), inclusive: false }),
				from: positions.openTag.start,
				to: positions.openTag.end,
				priority: 1000 + positions.openTag.start,
			});
			decorations.push({
				decoration: Decoration.replace({ widget: new HiddenTagWidget(id), inclusive: false }),
				from: positions.closeTag.start,
				to: positions.closeTag.end,
				priority: 1000 + positions.closeTag.start,
			});

			// Style the wrapped text: underline (insert) or strikethrough (delete).
			if (positions.content.start < positions.content.end) {
				decorations.push({
					decoration: Decoration.mark({
						class: type === 'delete' ? 'cm-suggestion-delete' : 'cm-suggestion-insert',
						attributes: { 'data-suggestion-id': id, 'data-suggestion-type': type },
					}),
					from: positions.content.start,
					to: positions.content.end,
					priority: 500 + positions.content.start,
				});
			}
		}

		if (!decorations.length) return value;

		decorations.sort((a, b) => a.from - b.from || b.priority - a.priority);
		return value.update({
			add: decorations.map((d) => d.decoration.range(d.from, d.to)),
		});
	},
	provide: (field) => EditorView.decorations.from(field),
});

// Push parsed suggestions into the editor as decoration effects.
export function processSuggestions(
	view: EditorView,
	suggestions: Array<{
		id: string;
		type: SuggestionType;
		openTagStart?: number;
		openTagEnd?: number;
		closeTagStart?: number;
		closeTagEnd?: number;
	}>,
): void {
	if (!view || !Array.isArray(suggestions)) return;

	if (suggestions.length === 0) {
		const current = view.state.field(suggestionState, false);
		if (current && current.size > 0) {
			view.dispatch({ effects: [clearSuggestions.of(null)] });
		}
		return;
	}

	try {
		const effects: StateEffect<unknown>[] = [clearSuggestions.of(null)];
		const docLength = view.state.doc.length;

		for (const s of suggestions) {
			if (
				s.openTagStart === undefined ||
				s.openTagEnd === undefined ||
				s.closeTagStart === undefined ||
				s.closeTagEnd === undefined
			) {
				continue;
			}
			if (
				s.openTagStart < 0 ||
				s.closeTagEnd > docLength ||
				s.openTagStart >= s.openTagEnd ||
				s.closeTagStart >= s.closeTagEnd ||
				s.openTagEnd > s.closeTagStart
			) {
				continue;
			}

			effects.push(
				addSuggestion.of({
					id: s.id,
					type: s.type,
					positions: {
						openTag: { start: s.openTagStart, end: s.openTagEnd },
						content: { start: s.openTagEnd, end: s.closeTagStart },
						closeTag: { start: s.closeTagStart, end: s.closeTagEnd },
					},
				}),
			);
		}

		if (effects.length > 1) view.dispatch({ effects });
	} catch (error) {
		console.error('Error dispatching suggestion effects:', error);
	}
}

// --- Interactive commands: create + accept/reject ---------------------------

// Wrap the current selection as a proposed insertion (underline) or deletion
// (strikethrough). Selecting text you just wrote and marking it "insert" proposes
// adding it; marking existing text "delete" proposes removing it.
export function suggestSelection(
	view: EditorView,
	type: SuggestionType,
	username: string,
): boolean {
	const sel = view.state.selection.main;
	if (sel.from === sel.to) return false;

	const { openTag, closeTag } = suggestionService.createTags(type, username);
	view.dispatch({
		changes: [
			{ from: sel.from, insert: openTag },
			{ from: sel.to, insert: closeTag },
		],
		selection: { anchor: sel.from + openTag.length },
	});
	return true;
}

// Physically resolve one suggestion: splice its marker span, keeping or dropping
// the wrapped text per accept/reject semantics.
function resolveSuggestion(
	view: EditorView,
	id: string,
	action: 'accept' | 'reject',
): void {
	const content = view.state.doc.toString();
	const s = suggestionService.parseSuggestions(content).find((x) => x.id === id);
	if (
		!s ||
		s.openTagStart === undefined ||
		s.openTagEnd === undefined ||
		s.closeTagStart === undefined ||
		s.closeTagEnd === undefined
	) {
		return;
	}

	const keepText =
		(s.type === 'insert' && action === 'accept') ||
		(s.type === 'delete' && action === 'reject');
	const inner = keepText
		? content.substring(s.openTagEnd, s.closeTagStart)
		: '';

	view.dispatch({
		changes: { from: s.openTagStart, to: s.closeTagEnd, insert: inner },
		effects: setResolveTooltip.of(null),
	});
}

// --- Click-to-resolve tooltip -----------------------------------------------

const setResolveTooltip = StateEffect.define<Tooltip | null>();

const resolveTooltipField = StateField.define<Tooltip | null>({
	create() {
		return null;
	},
	update(value, tr) {
		if (tr.docChanged) value = null;
		for (const effect of tr.effects) {
			if (effect.is(setResolveTooltip)) value = effect.value;
		}
		return value;
	},
	provide: (field) => showTooltip.from(field),
});

function buildTooltip(pos: number, id: string, type: SuggestionType): Tooltip {
	return {
		pos,
		above: true,
		create: (view) => {
			const dom = document.createElement('div');
			dom.className = 'cm-suggestion-tooltip';

			const label = document.createElement('span');
			label.className = 'cm-suggestion-tooltip-label';
			label.textContent = type === 'insert' ? 'Suggested addition' : 'Suggested deletion';
			dom.appendChild(label);

			const accept = document.createElement('button');
			accept.className = 'cm-suggestion-accept';
			accept.textContent = '✓ Accept';
			accept.onmousedown = (e) => {
				e.preventDefault();
				resolveSuggestion(view, id, 'accept');
			};
			dom.appendChild(accept);

			const reject = document.createElement('button');
			reject.className = 'cm-suggestion-reject';
			reject.textContent = '✗ Reject';
			reject.onmousedown = (e) => {
				e.preventDefault();
				resolveSuggestion(view, id, 'reject');
			};
			dom.appendChild(reject);

			return { dom };
		},
	};
}

const suggestionClickHandler = EditorView.domEventHandlers({
	mousedown(event, view) {
		const target = event.target as HTMLElement;
		const el = target.closest(
			'.cm-suggestion-insert, .cm-suggestion-delete',
		) as HTMLElement | null;
		if (!el) return false;

		const id = el.getAttribute('data-suggestion-id');
		const type = el.getAttribute('data-suggestion-type') as SuggestionType | null;
		if (!id || !type) return false;

		const pos = view.posAtDOM(el);
		view.dispatch({ effects: setResolveTooltip.of(buildTooltip(pos, id, type)) });
		return false;
	},
});

// Factory assembling the full suggestion extension. Interactive pieces (keymap,
// click-to-resolve) are omitted in view-only mode.
export function createSuggestionExtension(options: {
	getUsername?: () => string;
	isViewOnly?: boolean;
}) {
	const base = [suggestionRanges, suggestionState, atomicSuggestionRanges];
	if (options.isViewOnly) return base;

	const getUsername = options.getUsername ?? (() => 'You');

	const suggestionKeymap = Prec.high(
		keymap.of([
			{
				key: 'Mod-Shift-d',
				run: (view) => suggestSelection(view, 'delete', getUsername()),
			},
			{
				key: 'Mod-Shift-i',
				run: (view) => suggestSelection(view, 'insert', getUsername()),
			},
		]),
	);

	return [...base, resolveTooltipField, suggestionClickHandler, suggestionKeymap];
}
