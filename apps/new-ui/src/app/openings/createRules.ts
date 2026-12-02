// A new opening on real data (D9, 20 Nov 2026; ta-system #39) - the pure half.
// The New opening sheet reads a brief into its own words (data.ts Read); the old
// TA System's form wants a client id, the TAs' ids, its own nationality and gender
// words and work locations with ids. This turns one into the other. No imports:
// `node createRules.check.ts`.

export type Person = { id: string; name: string };
export type Brief = {
  role: string; client: string; locations: { city: string; people: number; lat?: number; lng?: number; km?: number }[]; team: string[];
  musts: string; hiringFor: string; gender: string; autoFollowUp: boolean;
  /** Where the job is; unset = Sri Lanka. */
  country?: string;
  /** How many people when no city is set (a job abroad never has one). */
  headcount?: number;
  /** Confidential search: the client is not named to candidates (isConfidential). */
  confidential?: boolean;
  nice?: string; salary?: string; extra?: { label: string; value: string }[];
};

export const HOME = "Sri Lanka";
/** Every country, home first (1 Dec 2026: the old form's 13 were not enough). */
export const COUNTRIES = [
  HOME,
  ..."Afghanistan|Albania|Algeria|Andorra|Angola|Antigua and Barbuda|Argentina|Armenia|Australia|Austria|Azerbaijan|Bahamas|Bahrain|Bangladesh|Barbados|Belarus|Belgium|Belize|Benin|Bhutan|Bolivia|Bosnia and Herzegovina|Botswana|Brazil|Brunei|Bulgaria|Burkina Faso|Burundi|Cabo Verde|Cambodia|Cameroon|Canada|Central African Republic|Chad|Chile|China|Colombia|Comoros|Congo (Brazzaville)|Congo (DR)|Costa Rica|Croatia|Cuba|Cyprus|Czechia|Denmark|Djibouti|Dominica|Dominican Republic|Ecuador|Egypt|El Salvador|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|Fiji|Finland|France|Gabon|Gambia|Georgia|Germany|Ghana|Greece|Grenada|Guatemala|Guinea|Guinea-Bissau|Guyana|Haiti|Honduras|Hong Kong|Hungary|Iceland|India|Indonesia|Iran|Iraq|Ireland|Israel|Italy|Ivory Coast|Jamaica|Japan|Jordan|Kazakhstan|Kenya|Kiribati|Kosovo|Kuwait|Kyrgyzstan|Laos|Latvia|Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|Luxembourg|Macau|Madagascar|Malawi|Malaysia|Maldives|Mali|Malta|Marshall Islands|Mauritania|Mauritius|Mexico|Micronesia|Moldova|Monaco|Mongolia|Montenegro|Morocco|Mozambique|Myanmar|Namibia|Nauru|Nepal|Netherlands|New Zealand|Nicaragua|Niger|Nigeria|North Korea|North Macedonia|Norway|Oman|Pakistan|Palau|Palestine|Panama|Papua New Guinea|Paraguay|Peru|Philippines|Poland|Portugal|Qatar|Romania|Russia|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Marino|Sao Tome and Principe|Saudi Arabia|Senegal|Serbia|Seychelles|Sierra Leone|Singapore|Slovakia|Slovenia|Solomon Islands|Somalia|South Africa|South Korea|South Sudan|Spain|Sudan|Suriname|Sweden|Switzerland|Syria|Taiwan|Tajikistan|Tanzania|Thailand|Timor-Leste|Togo|Tonga|Trinidad and Tobago|Tunisia|Turkey|Turkmenistan|Tuvalu|Uganda|Ukraine|United Arab Emirates|United Kingdom|United States|Uruguay|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vietnam|Yemen|Zambia|Zimbabwe".split("|"),
];
/** The listed country the typed words are, whatever the case; null while still typing. */
export const countryOf = (typed: string) => COUNTRIES.find((c) => same(c, typed)) ?? null;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The client by its name; null = a new client (added first, if the person may). */
export const clientOf = (name: string, clients: Person[]) => clients.find((c) => same(c.name, name)) ?? null;

/** A team chip ("Hasini" or "Hasini Fernando") to the TA it names; unknown names are left out. */
export function teamIds(team: string[], tas: Person[]): string[] {
  const ids = team.map((t) => (tas.find((p) => same(p.name, t)) ?? tas.find((p) => same(p.name.split(/\s+/)[0], t)))?.id);
  return [...new Set(ids.filter((x): x is string => !!x))];
}

/** The old form's fields for createOpeningInline. */
export function createFields(r: Brief, brief: string, clientId: string, tas: Person[]) {
  // The old form asks the nationality: "local" is its own word for a local hire and
  // empty leaves it open. An expat hire needs the country of the passport, which the
  // brief does not give: it is said in the notes, and set on the opening in AURA.
  // Nice-to-haves, the salary and the opening's own details (28 Nov 2026) have no column in the
  // old form: they go into the notes as plain lines, where the JD writer and every TA read them.
  const own = (r.extra ?? []).filter((e) => e.label.trim() && e.value.trim()).map((e) => `${e.label.trim()}: ${e.value.trim()}`);
  const country = r.country || HOME;
  // One row per place (the save refuses two): the same city twice adds its people up.
  const places: Brief["locations"] = [];
  // Abroad no city is asked (1 Dec 2026): one row, the country, holds the number of people.
  const total = r.locations.reduce((n, l) => n + l.people, 0) || r.headcount || 1;
  for (const l of country === HOME ? r.locations : [{ city: country, people: total }]) {
    const had = places.find((p) => same(p.city, l.city));
    if (had) had.people += l.people;
    else places.push({ ...l });
  }
  const notes = [
    brief.trim(),
    r.musts.trim() && `Must have: ${r.musts.trim()}`,
    r.nice?.trim() && `Nice to have: ${r.nice.trim()}`,
    r.salary?.trim() && `Salary / package: ${r.salary.trim()}`,
    own.join("\n"),
    r.hiringFor === "Expat" && "Hiring an expat - set the nationality.",
  ]
    .filter(Boolean).join("\n\n");
  return {
    clientId,
    title: r.role.trim(),
    notes: notes.slice(0, 20000),
    country,
    hiringFor: r.hiringFor === "Local" ? "local" : "",
    targetGender: r.gender === "Female" || r.gender === "Male" ? r.gender : "",
    ...(r.autoFollowUp ? { autoFollowUp: "on" } : {}),
    ...(r.confidential ? { isConfidential: "on" } : {}),
    ...(places.length
      ? {
          workLocations: JSON.stringify(
            places.map((l, i) => ({
              id: `loc-${i + 1}`,
              name: l.city.trim(),
              vacancies: l.people,
              // The place on the map and the distance around it (29 Nov 2026), when found.
              ...(l.lat !== undefined && l.lng !== undefined ? { lat: l.lat, lng: l.lng, ...(l.km ? { radiusKm: l.km } : {}) } : {}),
            })),
          ),
        }
      : {}),
    assignedTaIds: teamIds(r.team, tas),
  };
}
