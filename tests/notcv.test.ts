// lib/notCv: an agreement or a job description saved as a CV is found; a real CV is not.
import assert from "node:assert/strict";
import { notCvKind } from "../convex/lib/notCv";

const agreement = `AGREE AS FOLLOWS
1) RESPONSE TIME
1.1 Career141 will respond to the Client's human resources requirements within seven (7) days.
2.6 Upon receiving the profiles/resumes the Client has to keep Career141 updated.
The Client has to pay the full fee detailed in the item 4.1.`;
assert.equal(notCvKind(agreement), "agreement");

const jd = `Job Description - Finance Manager
We are looking for a qualified accountant. The ideal candidate will have 5 years.
Send your CV to jobs@example.com`;
assert.equal(notCvKind(jd), "jobDescription");

const cv = `KAMAL PERERA
Senior Accountant, ABC Holdings (2019 - present)
Prepared the service agreement register and client invoices.
Responsibilities: month-end close, payroll.
Referees: Mr. S. Silva`;
assert.equal(notCvKind(cv), null, "a CV that mentions an agreement once is a CV");
assert.equal(notCvKind(""), null);
assert.equal(notCvKind(null), null);
console.log("notcv ok");
