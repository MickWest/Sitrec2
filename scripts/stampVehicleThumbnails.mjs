// The address of a thumbnail ends in a fingerprint of all the thumbnail files, so that a browser
// drops its old copy when a picture changes. Run this after any change to tools/vehicles/thumbnails.
import {createHash} from "node:crypto";
import {readFileSync, readdirSync, writeFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../tools/vehicles");
const gallery = path.join(root, "presetGallery.js"), line = /const THUMBNAIL_VERSION = "([0-9a-f]*)";/;
const hash = createHash("sha256"), folder = path.join(root, "thumbnails");
for (const name of readdirSync(folder).filter(name => /\.(jpg|svg)$/.test(name)).sort()) hash.update(name).update(readFileSync(path.join(folder, name)));
const version = hash.digest("hex").slice(0, 10), code = readFileSync(gallery, "utf8"), found = code.match(line);
if (!found) throw new Error("No THUMBNAIL_VERSION in presetGallery.js");
if (process.argv[2] === "--check") {
    if (found[1] !== version) {console.error(`The thumbnails changed: run node scripts/stampVehicleThumbnails.mjs (${found[1]} is now ${version})`); process.exit(1);}
} else if (found[1] !== version) writeFileSync(gallery, code.replace(line, `const THUMBNAIL_VERSION = "${version}";`));
console.log(`Thumbnail version ${version}`);
