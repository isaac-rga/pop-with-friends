import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Map([
  ["/", ["index.html", "text/html"]],
  ["/page.mjs", ["page.mjs", "text/javascript"]],
  ["/manual.mjs", ["manual.mjs", "text/javascript"]],
  ["/fixtures.mjs", ["fixtures.mjs", "text/javascript"]]
]);

export async function serve() {
  const server = createServer(async (request, response) => {
    const file = request.method === "GET" && files.get(request.url);
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
    if (!file) return response.writeHead(404).end();
    const [name, mime] = file;
    try {
      const bytes = await readFile(new URL(name, import.meta.url));
      response.writeHead(200, { "Content-Type": mime + "; charset=utf-8" }).end(bytes);
    } catch {
      response.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return server;
}

if (import.meta.main) {
  const server = await serve();
  console.log("http://127.0.0.1:" + server.address().port);
}
