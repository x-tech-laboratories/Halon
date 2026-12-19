/* The one reader of Halon's token sheet, halon.otheme.json (Open Theming Schema 0.1).
 *
 * Every build script gets its colours from here. The sheet is resolved per scheme:
 * the base set, then the scheme's context (later wins), then every {group.token}
 * alias, with an error on a cycle. The result is exposed under Halon's flat token
 * names, in the order the GTK token files list them, with the same colour strings
 * the scripts have always read: #rrggbb, or rgba(r, g, b, a) when there is alpha.
 */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = process.env.HALON_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");

/* Halon's flat token name for each sheet role. It exists so Halon's ports (GTK, Qt,
 * VS Code, ...) keep their token names: the sheet names roles by the Open Theming
 * Schema, the ports name them the way they always have. The table's order is the
 * order of the generated GTK token files, which GTK reads top to bottom, so an alias
 * comes after what it names. Each section is a heading comment in those files. */
export const SECTIONS = [
    ["Surfaces", [
        ["surface-root", "surface.root"],
        ["surface-default", "surface.default"],
        ["surface-secondary", "surface.secondary"],
        ["surface-navigation", "surface.navigation"],
        ["surface-navigation-hover", "surface.navigation-hover"],
        ["surface-overlay", "surface.overlay"],
    ]],
    ["Shell chrome", [
        ["surface-shell", "shell.default"],
        ["surface-shell-hover", "shell.hover"],
        ["surface-shell-card", "shell.card"],
    ]],
    ["Text on surfaces", [
        ["text-heading", "text.heading"],
        ["text-body", "text.body"],
        ["text-secondary", "text.secondary"],
        ["text-tertiary", "text.tertiary"],
        ["text-on-navigation", "text.on-navigation"],
    ]],
    ["Text on fills", [
        ["text-on-fill", "text.on-fill"],
        ["text-on-light", "text.on-light"],
    ]],
    ["Lines", [
        ["border-default", "border.default"],
        ["border-hover", "border.hover"],
        ["border-control", "border.control"],
    ]],
    ["Interaction", [
        ["accent", "accent.default"],
        ["focus-ring", "accent.focus-ring"],
        ["border-focus", "border.focus"],
    ]],
    ["Syntax", [
        ["syntax-type", "syntax.type"],
        ["syntax-string", "syntax.string"],
        ["syntax-number", "syntax.number"],
    ]],
    ["Status", [
        ["status-success", "status.success"],
        ["status-warning", "status.warning"],
        ["status-warning-text", "status.warning-text"],
        ["status-danger", "status.danger"],
        ["badge-experimental", "badge-experimental"],
    ]],
    ["Elevation", [
        ["shadow-base", "shadow.base"],
        ["shadow-item", "shadow.item"],
        ["shadow-card", "shadow.card"],
        ["shadow-tab", "shadow.tab"],
        ["shadow-floating", "shadow.floating"],
        ["shadow-modal", "shadow.modal"],
    ]],
];

const TABLE = SECTIONS.flatMap(([, rows]) => rows);

const isToken = (node) => node !== null && typeof node === "object" && "$value" in node;

/* Flattens a source's nested groups into { "group.token": $value }. */
function flatten(node, prefix, out) {
    for (const [key, child] of Object.entries(node)) {
        if (key.startsWith("$")) continue;
        const path = prefix ? `${prefix}.${key}` : key;
        if (isToken(child)) out[path] = child.$value;
        else if (child !== null && typeof child === "object") flatten(child, path, out);
    }
    return out;
}

const byte = (n) => Math.round(n * 255).toString(16).padStart(2, "0");

