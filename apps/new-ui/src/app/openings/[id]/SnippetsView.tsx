"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
// The card's six faces, as the old Snippets offered them (owner, 14 Nov: "install
// properly"). Poppins 700 for the bold line - the layout loads 300 to 600. They come
// with this view's own download, not the first one.
import "@fontsource/poppins/300.css";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/700.css";
import "@fontsource/outfit/300.css";
import "@fontsource/outfit/400.css";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/700.css";
import "@fontsource/montserrat/300.css";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/500.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/jost/300.css";
import "@fontsource/jost/400.css";
import "@fontsource/jost/500.css";
import "@fontsource/jost/700.css";
import "@fontsource/quicksand/300.css";
import "@fontsource/quicksand/400.css";
import "@fontsource/quicksand/500.css";
import "@fontsource/quicksand/700.css";
import "@fontsource/figtree/300.css";
import "@fontsource/figtree/400.css";
import "@fontsource/figtree/500.css";
import "@fontsource/figtree/700.css";
import { CAN_SOURCE } from "@/lib/user";
import { useMe } from "@/lib/role";
import { useJdApproved } from "./jdState";
import { BackButton } from "./PipelineBoard";
import Toast from "./Toast";
import { useOpeningView } from "./view";
import { door, jobFromAddress, useDoorMutation, useLive } from "@/lib/backend";
import { refineSnippet, useSnippet, type SnipFields } from "./snippetLive";
import MicButton from "../../MicButton";
import { has, mark, plain, replace } from "./snippetMarks";
import { BIGGER, COLOURS, FONTS, LEVELS, SMALLER, type Patch, type Snip } from "./snippetCard";
import type { CardApi } from "./SnippetCanvas";

// The editor (Fabric) draws only in the browser.
const SnippetCanvas = dynamic(() => import("./SnippetCanvas"), { ssr: false });

// The Snippets view (Figma 713:1721): the role as a 1080 x 1080 social card, edited in
// place on the card (SnippetCanvas), with the buttons to download it as a PNG or copy its
// LinkedIn caption, and AURA's chat under them to ask for changes in words. Signed out the
// role is the design's sample; with the backend it is the opening's own, and the contact is
// the signed-in person's. As in the old Snippets tab (openings skill §10) the card is made
// only from an approved JD and only by someone with a sourcing seat.
/** A new title across both lines, split the way the old system does (src/lib/snippet.ts splitTitle):
 *  "A / B / C" -> lead "A / B", main "C"; up to two words -> main only; else the last two words are the main line. */
function titleLines(title: string): { line1: string; line2: string } {
  const t = title.trim();
  const parts = t.split("/").map((p) => p.trim()).filter(Boolean);
  let lead = "";
  let main = t;
  if (parts.length > 1) {
    lead = parts.slice(0, -1).join(" / ");
    main = parts[parts.length - 1];
  } else {
    const words = t.split(/\s+/);
    if (words.length > 2) {
      const cut = words.length - 2;
      lead = words.slice(0, cut).join(" ");
      main = words.slice(cut).join(" ");
    }
  }
  return { line1: lead.slice(0, 60), line2: main.toUpperCase().slice(0, 40) };
}

/** The level read off the title, the old system's levelFromTitle. */
function levelOf(title: string) {
  const t = title.toLowerCase();
  if (/\b(chief|cxo|c-suite|cfo|ceo|coo|chro|cso|cto)\b/.test(t)) return 4;
  if (/\b(director|head of|group head|general manager|gm)\b/.test(t)) return 3;
  if (/\b(manager|lead)\b/.test(t)) return 2;
  if (/\b(intern|trainee|junior|assistant)\b/.test(t)) return 0;
  return 1;
}
// The heading in the three versions "Make it punchier with AURA" cycles through; the first is the role as posted.
const VERSIONS: [string, string][] = [
  ["Executive / Senior Executive", "ACQUISITION"],
  ["Lead finance.", "SHAPE THE NUMBERS"],
  ["Own the numbers.", "FINANCE EXECUTIVE"],
];
const ROLE = {
  sector: "Apparel",
  facts: [
    ["Location", "Seethawaka, Sri Lanka"],
    ["Company", "Apparel Manufacturing"],
    ["Package", "100K – 175K"],
    ["Gender", "Open"],
  ],
  bullets: [
    "Bachelor’s Degree in Finance, Accounting; a Master’s Degree or professional qualification (CA, CIMA, ACCA, CPA) is preferred.",
    "Minimum 10–12 years of progressive experience in finance, with at least 5 years in a senior leadership role.",
    "Proven experience managing procurement, accounts receivable, and finance operations.",
  ],
};

