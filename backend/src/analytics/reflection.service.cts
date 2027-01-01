import { Injectable } from '@nestjs/common';
import type { Entry, Quote, Reflection, Term } from '../../../shared/reviews';

const stop = new Set(('the and are was were have has had with that this those these from for but would could should ' +
  'our their not did does too can where how why what when which into about some more than then there they ' +
  'information report reports missing need needed unsure uncertain unclear know unknown without still').split(' '));
const uncertainty = /\b(?:unsure|unclear|uncertain|unknown|undecided|doubt(?:ed)?|not (?:sure|certain|clear)|(?:do|did)(?: not|n['’]t) know|could(?: not|n['’]t) (?:verify|confirm))\b/i;
const gap = /\b(?:missing|unavailable|not (?:provided|given|available|reported|included)|no (?:data|details|information|confirmation|evidence)|lack(?:ed|ing)?|without|need(?:ed)? (?:more|details|information|confirmation))\b/i;

function words(text: string) {
  return (text.toLowerCase().match(/[\p{L}\p{M}]{3,}/gu) ?? []).filter(w => !stop.has(w));
}

function terms(lines: Quote[]): Term[] {
  const counts = new Map<string, Term>();
  for (const { text, decisionId } of lines) {
    for (const term of words(text)) {
      const item = counts.get(term) ?? { term, count: 0, decisionIds: [] };
      item.count++;
      if (!item.decisionIds.includes(decisionId)) item.decisionIds.push(decisionId);
      counts.set(term, item);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.term.localeCompare(b.term, 'en'));
}

@Injectable()
export class ReflectionService {
  analyze(entries: Pick<Entry, 'id' | 'rationale'>[]): Reflection {
    const sources = entries.flatMap(e => e.rationale?.trim() ? [{ decisionId: e.id, text: e.rationale.trim() }] : []);
    const empty = { summary: [], uncertainties: [], keywords: [], gaps: [], questions: [] };
    if (!sources.length) return { ...empty, method: 'empty' };
    try {
      return this.extract(sources);
    } catch {
      return { ...empty, method: 'fallback', summary: sources.slice(0, 3).map(s => ({
        decisionId: s.decisionId, text: Array.from(s.text).slice(0, 300).join(''),
      })), questions: ['Which parts of these reflections would you like to revisit?'] };
    }
  }

  extract(sources: Quote[]): Reflection {
    const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
    const lines = sources.flatMap(s => [...segmenter.segment(s.text)].map(({ segment }) =>
      ({ decisionId: s.decisionId, text: segment.trim() }))).filter(line => line.text);
    const keywords = terms(lines);
    const frequencies = new Map(keywords.map(t => [t.term, t.count]));
    const ranked = lines.map((line, index) => {
      const tokens = words(line.text);
      const sum = [...new Set(tokens)].reduce((n, word) => n + (frequencies.get(word) ?? 0), 0);
      return { line, index, score: sum / Math.sqrt(Math.max(1, tokens.length)) };
    }).sort((a, b) => b.score - a.score || a.index - b.index);
    const seen = new Set<string>();
    const summary = ranked.filter(({ line }) => {
      if (seen.has(line.text)) return false;
      seen.add(line.text);
      return true;
    }).slice(0, 3).sort((a, b) => a.index - b.index).map(r => r.line);
    const uncertainties = lines.filter(l => uncertainty.test(l.text) && !/\b(?:not|never) (?:unsure|uncertain|unclear)\b/i.test(l.text));
    const gaps = terms(lines.filter(l => gap.test(l.text) && !/\b(?:not|nothing) missing\b/i.test(l.text)))
      .filter(t => t.decisionIds.length >= 2).slice(0, 5);
    const questions = ['What information was available when you wrote these reflections?'];
    if (uncertainties.length) questions.push('How did you describe uncertainty at the time?');
    if (gaps.length) questions.push('Which information gaps appeared in more than one reflection?');
    return { method: 'extractive', summary, uncertainties: uncertainties.slice(0, 8),
      keywords: keywords.slice(0, 8), gaps, questions };
  }
}
