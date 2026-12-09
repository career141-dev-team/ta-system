"use node";
/**
 * A file of the old library for the Master Sheet screens (9 Dec 2026): a one-hour signed
 * R2 link to a CV or an original sheet, so the browser reads it straight from R2 (as the
 * CV popup does since 3 Dec). Only keys under sharepoint/CVUploads/ORIGINAL/ that are in
 * pastFiles, and only for someone on the desk (ui/masterSheet:fileFor checks both).
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { action } from "../_generated/server";
import { api } from "../_generated/api";
import { getS3Client } from "../storage/r2";

const fileForRef = makeFunctionReference<"query", { key: string }, { ok: true; name: string } | { ok: false; message: string }>("ui/masterSheet:fileFor");

export const link = action({
  args: { key: v.string(), download: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<{ ok: true; url: string; name: string } | { ok: false; message: string }> => {
    const me = (await ctx.runQuery(api.ui.me.whoAmI, {})) as { ok: boolean; message?: string };
    if (!me.ok) return { ok: false, message: me.message ?? "Sign in to continue." };
    const f = await ctx.runQuery(fileForRef, { key: args.key });
    if (!f.ok) return f;
    const bucket = process.env.R2_BUCKET_NAME;
    if (!bucket || !process.env.R2_ENDPOINT) return { ok: false, message: "File storage is not set up on this server." };
    try {
      const url = await getSignedUrl(
        getS3Client(),
        new GetObjectCommand({
          Bucket: bucket,
          Key: args.key,
          ...(args.download ? { ResponseContentDisposition: `attachment; filename="${f.name.replace(/["\r\n]/g, "")}"` } : {}),
        }),
        { expiresIn: 3600 },
      );
      return { ok: true, url, name: f.name };
    } catch {
      return { ok: false, message: "Could not open the file. Try again." };
    }
  },
});
