// src/utils/fileSuggestionUtils.ts
// Resolves inline track-changes markers into clean source. This is the accept/reject
// "resolver": every compile/export path funnels through cleanText(), which calls this,
// so producing a PDF automatically collapses pending suggestions per the policy.
import { suggestionService } from '../services/SuggestionService';
import type { ResolutionPolicy } from '../types/suggestions';

const SUGGESTION_DETECTION_REGEX =
	/<@@@(?:\s|%)*suggestion(?:\s|%)*id:/;

export function hasSuggestions(content: string): boolean {
	return SUGGESTION_DETECTION_REGEX.test(content);
}

// Collapse all suggestion markers into plain text.
//   insert + accepted-only        -> drop inner text (not committed yet)
//   insert + preview-all-accepted -> keep inner text
//   delete + accepted-only        -> keep inner text (not removed yet)
//   delete + preview-all-accepted -> drop inner text
// Marker tags themselves are always removed.
export function resolveSuggestions(
	text: string,
	policy: ResolutionPolicy = 'accepted-only',
): string {
	if (!hasSuggestions(text)) return text;

	const suggestions = suggestionService
		.parseSuggestions(text)
		.filter(
			(s) =>
				s.openTagStart !== undefined &&
				s.openTagEnd !== undefined &&
				s.closeTagStart !== undefined &&
				s.closeTagEnd !== undefined,
		)
		// Splice from the end so earlier offsets stay valid.
		.sort((a, b) => (b.openTagStart ?? 0) - (a.openTagStart ?? 0));

	let out = text;
	for (const s of suggestions) {
		const keepText =
			s.type === 'insert'
				? policy === 'preview-all-accepted'
				: policy === 'accepted-only';

		const inner = keepText
			? out.substring(s.openTagEnd!, s.closeTagStart!)
			: '';

		out =
			out.substring(0, s.openTagStart!) +
			inner +
			out.substring(s.closeTagEnd!);
	}

	return out;
}
