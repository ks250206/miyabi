import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { pathToFileURL } from "node:url";

const types = { ".mjs": "text/javascript", ".html": "text/html", ".css": "text/css",
  ".json": "application/json", ".svg": "image/svg+xml" };
const base = new URL("../dist/", import.meta.url);

export function serve(port = 0) {
  const server = createServer(async (req, res) => {
    const path = req.url === "/" ? "/index.html" : req.url;
    const type = types[extname(path)];
    if (type && /^\/(host\/)?[\w.-]+$/.test(path)) {
      try {
        const body = await readFile(new URL(path.slice(1), base));
        res.writeHead(200, { "Content-Type": type + "; charset=utf-8" });
        res.end(body);
        return;
      } catch { /* fall through to 404 */ }
    }
    res.writeHead(404).end();
  });
  return server.listen(port, "127.0.0.1");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = serve(Number(process.env.PORT || 3000));
  server.on("listening", () => console.log("http://127.0.0.1:" + server.address().port));
}
