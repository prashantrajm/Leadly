import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

// Read at build time so the page can't drift from the shipped script.
const loader = readFileSync(resolve("../web/public/loader.js"));

export const widgetSizeKb = Math.ceil(gzipSync(loader).length / 1024);
