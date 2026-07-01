// src/services/SuggestionService.ts
import { nanoid } from 'nanoid';

import type {
	Suggestion,
	SuggestionRaw,
	SuggestionType,
} from '../types/suggestions';

// Inline marker format (mirrors the comment system, distinct `@@@` sigil):
//   `<@@@ suggestion id: ID, type: insert, user: U, time: T @@@>`WRAPPED`</@@@ suggestion id: ID @@@>`
// Backticks fence the tags so they never reach the compiler (stripped by cleanText).
const OPEN_TAG_REGEX =
	/<@@@(?:\s|%)*suggestion(?:\s|%)*id:(?:\s|%)*(\w[\w-]*)/g;
const OPEN_TAG_CLOSE = '@@@>';

const calculateLineNumber = (content: string, position: number): number =>
	content.substring(0, position).split('\n').length;

class SuggestionService {
	parseSuggestions(editorContent: string): Suggestion[] {
		const parsed: Suggestion[] = [];
		let searchStart = 0;

		while (searchStart < editorContent.length) {
			OPEN_TAG_REGEX.lastIndex = searchStart;
			const openMatch = OPEN_TAG_REGEX.exec(editorContent);
			if (!openMatch) break;

			const openTagStart = openMatch.index;
			const id = openMatch[1];

			const backtickBefore =
				openTagStart > 0 && editorContent[openTagStart - 1] === '`';

			const openTagEnd = editorContent.indexOf(OPEN_TAG_CLOSE, openTagStart);
			if (openTagEnd === -1) {
				searchStart = openMatch.index + 1;
				continue;
			}

			const backtickAfter =
				openTagEnd + 4 < editorContent.length &&
				editorContent[openTagEnd + 4] === '`';

			const openTagContent = editorContent
				.substring(openTagStart, openTagEnd + 4)
				.replace(/\n\s*%\s*/g, ' ');

			const closeTagRegex = new RegExp(
				`<\\/@@@(?:\\s|%)*suggestion(?:\\s|%)*id:(?:\\s|%)*${id}(?:\\s|%)*@@@>`,
				'g',
			);
			closeTagRegex.lastIndex = openTagEnd + 4;
			const closeMatch = closeTagRegex.exec(editorContent);
			if (!closeMatch) {
				searchStart = openTagEnd + 4;
				continue;
			}

			const closeTagStart = closeMatch.index;
			const closeTagEnd = closeTagStart + closeMatch[0].length;

			const typeMatch = openTagContent.match(/type:\s*(insert|delete)/);
			const userMatch = openTagContent.match(/user:\s*([^,]+?)(?=\s*,)/);
			const timeMatch = openTagContent.match(/time:\s*(\d+)/);

			const type: SuggestionType =
				typeMatch && typeMatch[1] === 'delete' ? 'delete' : 'insert';
			const user = userMatch ? userMatch[1].trim() : 'Anonymous';
			const timestamp = timeMatch ? Number.parseInt(timeMatch[1]) : Date.now();

			const contentStart = openTagEnd + 4 + (backtickAfter ? 1 : 0);
			const contentEnd =
				closeTagStart -
				(backtickBefore && editorContent[closeTagStart - 1] === '`' ? 1 : 0);
			const content = editorContent.substring(contentStart, contentEnd);

			const actualOpenTagStart = backtickBefore ? openTagStart - 1 : openTagStart;
			const actualOpenTagEnd = backtickAfter ? openTagEnd + 5 : openTagEnd + 4;
			const actualCloseTagStart =
				backtickBefore && editorContent[closeTagStart - 1] === '`'
					? closeTagStart - 1
					: closeTagStart;
			const actualCloseTagEnd =
				backtickAfter &&
				closeTagEnd < editorContent.length &&
				editorContent[closeTagEnd] === '`'
					? closeTagEnd + 1
					: closeTagEnd;

			parsed.push({
				id,
				type,
				user,
				timestamp,
				content,
				startPosition: actualOpenTagStart,
				endPosition: actualCloseTagEnd,
				openTagStart: actualOpenTagStart,
				openTagEnd: actualOpenTagEnd,
				closeTagStart: actualCloseTagStart,
				closeTagEnd: actualCloseTagEnd,
				line: calculateLineNumber(editorContent, actualOpenTagStart),
			});

			searchStart = openTagEnd + 4;
		}

		return parsed;
	}

	// Build the open/close tags for a suggestion. The wrapped text is supplied by
	// the caller (either the selected text, for a deletion, or new text, for an
	// insertion), so this returns only the tags.
	createTags(type: SuggestionType, username: string): SuggestionRaw {
		const id = nanoid();
		const timestamp = Date.now();
		const openTag = `\`<@@@ suggestion id: ${id}, type: ${type}, user: ${username}, time: ${timestamp} @@@>\``;
		const closeTag = `\`</@@@ suggestion id: ${id} @@@>\``;
		return { openTag, closeTag, suggestionId: id, type };
	}

	// Physically resolve a single suggestion in the full document text.
	//   accept insert -> keep wrapped text, drop tags
	//   reject insert -> drop wrapped text and tags
	//   accept delete -> drop wrapped text and tags
	//   reject delete -> keep wrapped text, drop tags
	applyResolution(
		content: string,
		suggestionId: string,
		action: 'accept' | 'reject',
	): string {
		const suggestion = this.parseSuggestions(content).find(
			(s) => s.id === suggestionId,
		);
		if (
			!suggestion ||
			suggestion.openTagStart === undefined ||
			suggestion.openTagEnd === undefined ||
			suggestion.closeTagStart === undefined ||
			suggestion.closeTagEnd === undefined
		) {
			return content;
		}

		const keepText =
			(suggestion.type === 'insert' && action === 'accept') ||
			(suggestion.type === 'delete' && action === 'reject');

		const inner = keepText
			? content.substring(suggestion.openTagEnd, suggestion.closeTagStart)
			: '';

		return (
			content.substring(0, suggestion.openTagStart) +
			inner +
			content.substring(suggestion.closeTagEnd)
		);
	}
}

export const suggestionService = new SuggestionService();
