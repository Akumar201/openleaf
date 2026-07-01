// src/types/suggestions.ts
// Track-changes ("suggestions") — inline-marker model mirroring the comment system.
// A suggestion proposes either INSERTING new text or DELETING existing text.
// Markers live inline in the Yjs text (so they replicate/merge for free) and are
// resolved out of the source before compilation by resolveSuggestions().

export type SuggestionType = 'insert' | 'delete';

// How pending suggestions are collapsed into clean source.
//  - 'accepted-only'         : the current committed state — pending inserts are
//                              excluded, pending deletes are kept (not yet removed).
//                              Default for compilation.
//  - 'preview-all-accepted'  : "what it looks like if I accept everything" —
//                              pending inserts included, pending deletes removed.
export type ResolutionPolicy = 'accepted-only' | 'preview-all-accepted';

export interface Suggestion {
	id: string;
	type: SuggestionType;
	user: string;
	timestamp: number;
	// The wrapped text: proposed new text (insert) or text proposed for removal (delete).
	content: string;
	// Full span of the whole marker (open tag .. close tag), incl. optional backticks.
	startPosition: number;
	endPosition: number;
	openTagStart?: number;
	openTagEnd?: number;
	closeTagStart?: number;
	closeTagEnd?: number;
	line?: number;
}

export interface SuggestionRaw {
	openTag: string;
	closeTag: string;
	suggestionId: string;
	type: SuggestionType;
}

export interface SuggestionContextType {
	suggestions: Suggestion[];
	updateSuggestions: (editorContent: string) => void;
	// Suggest mode: when on, edits are proposed as tracked changes.
	suggestMode: boolean;
	toggleSuggestMode: () => void;
	showSuggestions: boolean;
	toggleSuggestions: () => void;
	// Create suggestions.
	suggestDeletion: () => void; // wrap current selection as a proposed deletion
	suggestInsertion: (text: string) => void; // insert text as a proposed insertion
	suggestReplacement: (text: string) => void; // delete selection + insert replacement
	// Resolve suggestions.
	acceptSuggestion: (suggestionId: string) => void;
	rejectSuggestion: (suggestionId: string) => void;
	acceptAll: () => void;
	rejectAll: () => void;
	parseSuggestions: (editorContent: string) => Suggestion[];
	getSuggestionAtPosition: (position: number) => Suggestion | null;
}
