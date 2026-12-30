// Compile the demos and copy the files that the site loads. Everything written here is ignored by Git.
import { execFile, execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const out = "src/generated";
rmSync(out, { recursive: true, force: true });
rmSync("public/booking", { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Build all the demos into one module, so that pages share one copy of the libraries.
// A JavaScript module cannot export two types named Model, so rename them in a copy.
rmSync("demos/src/built", { recursive: true, force: true });
mkdirSync("demos/src/built");
const names = readdirSync("demos/src").filter(file => /^(?!lib)\w+\.shiki$/.test(file)).map(file => file.replace(".shiki", ""));
let lib = "import miyabi\nimport miyabi.command.{Command}\n";
let body = "pub fn html(node: miyabi.Node) -> Result[String, String] { miyabi.render_html(node) }\n";
for (const name of names) {
  const unique = name.replace(/(?:^|_)(\w)/g, (_, letter) => letter.toUpperCase()) + "Model";
  const source = readFileSync(`demos/src/${name}.shiki`, "utf8").replace(/\bModel\b/g, unique);
  writeFileSync(`demos/src/built/${name}.shiki`, source);
  const type = source.match(/^pub fn initial\(\) -> (.+?) \{/m)[1];
  // Some demos also return commands, next to the model.
  const commands = type.match(/^\((.+), Array\[Command\]\)$/);
  // Types declared in the demo need its module name.
  const model = (commands?.[1] ?? type).replace(/\w+/g, word => source.includes(`pub struct ${word} {`) ? `${name}.${word}` : word);
  lib += `import built.${name}\n`;
  const next = commands ? `(${model}, Array[Command])` : model;
  body += `pub fn ${name}_initial() -> ${next} { ${name}.initial() }
pub fn ${name}_update(m: ${model}, action: String, value: String, key: String) -> ${next} { ${name}.update(m, action, value, key) }
pub fn ${name}_view(m: ${model}) -> miyabi.Node { ${name}.view(m) }\n`;
}
writeFileSync("demos/src/lib.shiki", lib + "\n" + body);

const run = promisify(execFile);
const shiki = (...args) => run("shiki", args, { maxBuffer: 1 << 26 });
const [api] = await Promise.all([
  shiki("doc", "..", "--format", "json"),
  shiki("build", "demos/src/lib.shiki", "--target", "js", "-o", out + "/demos.mjs"),
  shiki("check", "demos"),
  run("bash", ["../scripts/build.sh"]),
]);
writeFileSync(out + "/api.json", api.stdout);
rmSync(out + "/demos.mjs.map", { force: true });
cpSync("../dist", "public/booking", { recursive: true });
cpSync("../dist/host", out + "/host", { recursive: true });
cpSync("booking.png", "public/booking.png");
