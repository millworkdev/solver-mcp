// Negative fixtures for the public-content scanner. Each case writes a
// synthetic tree, points the exact committed scanner at it as a child
// process, and asserts the intended verdict — proving the scanner rejects
// internal change/row/launch references and other forbidden classes while
// accepting legitimate public content, including a public support link.
//
// Run: node scripts/test-public-content.mjs

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scannerPath = resolve(dirname(fileURLToPath(import.meta.url)), "check-public-content.mjs");
const workDirectory = mkdtempSync(join(tmpdir(), "public-content-fixtures-"));
const failures = [];

let caseCount = 0;

function runCase(caseName, fileName, content, expectation, expectedFragment = "") {
  caseCount += 1;
  const caseDirectory = join(workDirectory, caseName);
  mkdirSync(dirname(join(caseDirectory, fileName)), { recursive: true });
  writeFileSync(join(caseDirectory, fileName), content);
  let output = "";
  let scannerFailed = false;
  try {
    output = execFileSync("node", [scannerPath, caseDirectory], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    scannerFailed = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  if (expectation === "rejects" && !scannerFailed) {
    failures.push(`${caseName}: expected the scanner to reject, but it passed`);
  } else if (expectation === "accepts" && scannerFailed) {
    failures.push(`${caseName}: expected the scanner to accept, but it rejected: ${output.trim()}`);
  } else if (expectation === "rejects" && expectedFragment && !output.includes(expectedFragment)) {
    failures.push(`${caseName}: rejected for the wrong reason: ${output.trim()}`);
  } else {
    console.log(`ok ${caseName} (${expectation})`);
  }
}

// Assembled from fragments so this file passes the scan of the repository
// it lives in; the fixture files it writes into synthetic trees are the
// actual forbidden texts.
const changeReference = ["PR ", "#", "32"].join("");
const issueReference = ["issue ", "#", "440"].join("");
const rowReference = ["row ", "S4"].join("");
const sliceReference = ["Slice ", "C"].join("");
const launchReference = ["internal", "-launch"].join("");
const productReference = ["Solver", "API"].join("");
const jargonReference = ["B", "YOK"].join("");
const foreignUrl = ["https:", "//example", ".com/internal"].join("");
const docsUrl = ["https:", "//docs.getmillwork.dev"].join("");
const docsLookalikeUrl = ["https:", "//docs.getmillwork.dev", ".evil/help"].join("");
const nonpublicPath = ["docs/", "internal-notes", ".md"].join("");
const appKeysUrl = ["https:", "//app.getmillwork.dev", "/keys"].join("");
const appBillingUrl = ["https:", "//app.getmillwork.dev", "/billing"].join("");
const appOtherUrl = ["https:", "//app.getmillwork.dev", "/admin"].join("");
const appLookalikeUrl = ["https:", "//app.getmillwork.dev", ".evil/keys"].join("");
// A regex literal whose flags and method call mimic a path reference, and the
// same shape written in prose where no stripping applies.
const regexLiteralLine = ["/plan digest has ", "expired", "/i.test(detail)"].join("");
// Relative references in code files. Blanking regex literals out of the text
// erased these before they could be scanned, so each shape is pinned.
const missingDotSlash = ["./missing/", "note", ".md"].join("");
const missingDotDot = ["../outside/", "secret", ".md"].join("");
// Names that merely resemble regex flags. A suffix cannot establish that the
// scanner is looking at JavaScript, so nothing is exempted on one.
const flagLookalikeTest = ["fixtures/", "i", ".test"].join("");
const flagLookalikeExec = ["fixtures/", "g", ".exec"].join("");
const flagLookalikeFlags = ["fixtures/", "g", ".flags"].join("");
const escapingLookalike = ["../outside/", "i", ".test"].join("");
const namedPatternLine = ["EXPIRED_PLAN_DIGEST", "_DETAIL", ".test(detail)"].join("");

runCase("change-reference-rejects", "comment.js", `// works against the ${changeReference} backend\n`, "rejects", "internal-change-reference");
runCase("issue-reference-rejects", "notes.md", `Held behind ${issueReference} for now.\n`, "rejects", "internal-change-reference");
runCase("row-reference-rejects", "plan.md", `Deferred until ${rowReference} lands.\n`, "rejects", "internal-row-reference");
runCase("slice-reference-rejects", "history.js", `// the ${sliceReference} model chain\n`, "rejects", "internal-planning-term");
runCase("launch-reference-rejects", "roadmap.md", `Part of the ${launchReference} plan.\n`, "rejects", "launch-reference");
runCase("product-name-rejects", "readme.md", `Powered by ${productReference}.\n`, "rejects", "internal-product-name");
runCase("jargon-rejects", "tool.js", `// ${jargonReference}-only by construction\n`, "rejects", "superseded-jargon");
runCase("nonpublic-path-rejects", "guide.md", `See ${nonpublicPath} for details.\n`, "rejects", "not public here");
runCase("foreign-url-rejects", "links.md", `See ${foreignUrl} for details.\n`, "rejects", "URL outside the allowed public set");
runCase("docs-lookalike-url-rejects", "links.md", `See ${docsLookalikeUrl} for details.\n`, "rejects", "URL outside the allowed public set");
runCase(
  "support-link-accepts",
  "support.md",
  "Report problems at https://github.com/millworkdev/solver-mcp/issues — include the tool name and versions.\n",
  "accepts",
);
runCase(
  "documentation-link-accepts",
  "support.md",
  `Read the public documentation: ${docsUrl}\n`,
  "accepts",
);
mkdirSync(join(workDirectory, "private"), { recursive: true });
writeFileSync(join(workDirectory, "private", "secret.md"), "internal notes\n");
const escapingPath = ["../private/", "secret", ".md"].join("");
runCase("existing-sibling-outside-root-rejects", "guide.md", `See ${escapingPath} for details.\n`, "rejects", "not public here");

runCase("app-other-path-rejects", "links.md", `See ${appOtherUrl} for details.\n`, "rejects", "URL outside the allowed public set");
runCase("app-lookalike-url-rejects", "links.md", `See ${appLookalikeUrl} for details.\n`, "rejects", "URL outside the allowed public set");
runCase(
  "app-customer-links-accept",
  "guidance.md",
  `Create a key at ${appKeysUrl} and review spending at ${appBillingUrl}.\n`,
  "accepts",
);

// These helpers are shipped inside the embedded provider SDK. Its reserved
// fixture origin and ephemeral callback do not permit URLs in adjacent files.
const embeddedProviderDirectory = ["dist/", "provider-sdk/", "provider/"].join("");
const embeddedBillingCli = embeddedProviderDirectory + "billingCli.js";
const embeddedSupplierCli = embeddedProviderDirectory + "supplierCli.js";
const providerFixtureOrigin = ["https:", "//app", ".example"].join("");
const providerLoopbackOrigin = ["http:", "//127.0.0.1"].join("");
const providerLoginParserBase = providerLoopbackOrigin + ":0/callback";
const providerLoginCallback = providerLoopbackOrigin + ":${address.port}/callback?state=${encodeURIComponent(state)}";
const urlLiteral = (url) => "const destination = `" + url + "`;\n";
const providerUrlFailure = "URL outside the allowed public set";

for (const [index, file] of [embeddedBillingCli, embeddedSupplierCli].entries()) {
  runCase(`provider-fixture-origin-${index}-accepts`, file, urlLiteral(providerFixtureOrigin), "accepts");
  for (const [variant, url] of [
    providerFixtureOrigin + ".com",
    providerFixtureOrigin + "/other",
    providerFixtureOrigin + "?token=fixture",
    providerFixtureOrigin + "#extra",
    ["http:", "//app", ".example"].join(""),
    ["https:", "//user@app", ".example"].join(""),
  ].entries()) {
    runCase(`provider-fixture-origin-${index}-variant-${variant}-rejects`, file, urlLiteral(url), "rejects", providerUrlFailure);
  }
}
runCase("provider-login-parser-base-accepts", embeddedSupplierCli, urlLiteral(providerLoginParserBase), "accepts");
runCase("provider-login-callback-accepts", embeddedSupplierCli, urlLiteral(providerLoginCallback), "accepts");

for (const [index, file] of [
  embeddedProviderDirectory + "billingCli.d.ts",
  embeddedProviderDirectory + "supplierCli.d.ts",
  embeddedProviderDirectory + "other.js",
  "README.md",
  ["dist/provider/", "supplierCli.js"].join(""),
].entries()) {
  for (const [variant, url] of [providerFixtureOrigin, providerLoopbackOrigin, providerLoginParserBase, providerLoginCallback].entries()) {
    runCase(`provider-url-neighbor-${index}-${variant}-rejects`, file, urlLiteral(url), "rejects", providerUrlFailure);
  }
}
for (const [index, url] of [providerLoopbackOrigin, providerLoginParserBase, providerLoginCallback].entries()) {
  runCase(`billing-cli-loopback-${index}-rejects`, embeddedBillingCli, urlLiteral(url), "rejects", providerUrlFailure);
}

for (const [index, url] of [
  providerLoopbackOrigin,
  providerLoopbackOrigin + ":0",
  providerLoopbackOrigin + ":0/other",
  providerLoginParserBase + "?extra=1",
  providerLoginParserBase + "#extra",
  providerLoopbackOrigin + ":1/callback",
  providerLoginParserBase + "/extra",
  providerLoopbackOrigin + ":8080/other",
  providerLoopbackOrigin + ".evil.example",
  ["http:", "//127.0.0.2"].join(""),
  providerLoginCallback.replace("/callback?", "/other?"),
  providerLoginCallback.replace("encodeURIComponent(state)", "encodeURIComponent(other)"),
  providerLoginCallback + "&extra=1",
  providerLoginCallback + "#extra",
  providerLoginCallback.replace("${encodeURIComponent(state)}", "${state}"),
  providerLoopbackOrigin + ":8080/callback?state=fixed",
].entries()) {
  runCase(`provider-loopback-variant-${index}-rejects`, embeddedSupplierCli, urlLiteral(url), "rejects", providerUrlFailure);
}
runCase("provider-login-nontemplate-rejects", embeddedSupplierCli, 'const destination = "' + providerLoginCallback + '";\n', "rejects", providerUrlFailure);
runCase("provider-login-incomplete-template-rejects", embeddedSupplierCli, urlLiteral(providerLoginCallback.slice(0, -1)), "rejects", providerUrlFailure);
runCase("provider-login-valid-neighbor-does-not-authorize-query", embeddedSupplierCli,
  urlLiteral(providerLoginCallback) + urlLiteral(providerLoginCallback + "&extra=1"), "rejects", providerUrlFailure);

runCase("missing-dot-slash-in-comment-rejects", "sample.js", `// See ${missingDotSlash} for details.\n`, "rejects", "not public here");
runCase("missing-dot-slash-in-string-rejects", "sample.js", `const note = "${missingDotSlash}";\n`, "rejects", "not public here");
runCase("missing-dot-dot-in-comment-rejects", "sample.js", `// See ${missingDotDot} for details.\n`, "rejects", "not public here");
runCase("missing-dot-dot-in-string-rejects", "sample.js", `const note = "${missingDotDot}";\n`, "rejects", "not public here");
runCase("inline-regex-literal-in-code-rejects", "guidance.js", `if (${regexLiteralLine}) return;\n`, "rejects", "not public here");
runCase("named-pattern-in-code-accepts", "guidance.js", `if (${namedPatternLine}) return;\n`, "accepts");
runCase("flag-lookalike-test-rejects", "sample.js", `// See ${flagLookalikeTest} for details.\n`, "rejects", "not public here");
runCase("flag-lookalike-exec-in-string-rejects", "sample.js", `const f = "${flagLookalikeExec}";\n`, "rejects", "not public here");
runCase("flag-lookalike-flags-rejects", "sample.js", `// See ${flagLookalikeFlags} for details.\n`, "rejects", "not public here");
runCase("regex-literal-in-prose-rejects", "notes.md", `Matched by ${regexLiteralLine}.\n`, "rejects", "not public here");
// The pinned file name is assembled too: this tree's own scan resolves it.
const pinnedManagedFile = ["dist/sdk/", "managedAccessPreview.js"].join("");
const memberKeyGuard = ["if (/solverapi_member_", "/i.test(key)) throw new Error(\"Use the member key only as a credential.\");\n"].join("");
runCase("pinned-member-key-literal-accepts", pinnedManagedFile, memberKeyGuard, "accepts");
runCase("pinned-control-character-literal-accepts", pinnedManagedFile,
  ["|| /[\\u0000-\\u001f]|solverapi_member_", "/i.test(input.model_id);\n"].join(""), "accepts");
runCase("unpinned-enclosing-literal-rejects", pinnedManagedFile,
  ["|| /other|solverapi_member_", "/i.test(input.model_id);\n"].join(""), "rejects", "not public here");
runCase("pinned-member-key-literal-elsewhere-rejects", "dist/server.js", memberKeyGuard, "rejects", "not public here");
runCase("pinned-member-key-literal-without-call-rejects", pinnedManagedFile, ["// see /solverapi_member_", "/i.test\n"].join(""), "rejects", "not public here");
runCase("other-literal-in-pinned-file-rejects", pinnedManagedFile, `if (${regexLiteralLine}) return;\n`, "rejects", "not public here");
runCase("nonpublic-path-in-code-still-rejects", "helper.js", `${regexLiteralLine}; // per ${nonpublicPath}\n`, "rejects", "not public here");
runCase(
  "plain-public-prose-accepts",
  "about.md",
  "The server registers 28 tools over stdio and never accepts raw credential material.\n",
  "accepts",
);

{
  // An escaping reference whose name resembles regex flags, with the target
  // really present. This is the shape a suffix-based exemption let through.
  const caseDirectory = join(workDirectory, "existing-sibling-lookalike");
  mkdirSync(join(caseDirectory, "outside"), { recursive: true });
  mkdirSync(join(caseDirectory, "pub"), { recursive: true });
  writeFileSync(join(caseDirectory, "outside", "i.test"), "internal notes\n");
  writeFileSync(join(caseDirectory, "pub", "sample.js"), `// See ${escapingLookalike} for details.\n`);
  let rejected = false;
  let output = "";
  try {
    output = execFileSync("node", [scannerPath, join(caseDirectory, "pub")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    rejected = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  if (!rejected || !output.includes("not public here")) {
    failures.push(`existing-sibling-lookalike-rejects: expected rejection, got: ${output.trim()}`);
  } else {
    console.log("ok existing-sibling-lookalike-rejects (rejects)");
  }
}

// The one absolute host path the product names on purpose is admitted
// exactly; a repository-relative lookalike, another file under the same
// directory, and the same file name under another directory are not.
const hostBoundaryPath = ["/etc/millwork/", "run-authorization-boundary", ".json"].join("");
const hostBoundaryRelative = ["etc/millwork/", "run-authorization-boundary", ".json"].join("");
const hostOtherFile = ["/etc/millwork/", "other-file", ".json"].join("");
const hostLookalike = ["/etc/attacker/", "run-authorization-boundary", ".json"].join("");
runCase("host-path-exact-accepts", "runAuthorizationBoundary.js", `export const BOUNDARY = "${hostBoundaryPath}";\n`, "accepts");
runCase("host-path-relative-rejects", "runAuthorizationBoundary.js", `read("${hostBoundaryRelative}");\n`, "rejects", "not public here");
runCase("host-path-other-file-rejects", "runAuthorizationBoundary.js", `read("${hostOtherFile}");\n`, "rejects", "not public here");
runCase("host-path-lookalike-rejects", "runAuthorizationBoundary.js", `read("${hostLookalike}");\n`, "rejects", "not public here");
runCase("host-path-slash-suffix-rejects", "runAuthorizationBoundary.js", `read("${hostBoundaryPath}/extra");\n`, "rejects", "not public here");
runCase("host-path-query-suffix-rejects", "runAuthorizationBoundary.js", `read("${hostBoundaryPath}?x=1");\n`, "rejects", "not public here");
runCase("host-path-fragment-suffix-rejects", "runAuthorizationBoundary.js", `read("${hostBoundaryPath}#x");\n`, "rejects", "not public here");
runCase("host-path-prose-punctuation-accepts", "README.md", `The host writes the approval document to ${hostBoundaryPath}.\n`, "accepts");
runCase("host-path-prose-comma-accepts", "README.md", `Write ${hostBoundaryPath}, then retry.\n`, "accepts");
runCase("host-path-parenthesised-accepts", "README.md", `The fixed file (${hostBoundaryPath}) is host-owned.\n`, "accepts");
runCase("host-path-parenthesised-sentence-end-accepts", "README.md", `Retry after the host writes it (${hostBoundaryPath}).\n`, "accepts");
runCase("host-path-bracket-dot-token-rejects", "runAuthorizationBoundary.js", `read("${hostBoundaryPath}).x");\n`, "rejects", "not public here");
// Inside a quoted string the literal is the whole file name: a trailing
// punctuation character is a different file, not prose.
for (const [label, suffix] of [["colon", ":"], ["comma", ","], ["semicolon", ";"], ["dot", "."], ["paren", ")"], ["question", "?"]]) {
  runCase(`host-path-quoted-${label}-only-rejects`, "runAuthorizationBoundary.js", `export const p = "${hostBoundaryPath}${suffix}";\n`, "rejects", "not public here");
}
runCase("host-path-quoted-mismatched-quote-rejects", "runAuthorizationBoundary.js", `export const p = "${hostBoundaryPath}';\n`, "rejects", "not public here");
runCase("host-path-assignment-colon-rejects", "setup.sh", `p=${hostBoundaryPath}:\n`, "rejects", "not public here");
runCase("host-path-backtick-prose-accepts", "README.md", `It is at \`${hostBoundaryPath}\`.\n`, "accepts");
runCase("host-path-single-quoted-accepts", "runAuthorizationBoundary.js", `const p = '${hostBoundaryPath}';\n`, "accepts");
runCase("host-path-bare-assignment-accepts", "setup.sh", `p=${hostBoundaryPath}\n`, "accepts");
for (const [label, suffix] of [["colon", ":extra"], ["comma", ",extra"], ["semicolon", ";extra"], ["angle", ">extra"], ["paren", ")extra"], ["dot-token", ".extra"]]) {
  runCase(`host-path-${label}-suffix-rejects`, "runAuthorizationBoundary.js", `read("${hostBoundaryPath}${suffix}");\n`, "rejects", "not public here");
}

{
  // The dangerous shape: the escaping target really exists, and the reference
  // is inside a code file where literal-blanking used to remove it.
  caseCount += 1;
  const caseDirectory = join(workDirectory, "existing-sibling-code");
  mkdirSync(join(caseDirectory, "outside"), { recursive: true });
  mkdirSync(join(caseDirectory, "pub"), { recursive: true });
  writeFileSync(join(caseDirectory, "outside", "secret.md"), "internal notes\n");
  writeFileSync(join(caseDirectory, "pub", "sample.js"), `// See ${missingDotDot} for details.\n`);
  let rejected = false;
  let output = "";
  try {
    output = execFileSync("node", [scannerPath, join(caseDirectory, "pub")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    rejected = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  if (!rejected || !output.includes("not public here")) {
    failures.push(`existing-sibling-in-code-rejects: expected rejection, got: ${output.trim()}`);
  } else {
    console.log("ok existing-sibling-in-code-rejects (rejects)");
  }
}

rmSync(workDirectory, { recursive: true, force: true });
if (failures.length > 0) {
  process.stderr.write(failures.map((failure) => `FAIL ${failure}`).join("\n") + "\n");
  process.exit(1);
}
process.stdout.write(`public-content negative fixtures ok (${caseCount} cases)\n`);
