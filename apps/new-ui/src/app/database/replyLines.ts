/**
 * An answer as a chat shows it (owner 30 Nov 2026: whole paragraphs, people listed inside the text,
 * "how will a user read this"): the first line is the answer, the rest are short points. A long
 * paragraph is cut into its sentences, and a " - Name - ..." run inside a sentence into points.
 */
export function replyLines(text: string): { head: string; rest: string[] } {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).flatMap((l) => l.split(/\s+-\s+(?=[A-Z])/));
  const [first = "", ...more] = lines;
  const sentences = first.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()) ?? [first];
  const head = first.length > 140 && sentences.length > 1 ? sentences[0] : first;
  const rest = [...(head === first ? [] : sentences.slice(1)), ...more].map((l) => l.replace(/^[-•*]\s*/, "")).filter(Boolean);
  return { head, rest };
}
