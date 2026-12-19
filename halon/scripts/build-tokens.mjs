#!/usr/bin/env node
/* Publishes the token sheet as JSON and as the GTK token files, for consumers that are not stylesheets.
 *
 * The tokens are authored in halon.otheme.json. This script also writes the GTK token
 * files (gtk/Halon/shared/_tokens-*.css, @define-color) from it, which only a GTK
 * parser reads. A Nix configuration theming a compositor, a bar or a lock screen
 * needs the same colours as data, and the alternative is transcribing hex by hand
 * into a second place that then drifts. Both schemes are resolved and hexified,
 * so every value is #rrggbb or #rrggbbaa with no references left to follow.
 *
 * Usage:
 *   node scripts/build-tokens.mjs             # both schemes -> tokens.json, _tokens-*.css
 *   node scripts/build-tokens.mjs --check     # fail if the output is stale
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTokens, SECTIONS, ROW_SELECTED } from "./sheet.mjs";

const root = process.env.HALON_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

/* rgba() tokens become #rrggbbaa, so a consumer never has to parse two syntaxes. */
const hexify = (value) => {
    if (value.startsWith("#")) {
        return value.length === 4 ? "#" + [...value.slice(1)].map((c) => c + c).join("") : value.toLowerCase();
    }
    const m = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/);
    if (!m) throw new Error(`unparseable color: ${value}`);
    const byte = (n) => Math.round(Number(n)).toString(16).padStart(2, "0");
    return ("#" + byte(m[1]) + byte(m[2]) + byte(m[3]) + (m[4] === undefined ? "" : byte(m[4] * 255))).toLowerCase();
};

const loadResolved = (scheme) => {
    const { names, resolve } = loadTokens(scheme, root);
    return Object.fromEntries([...names].sort().map((name) => [name, hexify(resolve(name))]));
};

/* The GTK token files, which GTK reads as @define-color: one per scheme, written from
 * the sheet in the sheet reader's order (GTK resolves references in source order). */
const gtkTokenFile = (scheme) => {
    const { raw } = loadTokens(scheme, root);
    const lines = [
        `/* GENERATED FILE — do not edit. Layer 1 — theme tokens, ${scheme} scheme, built from halon.otheme.json by`,
        `   scripts/build-tokens.mjs. GTK has no var() or light-dark(), so the two schemes are two files. */`,
    ];
    for (const [section, rows] of SECTIONS) {
        lines.push("", `/* ${section} */`);
        for (const [name] of rows) lines.push(`@define-color ${name.padEnd(24)} ${raw[name]};`);
    }
    lines.push("", "/* Derived: the web sheet's tint for a selected row of data */");
    lines.push(`@define-color ${"row-selected".padEnd(24)} @${ROW_SELECTED[scheme]};`);
    return lines.join("\n") + "\n";
};

const out =
    JSON.stringify(
        {
            _comment: "GENERATED FILE — do not edit. Built from gtk/Halon/shared/_tokens-*.css by scripts/build-tokens.mjs.",
            light: loadResolved("light"),
            dark: loadResolved("dark"),
        },
        null,
        4,
    ) + "\n";

const outputs = [
    [join(root, "tokens.json"), out],
    [join(root, "gtk/Halon/shared/_tokens-light.css"), gtkTokenFile("light")],
    [join(root, "gtk/Halon/shared/_tokens-dark.css"), gtkTokenFile("dark")],
];

if (check) {
    let stale = false;
    for (const [path, text] of outputs) {
        if (!existsSync(path) || readFileSync(path, "utf8") !== text) {
            console.error(`${path} is stale — run: node scripts/build-tokens.mjs`);
            stale = true;
        }
    }
    if (stale) process.exit(1);
    console.log("tokens.json and the GTK token files are up to date.");
} else {
    for (const [path, text] of outputs) {
        writeFileSync(path, text);
        console.log(`Wrote ${path}`);
    }
}