const START_LEVEL = levelOf(VERSIONS[0][0]);
const START: Snip = {
  level: START_LEVEL,
  colour: LEVELS[START_LEVEL].colour,
  font: "Poppins",
  ink: 0,
  line1: VERSIONS[0][0],
  line2: VERSIONS[0][1],
  sector: ROLE.sector,
  facts: ROLE.facts.map(([, v]) => v),
  bullets: ROLE.bullets,
  email: "",
  phone: "",
};

/** A real opening's card fields (R6) as the drawn card's parts. */
function snipOf(f: Omit<SnipFields, "email" | "mobile" | "jobTitle">, cur: Snip): Partial<Snip> {
  return {
    line1: (f.titleLead ?? "").slice(0, 60),
    line2: (f.titleMain ?? "").toUpperCase().slice(0, 40),
    sector: (f.industry || f.company || "").slice(0, 30),
    facts: [f.location, f.company || f.industry, f.package, f.gender || "Open"].map((x, i) => (x || cur.facts[i] || "").slice(0, 40)),
    bullets: f.bullets.length ? f.bullets.slice(0, 4) : cur.bullets,
  };
}

type Msg = { who: "you" | "aura"; text: string };
const HELP = "Tell me what to change, in your own words - for example “make lead and oversee bold”, “underline the package”, “change Apparel to Garments”, “add Fluent English”, “make it orange”, “use Montserrat” or “bigger text”.";
const FIRST = "Click a box on the card to move or resize it, and click again to type. Select words to change their size, colour or font. Or just tell me what to change - “make lead and oversee bold”, “change Apparel to Garments”, “make it orange”.";
const SUGGESTIONS = ["Make the title bold", "Underline the package", "Make it orange", "Bigger text"];

