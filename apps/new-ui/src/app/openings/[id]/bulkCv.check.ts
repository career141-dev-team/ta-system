import assert from "node:assert/strict";
import { buildMatchRows, matchFileToCandidate, MAX_BULK_CV, MAX_CV_BYTES, type BulkCandidate } from "./bulkCvMatch";

const mkFile = (name: string, size = 1024) => ({ name, size }) as File;

const candidates: BulkCandidate[] = [
  { id: "c1", name: "Kasun Perera", noCv: true },
  { id: "c2", name: "Nimali Silva", noCv: false },
];

// 1. First+last name in either order (case/space/_/- insensitive)
assert.equal(matchFileToCandidate("Kasun_Perera_CV.pdf", candidates, new Set()), "c1");
assert.equal(matchFileToCandidate("perera kasun.docx", candidates, new Set()), "c1");

// 2. Unrelated filename matches nobody
assert.equal(matchFileToCandidate("CV-final.pdf", candidates, new Set()), "");

// 3. Two files for one person -> second is unmatched
const dupRows = buildMatchRows([mkFile("Kasun_Perera_CV.pdf"), mkFile("perera kasun.docx")], candidates);
assert.equal(dupRows.length, 2);
assert.equal(dupRows[0].candidateId, "c1");
assert.equal(dupRows[1].candidateId, "");

// 4. .txt and >10 MB marked invalid
const badRows = buildMatchRows([mkFile("Kasun_Perera.txt"), mkFile("Nimali_Silva.pdf", MAX_CV_BYTES + 1)], candidates);
assert.equal(badRows[0].invalid, "PDF or Word only");
assert.equal(badRows[0].candidateId, "");
assert.equal(badRows[1].invalid, "Over 10 MB");
assert.equal(badRows[1].candidateId, "");

// 5. 31 files -> 30 kept
const many = Array.from({ length: 31 }, (_, i) => mkFile(`file_${i + 1}.pdf`));
const capped = buildMatchRows(many, candidates);
assert.equal(capped.length, MAX_BULK_CV);
assert.equal(capped.length, 30);

console.log("bulkCv ok");
