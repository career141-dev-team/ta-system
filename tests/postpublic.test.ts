// QA 11 Dec 2026: a Recruiter application routes by the PUBLIC link's job number too,
// so a post whose Recruiter link is missing (or holds the public link) gets its applicants.
import assert from "node:assert/strict";
import { routeShared } from "../convex/lib/postRouting";

const posts = [
  { id: "p1", openingId: "o1", title: "Finance Manager", status: "live", externalUrl: null, publicUrl: "https://www.linkedin.com/jobs/view/4123456789/" },
  { id: "p2", openingId: "o2", title: "Sales Executive", status: "live", externalUrl: "https://www.linkedin.com/talent/hire/555/discover/applicants", publicUrl: null },
];
const pick = routeShared({ subject: "New application: Finance Manager", body: "View job: https://www.linkedin.com/jobs/view/4123456789/" }, posts);
assert.equal(pick?.postId, "p1", "public link's job number routes the application");
assert.equal(pick?.confidence, "exact");
console.log("post public link: ok");