/* A sheet colour as the string the token files use. */
function colourString(value, role) {
    if (value === null || typeof value !== "object" || value.colorSpace !== "srgb") {
        throw new Error(`${role}: not an srgb colour`);
    }
    const [r, g, b] = value.components;
    if (value.alpha === undefined) return "#" + byte(r) + byte(g) + byte(b);
    const channel = (n) => Math.round(n * 255);
    return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${Number(value.alpha).toFixed(2)})`;
}

export function loadSheet(root = defaultRoot) {
    return JSON.parse(readFileSync(join(root, "halon.otheme.json"), "utf8"));
}

/* The sheet's roles for one scheme: base set, then the scheme context, later wins. */
function combine(sheet, scheme) {
    const roles = {};
    for (const source of sheet.sets.base.sources) flatten(source, "", roles);
    const context = sheet.modifiers.scheme.contexts[scheme];
    if (!context) throw new Error(`the sheet has no ${scheme} scheme`);
    for (const source of context) flatten(source, "", roles);
    return roles;
}

/* Follows {group.token} aliases to a colour value; a cycle is an error. */
function dereference(roles, path) {
    const seen = new Set();
    let value = roles[path];
    while (typeof value === "string" && /^\{[^}]+\}$/.test(value)) {
        const target = value.slice(1, -1);
        if (seen.has(target)) throw new Error(`circular alias: {${target}}`);
        seen.add(target);
        if (!(target in roles)) throw new Error(`undefined alias: {${target}}`);
        value = roles[target];
    }
    return value;
}

/* One scheme's tokens, as the build scripts use them:
 *   names             the token names, in token-file order
 *   raw[name]         the value as written: a colour string, or "@other-token" for an alias
 *   resolve(name)     the colour string after following aliases
 *   resolved          the same, as an object keyed by name
 * A script that wants only the colours calls resolve; one that needs to know a token
 * is an alias reads raw. */
export function loadTokens(scheme, root = defaultRoot) {
    const sheet = loadSheet(root);
    const roles = combine(sheet, scheme);
    const flat = {};
    for (const [name, path] of TABLE) {
        if (!(path in roles)) throw new Error(`the sheet has no ${path} (${name}) in ${scheme}`);
        flat[path] = name;
    }
    const raw = {};
    for (const [name, path] of TABLE) {
        const value = roles[path];
        if (typeof value === "string") {
            const target = value.match(/^\{([^}]+)\}$/);
            if (!target) throw new Error(`${path}: unexpected value ${value}`);
            if (!(target[1] in flat)) throw new Error(`${path}: alias to ${target[1]}, which has no token name`);
            raw[name] = "@" + flat[target[1]];
        } else {
            raw[name] = colourString(value, path);
        }
    }
    /* Also checks every alias for cycles and dangling targets. */
    for (const [, path] of TABLE) dereference(roles, path);
    const resolve = (name, seen = new Set()) => {
        if (seen.has(name)) throw new Error(`circular token: ${name}`);
        seen.add(name);
        const v = raw[name];
        if (v === undefined) throw new Error(`undefined token: @${name}`);
        return v.startsWith("@") ? resolve(v.slice(1), seen) : v;
    };
    const names = Object.keys(raw);
    return { names, raw, resolve, resolved: Object.fromEntries(names.map((n) => [n, resolve(n)])) };
}

/* The web sheet's --row-selected (web/_tokens.css): the tint of a selected row of
 * data, named per scheme by the token it reuses. Ports that tint a selected row
 * read it here, so they match the web sheet. */
export const ROW_SELECTED = { light: "surface-navigation-hover", dark: "border-default" };

const channels = (value) => {
    const v = value.trim();
    if (v === "transparent") return [0, 0, 0, 0];
    if (v.startsWith("#")) {
        const h = v.length === 4 ? "#" + [...v.slice(1)].map((c) => c + c).join("") : v;
        const a = h.length === 9 ? parseInt(h.slice(7, 9), 16) / 255 : 1;
        return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(a);
    }
    const nums = v.match(/[\d.]+/g);
    if (!nums) throw new Error(`unparseable colour: ${value}`);
    return [+nums[0], +nums[1], +nums[2], nums.length > 3 ? +nums[3] : 1];
};

/* A colour drawn at an opacity over an opaque background, as #rrggbb: what the
 * web sheet's `opacity` shows, for a port that can only take a colour. */
export function blend(colour, opacity, background) {
    const [r, g, b, a] = channels(colour);
    const under = channels(background);
    const k = a * opacity;
    return "#" + [r, g, b].map((c, i) => Math.round(c * k + under[i] * (1 - k)).toString(16).padStart(2, "0")).join("");
}
