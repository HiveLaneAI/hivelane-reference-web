// Run once on a clean staging tree, after applying operator styles. A common
// prefix keeps relative module imports and CSS URLs in the same release.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(process.argv[2] || ".");
if (!process.argv[2] || root === fileURLToPath(new URL("../public", import.meta.url)) ||
    existsSync(join(root, "immutable")) || !existsSync(join(root, "landing.html"))) {
  throw new Error("Pass a fresh staging copy of the public directory.");
}

const paths = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => relative(root, join(entry.parentPath, entry.name)).split(sep).join("/"))
  .sort();
const assets = paths.filter(path => /\.(?:js|css|woff2)$/.test(path));
const digest = createHash("sha256");
for (const path of assets) {
  const bytes = readFileSync(join(root, path));
  digest.update(JSON.stringify([path, bytes.length])).update(bytes);
}
const prefix = "immutable/" + digest.digest("hex") + "/";
for (const path of assets) {
  const destination = join(root, prefix, path);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(join(root, path), destination);
}

for (const path of paths.filter(path => path.endsWith(".html"))) {
  const file = join(root, path);
  const html = readFileSync(file, "utf8");
  const updated = html.replace(/\b(src|href)="([^"]+\.(?:js|css|woff2))"/g, (match, attr, url) => {
    const asset = url.startsWith("/assets/") ? url.slice("/assets/".length) :
      path === "desk/index.html" && /^desk\.(js|css)$/.test(url) ? "desk/" + url : null;
    if (!asset) return match;
    if (!assets.includes(asset)) throw new Error("Missing asset " + asset);
    return attr + '="/assets/' + prefix + asset + '"';
  });
  if (updated !== html) writeFileSync(file, updated);
}
