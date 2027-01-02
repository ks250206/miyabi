import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

process.chdir(new URL("..", import.meta.url).pathname);
const read = path => readFileSync(path, "utf8");
const sources = readdirSync("src/content/docs", { recursive: true }).filter(file => file.endsWith(".mdx"))
  .map(file => [file, read("src/content/docs/" + file)]);
const base = new URL(process.env.SHIKI_BASE || "/", "https://ks250206.github.io");

test("links and anchors stay inside the built site", () => {
  const pages = readdirSync("dist", { recursive: true }).filter(file => file.endsWith(".html"));
  assert.ok(pages.includes("index.html") && pages.includes("booking/index.html"));
  const check = (link, origin) => {
    const url = new URL(link, new URL(origin, base));
    if (url.origin !== base.origin) return;
    // The other guides are separate sites.
    if (!url.pathname.startsWith(base.pathname)) return assert.match(url.pathname, /^\/(iroha|shiki-lang)\//, `${origin}: ${link}`);
    const path = "dist/" + decodeURIComponent(url.pathname.slice(base.pathname.length)) + (url.pathname.endsWith("/") ? "index.html" : "");
    assert.ok(existsSync(path), `${origin}: missing ${link}`);
    if (url.hash) assert.ok(read(path).includes(`id="${decodeURIComponent(url.hash.slice(1))}"`), `${origin}: missing anchor ${link}`);
  };
  for (const page of pages) {
    const html = read("dist/" + page);
    for (const [, link] of html.matchAll(/<(?:a|link|script|img)\s[^>]*?\b(?:href|src)="([^"]+)"/g)) {
      if (page !== "404.html" || !link.endsWith("/404/")) check(link, page);
    }
  }
  for (const [, link] of read("../README.md").matchAll(/\]\((https:\/\/ks250206\.github\.io\/[^)]+)\)/g)) check(link, "");
});

test("the reference shows every public declaration", () => {
  const api = JSON.parse(read("src/generated/api.json"));
  const page = sources.find(([file]) => file === "reference/shiki.mdx")[1];
  const shown = [...page.matchAll(/<Api names=\{(\[.*?\])\}/g)].flatMap(m => JSON.parse(m[1]));
  assert.deepEqual(shown.sort(), [...api.types, ...api.functions].map(item => (item.qualifiedName || item.name).replace(/^lib\./, "")).sort());
  const host = sources.find(([file]) => file === "reference/host.mdx")[1];
  for (const file of ["app", "dom", "state"]) {
    for (const [, name] of read(`../host/${file}.mjs`).matchAll(/^export function (\w+)/gm)) assert.ok(host.includes("`" + name + "("), name);
  }
});

test("the steps of the first guide work as written", () => {
  const folder = mkdtempSync(join(tmpdir(), "guide-"));
  try {
    symlinkSync(resolve(".."), join(folder, "miyabi"));
    const blocks = text => [...text.matchAll(/^```(\w+)(?: title="(.+?)")?\n(.*?)^```/gms)].map(([, , file, code]) => ({ file, code }));
    let script = "set -e\n";
    for (const { file, code } of [...blocks(sources.find(([file]) => file === "guide/start.mdx")[1]), ...blocks(sources.find(([file]) => file === "guide/test.mdx")[1])]) {
      // Use this checkout, and leave out the steps that need the network or do not end.
      script += file ? `mkdir -p "$(dirname ${file})"\ncat > ${file} <<'GUIDE'\n${code}GUIDE\n`
        : code.replace(/^(git clone|\(cd|npx) .*\n/gm, "");
    }
    execFileSync("bash", ["-c", script + ""], { cwd: folder, stdio: "pipe" });
    assert.ok(existsSync(join(folder, "counter/public/counter.mjs")));
  } finally {
    rmSync(folder, { recursive: true });
  }
});
