/** The database half of pastWork/linkLibrary (16 Dec 2026): one library CV onto the person it belongs to. */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { nameFits } from "../lib/libraryLink";

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const one = internalMutation({
  args: {
    key: v.string(), sha256: v.string(), name: v.string(), size: v.number(), year: v.string(),
    emails: v.array(v.string()), phones: v.array(v.string()), text: v.string(), dryRun: v.boolean(),
  },
  handler: async (ctx, a) => {
    if ((await ctx.db.query("cvUploads").withIndex("by_fileHash", (q) => q.eq("fileHash", a.sha256)).take(5)).some((u) => !!u.candidateId)) return "done" as const;
    if (!a.emails.length && !a.phones.length) return "noContact" as const;

    const usable = (c: Doc<"candidates">) => !c.mergedInto && !c.isDuplicateOf;
    const holdersOf = async (index: "by_email" | "by_phoneClean", field: string, values: string[]) => {
      const found = new Map<string, Doc<"candidates">>();
      for (const value of values)
        for (const c of await ctx.db.query("candidates").withIndex(index, (q: any) => q.eq(field, value)).take(5)) if (usable(c)) found.set(c._id, c);
      return [...found.values()];
    };
    // Each contact counts only when one person holds it (lib/sameCandidate).
    const picks = new Map<string, Doc<"candidates">>();
    let held = false;
    let shared = false;
    const lists = [
      ...await Promise.all(a.emails.map((e) => holdersOf("by_email", "email", [e]))),
      ...await Promise.all(a.phones.map((p) => holdersOf("by_phoneClean", "phoneClean", [p, `0${p}`, `94${p}`]))),
    ];
    for (const list of lists) {
      if (list.length) held = true;
      if (list.length > 1) shared = true;
      if (list.length === 1 && nameFits(list[0].fullName, a.name, a.text)) picks.set(list[0]._id, list[0]);
    }
    if (picks.size > 1) return "twoPeople" as const;
    const [person] = picks.values();
    if (!person) return held ? (shared ? "shared" as const : "nameDiffers" as const) : "notHeld" as const;
    if (a.dryRun) return "linked" as const;

    // History only: their own CV, card and vector stay (lib/libraryCv: a library CV never replaces).
    const ext = (a.name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
    await ctx.db.insert("cvUploads", {
      fileName: a.name, fileSize: a.size, fileType: MIME[ext] ?? "application/octet-stream", fileHash: a.sha256,
      s3Key: a.key, storageProvider: "r2", source: "sharepoint-library", uploadedBy: "sharepoint-library",
      status: "processed", processingStage: "completed", completedAt: Date.now(),
      libraryYear: Number(a.year) || 0, candidateId: person._id,
    });
    return "linked" as const;
  },
});