// The chat reads plain words, with no part picked first (owner, 10 Dec 2026: "no need to
// click and it comes like slash - directly it needs to understand"). Words on the card are
// found wherever they stand; a part can also be named ("the title", "the package").
// No model behind it: these rules answer, and say so when they cannot.
const FACT_NAMES = ["location", "company", "package", "gender"];
/** A part named in the words, or "" when the words name none. */
function partOf(words: string): string {
  const w = words.toLowerCase().replace(/^(the|my|this)\s+/, "").replace(/\s+(line|text|part|pill|band)$/, "").trim();
  if (/^(title|heading|headline|job title|role)$/.test(w)) return "title";
  if (/^(sector|industry)$/.test(w)) return "sector";
  if (/^(location|place|city)$/.test(w)) return "location";
  if (/^company$/.test(w)) return "company";
  if (/^(package|salary|pay)$/.test(w)) return "package";
  if (/^gender$/.test(w)) return "gender";
  if (/^(requirements?|points?|bullets?)$/.test(w)) return "requirements";
  if (/^(everything|all|all text|whole card|card)$/.test(w)) return "all";
  if (/^(email|e-?mail address)$/.test(w)) return "email";
  if (/^(phone|mobile|number|phone number)$/.test(w)) return "phone";
  return "";
}
/** Every text on the card (or one part's) run through fn. */
function eachText(s: Snip, fn: (t: string) => string, only = "all"): Partial<Snip> {
  const on = (k: string) => only === "all" || only === k;
  return {
    ...(on("title") ? { line1: fn(s.line1), line2: fn(s.line2) } : {}),
    ...(on("sector") ? { sector: fn(s.sector) } : {}),
    facts: s.facts.map((t, i) => (on(FACT_NAMES[i]) ? fn(t) : t)),
    ...(on("requirements") ? { bullets: s.bullets.map(fn) } : {}),
  };
}
const onCard = (s: Snip, phrase: string) => [s.line1, s.line2, s.sector, ...s.facts, ...s.bullets].some((t) => has(t, phrase));
const unquote = (t: string) => t.trim().replace(/^(?:the\s+)?(?:words?|text|phrase)\s+/i, "").replace(/^["“'‘]|["”'’]$/g, "").trim();

function ask(text: string, cur: Snip): { patch: Patch; reply: string } {
  const t = text.trim().replace(/[.!]+$/, "");
  const low = t.toLowerCase();

  // 1. Bold / underline words or a part, on or off.
  const style =
    /^(?:remove|take off|take away|undo|no)\s+(?:the\s+)?(bold|underline)\s+(?:from|on|of)\s+(.+)$/i.exec(t)?.slice(1).concat("off") ??
    /^(?:un-?(bold|underline))\s+(.+)$/i.exec(t)?.slice(1).concat("off") ??
    /^(?:make\s+)?(.+?)\s+(?:not|no longer|without)\s+(bold|underlined?)$/i.exec(t)?.slice(1).reverse().concat("off") ??
    /^(?:make\s+|put\s+)?(bold|underline)\s+(.+)$/i.exec(t)?.slice(1).concat("on") ??
    /^(?:make\s+|put\s+)?(.+?)\s+(?:needs?\s+(?:to\s+)?be\s+|should\s+be\s+|to\s+be\s+|be\s+|is\s+|in\s+|as\s+)?(bold|underlined?)$/i.exec(t)?.slice(1).reverse().concat("on");
  if (style) {
    const [kind, rawTarget, on] = style;
    const what = kind.toLowerCase().startsWith("u") ? "u" : "b";
    const name = what === "b" ? "bold" : "underlined";
    const target = unquote(rawTarget);
    if (/^(it|this|that|them)$/i.test(target)) return { patch: {}, reply: `Which words? For example “make ${plain(cur.line2).toLowerCase()} ${name}”, or select the words on the card and press ${what === "b" ? "B" : "U"}.` };
    const part = partOf(target);
    if (part && part !== "email" && part !== "phone") return { patch: eachText(cur, (x) => mark(x, what, on === "on"), part), reply: `Done — ${part === "all" ? "every text" : `the ${part}`} ${on === "on" ? `is ${name}` : `is not ${name} any more`}.` };
    if (!onCard(cur, target)) return { patch: {}, reply: `I could not find “${target}” on the card. Check the spelling, or click the text on the card and select it.` };
    return { patch: eachText(cur, (x) => mark(x, what, on === "on", target)), reply: `Done — “${target}” ${on === "on" ? `is ${name}` : `is not ${name} any more`}.` };
  }

  // 2. Points: add one, remove the first or last.
  const add = /^add\s*(?:a\s+point\s*)?[:\-]?\s+(.+)$/i.exec(t);
  if (add) return { patch: { bullets: [...cur.bullets, unquote(add[1]).slice(0, 160)] }, reply: "Done — added it to the requirements." };
  if (/remove\s+(the\s+)?last\s*(point|requirement|bullet|one)?$/.test(low)) return { patch: { bullets: cur.bullets.slice(0, -1) }, reply: "Done — the last point is gone." };
  if (/remove\s+(the\s+)?first\s*(point|requirement|bullet|one)?$/.test(low)) return { patch: { bullets: cur.bullets.slice(1) }, reply: "Done — the first point is gone." };

  // 3. New words: "change Apparel to Garments", "title to Senior Finance Manager".
  const swap =
    /^(?:change|replace|rename|swap|edit|set|update|make)\s+(.+?)\s+(?:to|with|into|as|by)\s+(.+)$/i.exec(t) ??
    /^(.+?)\s+(?:to|->|→)\s+(.+)$/i.exec(t);
  if (swap) {
    const from = unquote(swap[1]);
    const to = unquote(swap[2]);
    const part = partOf(from);
    if (part === "title") return { patch: titleLines(to), reply: "Done — the title is changed." };
    if (part === "sector") return { patch: { sector: to.slice(0, 30) }, reply: "Done — the sector is changed." };
    if (part === "requirements") return { patch: { bullets: to.split(/;|\n/).map((b) => b.trim().slice(0, 160)).filter(Boolean) }, reply: "Done — the requirements are changed." };
    if (part === "email" || part === "phone") return { patch: { [part]: to.slice(0, 40) }, reply: `Done — the ${part} is changed.` };
    if (FACT_NAMES.includes(part)) return { patch: { facts: cur.facts.map((x, i) => (FACT_NAMES[i] === part ? to.slice(0, 40) : x)) }, reply: `Done — the ${part} is changed.` };
    if (from && onCard(cur, from)) return { patch: eachText(cur, (x) => replace(x, from, to)), reply: `Done — “${from}” now reads “${to}”.` };
  }

  // 3b. Direct gender change ("change gender", "male only", "female", "any gender").
  if (/^(?:change|edit|update|set)\s+(?:the\s+)?gender$/i.test(t)) {
    return { patch: {}, reply: 'What should Gender say? For example "change gender to Male only", "Female", or "Any gender".' };
  }
  const directGender =
    /^(?:(?:change|set|update|make)\s+)?(?:the\s+)?gender(?:\s*(?::|is|as|to))?\s+(.+)$/i.exec(t) ??
    /^(?:(?:make\s+it|set\s+to)\s+)?(male(?:\s+only)?|female(?:\s+only)?|any(?:\s+gender)?|open|both|all\s+genders?)$/i.exec(t);
  if (directGender) {
    const val = unquote(directGender[1]).slice(0, 40);
    if (val) {
      return {
        patch: { facts: cur.facts.map((x, i) => (FACT_NAMES[i] === "gender" ? val : x)) },
        reply: `Done — the gender is changed to ${val}.`,
      };
    }
  }

  // 4. Take words off: "remove procurement".
  const cut = /^(?:remove|delete|drop|take out)\s+(.+)$/i.exec(t);
  if (cut && onCard(cur, unquote(cut[1]))) {
    const w = unquote(cut[1]);
    return { patch: { ...eachText(cur, (x) => replace(x, w, "")), bullets: cur.bullets.map((x) => replace(x, w, "")).filter((x) => plain(x)) }, reply: `Done — “${w}” is gone.` };
  }

  // 5. The whole card: level, colour, font, text size, title colour.
  const patch: Patch = {};
  const done: string[] = [];
  const did = (what: string, p: Patch) => {
    Object.assign(patch, p);
    done.push(what);
  };
  const lvl = low.match(/\b(junior|executive|mid|senior|c-?\s?level)\b/);
  if (lvl) {
    const level = LEVELS.findIndex((l) => l.short.toLowerCase().replace(/\W/g, "") === lvl[1].replace(/\W/g, ""));
    if (level >= 0) did(`the level to ${LEVELS[level].pill}`, { level, colour: LEVELS[level].colour });
  }
  COLOURS.forEach((c, colour) => {
    // "green title" is the title's colour, not the card's.
    if (c.words.some((w) => new RegExp(`\\b${w}\\b(?!\\s+(?:text|title|heading))`).test(low))) did(`the colour to ${c.name}`, { colour });
  });
  FONTS.forEach((font) => {
    if (low.includes(font.toLowerCase())) did(`the font to ${font}`, { font });
  });
  const size = low.match(/(?:size|text)\D{0,12}(\d{2}(?:\.\d)?)\b/);
  if (size) {
    const body = Math.min(40, Math.max(16, Number(size[1])));
    did(`the text size to ${body}`, { body });
  } else if (/\b(bigger|larger|increase|grow)\b/.test(low)) did("the text bigger", { body: BIGGER });
  else if (/\b(smaller|reduce|decrease|shrink)\b/.test(low)) did("the text smaller", { body: SMALLER });
  if (/white (text|title|heading)/.test(low)) did("the title white", { ink: 2 });
  else if (/(black|dark) (text|title|heading)/.test(low)) did("the title black", { ink: 0 });
  else if (/green (text|title|heading)/.test(low)) did("the title green", { ink: 1 });
  if (done.length) return { patch, reply: `Done — ${done.join(", ")}.` };
  if (swap) return { patch: {}, reply: `I could not find “${unquote(swap[1])}” on the card. Check the spelling, or click the text on the card and type over it.` };
  return { patch, reply: HELP };
}

// Sizes are the frame's px / 16 on the app's rem scale (a floor for small windows);
// colours, the type scale and the shadow are DESIGN.md's tokens.
const BTN =
  "flex items-center gap-2 whitespace-nowrap rounded-full py-[max(0.625rem,7px)] pl-[max(1.25rem,14px)] pr-[max(1.375rem,15px)] text-small font-medium transition-colors";
const GHOST = BTN + " border border-border-strong bg-surface text-ink hover:bg-surface-2";
const CAPTION = "text-caption font-medium text-ink-3";

const Icon = ({ d, className }: { d: string; className: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d={d} />
  </svg>
);

/** The Snippets view: the card, its controls, and the chat that changes it. */
export default function SnippetsView() {
  // The card is made from the approved JD: the opening's one flag (jdState).
  const sampleApproved = useJdApproved();
  // Signed in (R6, 21 Nov): the opening's own card from the TA System; the refine is real.
  const live = useLive();
  const job = live ? jobFromAddress() : null;
  const real = useSnippet(live, job, sampleApproved);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const JD_APPROVED = live ? !!(real?.ok && real.approved) : sampleApproved;
  const canSource = live ? !(real && !real.ok) : CAN_SOURCE;
  const me = useMe();
  // What the card starts as: the opening's words and the signed-in person's own contact
  // (placeholders only on the sample; signed in with no mobile on record, it is left off).
  const f = live && real?.ok ? real.fields : undefined;
  const level = f ? levelOf(f.jobTitle) : START_LEVEL;
  const seed: Snip = {
    ...START,
    ...(f ? { ...snipOf(f, START), level, colour: LEVELS[level].colour } : {}),
    email: f?.email || `${me.first.toLowerCase()}@career141.com`,
    phone: f?.mobile || (live ? "" : "+94 77 000 0000"),
  };
  // The card's words as they now are, told by the editor after every change.
  const [now, setNow] = useState<Snip | null>(null);
  const s = now ?? seed;
  const card = useRef<CardApi | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [version, setVersion] = useState(0);
  const [mobile, setMobile] = useState("");
  const { go } = useOpeningView();
  const [msgs, setMsgs] = useState<Msg[]>([{ who: "aura", text: FIRST }]);
  const [toast, setToast] = useState<{ key: number; bold?: string; rest: string; warn?: boolean } | null>(null);
  const toasts = useRef(0);
  const thread = useRef<HTMLDivElement>(null);

  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [msgs]);

  const say = (rest: string, bold?: string, warn?: boolean) => setToast({ key: ++toasts.current, bold, rest, warn });
  const GONE = "That box is no longer on the card. Press Undo, or “Put everything back on the design”.";
  const apply = (p: Patch) => card.current?.apply(p) ?? false;

  // "+ Add your mobile" (meeting 26 Nov 2026): it is saved once on your own record
  // (ui/me:setPhone) and every snippet has it.
  const savePhone = useDoorMutation(door.setPhone);
  /** Signed in, a mobile typed on the card or said in the chat is kept on your own record. */
  const keepPhone = async (phone: string) => {
    if (!live) return void apply({ phone });
    const r = ((await (savePhone({ phone }) as Promise<{ ok: boolean; message: string; phone?: string }>).catch(() => undefined)) ?? { ok: false, message: "Could not save it. Try again." });
    if (!r.ok) return say(r.message, undefined, true);
    apply({ phone: r.phone });
    say(r.message);
  };

  const caption = `${plain(s.line1)} ${plain(s.line2).toLowerCase()} — ${plain(s.sector)}, ${plain(s.facts[0])}. Package ${plain(s.facts[2])}. Apply: ${s.email}${s.phone ? ` · ${s.phone}` : ""}`;

  // Named after the title, as the old system does, and drawn only once the fonts are in.
  const name = `${[plain(s.line1), plain(s.line2)].join(" ").trim().replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "job"}-snippet.png`;
  const download = async () => {
    await document.fonts.ready;
    const href = card.current?.download();
    if (!href) return say("The picture could not be made.", undefined, true);
    Object.assign(document.createElement("a"), { href, download: name }).click();
    say(" downloaded", name);
  };

  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const fallbackCopy = (text: string) => {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    };
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(caption);
      else if (!fallbackCopy(caption)) throw new Error("blocked");
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      say(" copied for LinkedIn", "Caption");
    } catch {
      if (fallbackCopy(caption)) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
        say(" copied for LinkedIn", "Caption");
      } else {
        say("Copying was blocked by the browser.", undefined, true);
      }
    }
  };

  /** The real refine: every label polished, requirements made short (old /api/snippet/refine). */
  const polish = async (said?: string) => {
    const cur = card.current?.read();
    if (busy || !cur) return;
    setBusy(true);
    if (said) setMsgs((m) => [...m, { who: "you", text: said }]);
    const r = await refineSnippet({
      titleLead: plain(cur.line1), titleMain: plain(cur.line2), industry: plain(cur.sector), location: plain(cur.facts[0]), company: plain(cur.facts[1]), package: plain(cur.facts[2]),
      gender: plain(cur.facts[3]), bullets: cur.bullets.map(plain), level: LEVELS[cur.level].short,
    });
    setBusy(false);
    if (!r.ok) {
      setMsgs((m) => [...m, { who: "aura", text: r.message }]);
      return;
    }
    const polished = snipOf(r.data, cur);
    // The refine answers with four points at most; the TA's further points stay.
    apply({ ...polished, bullets: [...(polished.bullets ?? []), ...cur.bullets.slice(4)] });
    setMsgs((m) => [...m, { who: "aura", text: "Polished the wording - title, facts and requirements. Say what to change if any of it is not right." }]);
  };

  const send = (text: string) => {
    // Rewording in general goes to the real refine; colour, font, size and part edits stay instant.
    if (live && /\b(polish|refine|punch(y|ier)?|improve|reword|rewrite|better wording|fix (the )?(spelling|wording|typos?))\b/i.test(text)) return void polish(text);
    // "My mobile is +94 77 123 4567" (or "phone number to ...") goes on the card and,
    // signed in, on your own record for every snippet.
    const said = /\b(?:mobile|phone|number)\b[^\d+]*(\+?\d[\d\s()-]{7,}\d)/i.exec(text)?.[1];
    if (said) {
      setMsgs((m) => [...m, { who: "you", text }, { who: "aura", text: live ? "Saving your mobile to your record…" : `Mobile set to ${said}.` }]);
      void keepPhone(said.trim());
      return;
    }
    const cur = card.current?.read();
    if (!cur) return;
    const { patch, reply } = ask(text, cur);
    // A phone reworded through the chat is kept on your record too, once it passes the check.
    if (live && patch.phone) {
      void keepPhone(patch.phone);
      delete patch.phone;
    }
    const found = !Object.keys(patch).length || apply(patch);
    setMsgs((m) => [...m, { who: "you", text }, { who: "aura", text: found ? reply : GONE }]);
  };

  // Approved a moment ago: the card is being made - not "not approved".
  if (live && (!real || (sampleApproved && real.ok && !real.approved)))
    return (
      <div className="flex flex-1 flex-col px-[max(1.5rem,14px)] pt-[max(1.4rem,14px)] max-md:pt-11">
        <BackButton />
        <p className="m-auto text-body text-ink-3">Reading the opening…</p>
      </div>
    );
  if (!canSource || !JD_APPROVED)
    return (
      <div className="flex flex-1 flex-col px-[max(1.5rem,14px)] pt-[max(1.4rem,14px)] max-md:pt-11">
        <BackButton />
        <div className="m-auto flex flex-col items-center gap-3 text-center">
          <p className="text-body text-ink-2">
            {!canSource ? (real && !real.ok ? real.message : "Snippets are made by the TAs who source for this job.") : "The JD has not been approved yet. The card is made from it."}
          </p>
          {canSource && (
            <button type="button" onClick={() => go("jd")} className="text-small font-medium text-brand hover:underline">
              Write the JD
            </button>
          )}
        </div>
      </div>
    );

  // "Make it punchier" on the sample turns through the design's headings.
  const nextVersion = () => {
    const v = (version + 1) % VERSIONS.length;
    if (!apply({ line1: VERSIONS[v][0], line2: VERSIONS[v][1] })) return say(GONE, undefined, true);
    setVersion(v);
  };

  return (
    // The notch hangs into this box, so the top padding is the notch plus a gap and the foot
    // gets about the same gap; the card takes the height that is left (owner, 20 Nov 2026: it
    // touched the notch and left all the space below).
    <div className="relative flex min-h-0 flex-1 flex-col justify-center pb-[max(2.4rem,26px)] pt-[max(4.4375rem,52px)] short:pt-[max(3.6rem,52px)] pl-[max(7.1875rem,14px)] pr-[max(2.3rem,14px)] max-md:justify-start max-md:overflow-y-auto max-md:pt-11">
      <div className="absolute left-[max(1.5rem,14px)] top-[max(1.4rem,14px)] max-md:static max-md:mb-4">
        <BackButton />
      </div>

      {/* The row is as tall as the card (41.25rem), so the chat fills what is left under the
          controls and scrolls inside itself instead of growing with the messages. */}
      <div className="flex items-start gap-[max(3.75rem,14px)] md:h-full md:max-h-[41.25rem] max-md:flex-col max-md:gap-6">
        <div className="relative aspect-square w-full rounded-lg bg-surface md:h-full md:w-auto md:flex-none">
          <SnippetCanvas
            key={job ?? "sample"}
            apiRef={card}
            seed={seed}
            storageKey={`snippet:${job ?? "sample"}`}
            toolbar={toolbar}
            label={`Social card: ${plain(s.line1)} ${plain(s.line2)}, ${plain(s.sector)}`}
            onChange={setNow}
            onPhone={(phone) => void keepPhone(phone)}
            onStale={() => say("The job’s details changed since this card was saved. Press “Put everything back on the design” to take them.", undefined, true)}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-5 self-stretch md:max-w-[52.375rem] md:flex-1 md:overflow-y-auto md:pr-1">
          <button type="button" onClick={() => (live ? void polish() : nextVersion())} disabled={busy} className="flex items-center gap-2.5 rounded-md bg-violet-soft px-4 py-3 text-left transition-colors hover:bg-surface-3">
            <svg viewBox="0 0 24 24" fill="currentColor" className="size-[max(1rem,14px)] shrink-0 text-violet" aria-hidden="true">
              <path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
            </svg>
            <span className="text-small font-medium text-violet">{busy ? "AURA is polishing…" : "Make it punchier with AURA"}</span>
            <span className={CAPTION + " ml-auto"}>{version ? `Version ${version + 1} of ${VERSIONS.length}` : `${VERSIONS.length} versions`}</span>
          </button>

          {/* Level: sets the badge and the colour. */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className={CAPTION}>Level</span>
            <div role="radiogroup" aria-label="Level" className="flex flex-wrap gap-0.5 rounded-full bg-surface-2 p-1">
              {LEVELS.map((l, i) => (
                <button
                  key={l.pill}
                  type="button"
                  role="radio"
                  aria-checked={s.level === i}
                  onClick={() => apply({ level: i, colour: l.colour })}
                  className={
                    "flex items-center gap-1.5 rounded-full px-3 py-[0.4375rem] text-small font-medium " +
                    (s.level === i ? "bg-surface text-ink shadow-card" : "text-ink-3 hover:text-ink")
                  }
                >
                  <span aria-hidden="true" style={{ background: COLOURS[l.colour].hex }} className="size-2.5 rounded-full" />
                  {l.short}
                </button>
              ))}
            </div>
          </div>

          {/* Text and boxes: the editor draws its toolbar here. */}
          <div className="flex items-start gap-x-5">
            <span className={CAPTION + " pt-2"}>Text</span>
            <div ref={setToolbar} className="min-w-0 flex-1" />
          </div>

          {/* No mobile on record (signed in): ask for it once. */}
          {live && !s.phone && (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (mobile.trim()) void keepPhone(mobile.trim());
              }}
            >
              <input value={mobile} onChange={(e) => setMobile(e.target.value)} inputMode="tel" aria-label="Your mobile" placeholder="+94 77 123 4567" className="rounded-full border border-border-strong bg-surface px-3 py-1 text-small text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/30" />
              <button type="submit" className="rounded-full px-3 py-1 text-small font-medium text-brand-strong hover:bg-surface-2">
                + Add your mobile
              </button>
            </form>
          )}

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={download} className={BTN + " bg-brand text-white hover:bg-brand-strong"}>
              <Icon d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" className="size-[max(1rem,14px)]" />
              Download PNG
            </button>
            <button type="button" onClick={copy} className={GHOST}>
              <Icon d="M9 9h10v10H9zM5 15V5h10" className="size-[max(1rem,14px)]" />
              {copied ? "Copied" : "Copy caption for LinkedIn"}
            </button>
          </div>
          <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-caption text-ink-3">Square PNG, 1080 × 1080, for WhatsApp, Facebook and LinkedIn</p>
            <button
              type="button"
              onClick={() => {
                card.current?.reset();
                say("The card is back on the design. Undo brings your edits back.");
              }}
              className="text-caption font-medium text-brand hover:underline"
            >
              Put everything back on the design
            </button>
          </div>

          {/* The empty space under the controls: ask AURA to change the card in words. */}
          <div className="flex min-h-[max(20rem,240px)] flex-1 flex-col gap-3.5 rounded-lg bg-canvas px-5 pb-4 pt-[1.125rem] max-md:h-[28rem] max-md:flex-none">
            <div className="flex items-center gap-2.5">
              <Image src="/aura-mark.png" alt="" width={28} height={28} className="size-[max(1.75rem,22px)] shrink-0 rounded-full" />
              <p className="text-body font-medium text-ink">Change the snippet by chatting</p>
            </div>
            <div ref={thread} className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto [scrollbar-width:none]">
              {msgs.map((m, i) =>
                m.who === "you" ? (
                  <p key={i} className="max-w-[85%] self-end rounded-md bg-surface px-4 py-2.5 text-small text-ink">
                    {m.text}
                  </p>
                ) : (
                  <p key={i} className="max-w-[37.5rem] text-small text-ink-2">
                    {m.text}
                  </p>
                ),
              )}
              {msgs.length === 1 && (
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((q) => (
                    <button key={q} type="button" onClick={() => send(q)} className="rounded-full bg-surface px-3 py-1 text-caption font-medium text-ink-2 hover:text-ink">
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <form
              className="flex items-center gap-2.5 rounded-full bg-surface py-1.5 pl-4 pr-1.5 focus-within:ring-2 focus-within:ring-brand/30"
              onSubmit={(e) => {
                e.preventDefault();
                // No closing full stop (voice typing adds one): it would be printed on the card.
                const said = draft.trim().replace(/\.$/, "");
                if (said) send(said);
                setDraft("");
              }}
            >
              <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Ask for a change" placeholder="Ask for a change, e.g. make lead and oversee bold" className="min-w-0 flex-1 bg-transparent text-small text-ink outline-none placeholder:text-ink-3" />
              <MicButton value={draft} onChange={setDraft} />
              <button type="submit" aria-label="Send" className="flex size-[max(2.125rem,28px)] shrink-0 items-center justify-center rounded-full bg-brand text-white transition-colors hover:bg-brand-strong">
                <Icon d="M12 19V5M5 12l7-7 7 7" className="size-[max(0.9375rem,13px)]" />
              </button>
            </form>
          </div>
        </div>
      </div>
      {toast && <Toast key={toast.key} bold={toast.bold} rest={toast.rest} warn={toast.warn} />}
    </div>
  );
}

