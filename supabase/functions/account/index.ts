// Account deletion. The caller must be signed in and send { action: "delete", confirm: "DELETE" }.
// Removes the user's files from every bucket (uploads live under "<user id>/"), then deletes the auth user;
// profiles cascade from auth.users, and every user-owned table cascades from profiles.
import { authenticate, serviceClient } from "../_shared/auth.ts";
import { fail, json, preflight } from "../_shared/cors.ts";

const BUCKETS = ["avatars", "post-media", "progress-photos", "food-photos"];

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;
  if (req.method !== "POST") return fail(req, 405, "method", "Use POST.");
  const auth = await authenticate(req);
  if (!auth) return fail(req, 401, "unauthorized", "Sign in again.");
  const body = await req.json().catch(() => ({}));
  if (body?.action !== "delete" || body?.confirm !== "DELETE") return fail(req, 400, "confirm", 'Type DELETE to confirm.');

  const admin = serviceClient();
  const uid = auth.user.id;
  let removed = 0;
  for (const bucket of BUCKETS) {
    for (;;) {
      const { data, error } = await admin.storage.from(bucket).list(uid, { limit: 100 });
      if (error || !data?.length) break;
      const paths = data.map((f) => `${uid}/${f.name}`);
      const { error: removeError } = await admin.storage.from(bucket).remove(paths);
      if (removeError) return fail(req, 500, "storage", `Couldn't remove files: ${removeError.message}`);
      removed += paths.length;
      if (data.length < 100) break;
    }
  }
  const { error } = await admin.auth.admin.deleteUser(uid);
  if (error) return fail(req, 500, "delete", `Couldn't delete the account: ${error.message}`);
  return json(req, { deleted: true, files_removed: removed });
});
