// One rule for "is this the same advert?" on the LinkedIn Job tab (11 Dec 2026).

/** Two post titles for the same job: the same words in any order, one holding all of the
 *  other's words (a client name in front), or one cut short of the other. */
export function nearTitle(a: string, b: string): boolean {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(and|the|of|for|a|an)\b/g, " ").replace(/\s+/g, " ").trim();
  const [na, nb] = [norm(a), norm(b)];
  if (!na || !nb) return false;
  if (na === nb) return true;
  const [ta, tb] = [new Set(na.split(" ")), new Set(nb.split(" "))];
  const within = (x: Set<string>, y: Set<string>) => x.size >= 2 && [...x].every((w) => y.has(w));
  if (within(ta, tb) || within(tb, ta)) return true;
  const [short, long] = na.length < nb.length ? [na, nb] : [nb, na];
  return short.length >= 12 && long.startsWith(short);
}
