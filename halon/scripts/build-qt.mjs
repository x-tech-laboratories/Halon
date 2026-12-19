#!/usr/bin/env node
/* Generates the Qt theme from the GTK token files.
 *
 * Qt has no variable layer of its own — neither a colour scheme file nor a Qt
 * style sheet can hold a named colour — so the two-layer rule survives the way
 * it does in the VS Code and Cinnamon builds: the mapping lives here in token
 * names and is substituted at build time. Both schemes come from one mapping.
 *
 * Three artifacts per scheme, because Qt splits the job three ways:
 *
 *   colors/qt5ct, colors/qt6ct   QPalette — what every unstyled widget uses
 *   Halon.qss                    geometry and component treatments (§4, §6)
 *   assets/<scheme>/*.svg        indicator glyphs, off the shared geometry
 *
 * The palette alone gets the colours right and the shapes wrong; §4 is explicit
 * that this reads as the host toolkit wearing the theme's colours, which is why
 * the style sheet is part of the theme rather than an extra.
 *
 * qt5ct and qt6ct take the same file format but disagree on length: Qt 6.6 added
 * QPalette::Accent, so a Qt 6 scheme has 22 roles where a Qt 5 one has 21, and a
 * file of the wrong length is rejected rather than padded. Hence two directories.
 *
 * Usage:
 *   node scripts/build-qt.mjs             # -> qt/
 *   node scripts/build-qt.mjs --check     # fail if the output is stale
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { GLYPH, svg, boxedSvg, chevronSvg } from "./assets.mjs";
import { loadMetrics, loadTokens as sheetTokens, ROW_SELECTED, blend } from "./sheet.mjs";

const root = process.env.HALON_ROOT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");

/* ---------- tokens ---------- */

/* Metrics do not change with the scheme; m("radius-small") is the sheet's value, such as 4px. */
const METRICS = loadMetrics("light", root);
const m = (name) => METRICS.resolve(name);

const loadTokens = (scheme) => {
    const { raw, resolve } = sheetTokens(scheme, root);
    return (name) => resolve(name);
};

const rgb = (value) => {
    if (value.startsWith("#")) {
        const h = value.length === 4 ? "#" + [...value.slice(1)].map((c) => c + c).join("") : value;
        return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    }
    const nums = value.match(/[\d.]+/g);
    if (!nums) throw new Error(`unparseable color: ${value}`);
    return nums.slice(0, 3).map(Number);
};

/* Qt colour scheme files are #AARRGGBB — alpha first, and always present. */
const argb = (value, alpha = 1) => {
    const byte = (n) => Math.round(n).toString(16).padStart(2, "0");
    return "#" + byte(alpha * 255) + rgb(value).map(byte).join("");
};

/* Style sheets take ordinary CSS colours, so tokens pass through as written. */
const qssRgba = (value, alpha) => `rgba(${rgb(value).join(", ")}, ${alpha})`;

/* ---------- the palette ---------- */

/* QPalette roles in enum order — the file format is positional, so this list is
   the format. Qt 6.6 appends Accent; everything before it is shared. */
const ROLES = [
    "WindowText", "Button", "Light", "Midlight", "Dark", "Mid", "Text", "BrightText",
    "ButtonText", "Base", "Window", "Shadow", "Highlight", "HighlightedText", "Link",
    "LinkVisited", "AlternateBase", "NoRole", "ToolTipBase", "ToolTipText", "PlaceholderText",
];

function palette(scheme) {
    const t = loadTokens(scheme);

    /* Window is the frame (§6.4) and Base is the content surface (§6.2): chrome
       recedes, views and inputs are raised onto it. Every Qt widget that has no
       style-sheet rule still lands on the right side of that line. */
    const active = {
        WindowText: t("text-body"),
        Button: t("surface-secondary"),
    /* Light and Midlight are the bevel ramp's top: Qt reads them as lighter than
       Button, so a border token here inverts the ramp and any app that fills a
       surface with palette(light) gets a grey card instead of the raised one. */
        Light: t("surface-default"),
        Midlight: t("surface-default"),
        Dark: t("text-tertiary"),
        Mid: t("border-hover"),
        Text: t("text-body"),
        BrightText: t("text-on-fill"),
        ButtonText: t("text-body"),
        Base: t("surface-default"),
        Window: t("surface-secondary"),
        Shadow: t("shadow-base"),
        Highlight: t("accent"),
        HighlightedText: t("text-on-fill"),
        Link: t("accent"),
        LinkVisited: t("badge-experimental"),
        AlternateBase: t("surface-secondary"),
        NoRole: t("surface-default"),
        ToolTipBase: t("surface-navigation"),
        ToolTipText: t("text-heading"),
        PlaceholderText: t("text-tertiary"),
    };

    /* Disabled is §6.1's .5 opacity expressed in a palette, which has no opacity:
       each text colour is the enabled one at half opacity over the surface it sits
       on, the frame for window text and the content surface for view text.
       Surfaces stay put so nothing shifts when a control greys out. */
    const half = (name, under) => blend(t(name), 0.5, t(under));
    const disabled = {
        ...active,
        WindowText: half("text-body", "surface-secondary"),
        Text: half("text-body", "surface-default"),
        ButtonText: half("text-body", "surface-secondary"),
        BrightText: half("text-on-fill", "surface-default"),
        Highlight: half("accent", "surface-default"),
        HighlightedText: half("text-on-fill", "surface-default"),
        PlaceholderText: half("text-tertiary", "surface-default"),
    };

    /* Inactive is the same selection at low alpha, per §6.5 — not another colour.
       Its text goes back to the body ramp: white on a 30% accent would not survive. */
    const inactive = { ...active, HighlightedText: t("text-body") };

    const line = (map, alphas = {}) =>
        ROLES.map((role) => argb(map[role], alphas[role] ?? 1)).join(", ");

    const body = (accent) => [
        "[ColorScheme]",
        `active_colors=${line(active)}${accent ? ", " + argb(t("accent")) : ""}`,
        `disabled_colors=${line(disabled)}${accent ? ", " + argb(t("border-default")) : ""}`,
        `inactive_colors=${line(inactive, { Highlight: 0.3 })}${accent ? ", " + argb(t("accent"), 0.3) : ""}`,
        "",
    ].join("\n");

    return { qt5: body(false), qt6: body(true) };
}

/* ---------- the style sheet ---------- */

/* Indicators are images because a bare fill cannot say "partially checked", and
   they come off the same geometry as the GTK and Cinnamon ones — one checkmark
   curve for the whole theme. Paths are relative; see the README on absolutising
   them, which Qt requires because it resolves url() against the working
   directory rather than against the style sheet. */
function indicators(scheme) {
    const t = loadTokens(scheme);
    const dash = (fill, glyph) => svg(16, 16,
        `<rect width="16" height="16" rx="4" fill="${fill}"/>` +
        `<path d="${GLYPH.dash}" transform="translate(1,1)" fill="none" stroke="${glyph}" ` +
        `stroke-width="${GLYPH.strokeWidth}" stroke-linecap="round"/>`);

    /* A disabled toggle is an image, so the palette's disabled ramp cannot reach
       it — without a second set, a locked checkbox stays at full accent and reads
       as live. The second set is the first at half opacity over the frame (§6.1). */
    const half = (name) => blend(t(name), 0.5, t("surface-secondary"));
    return {
        "check-on.svg": boxedSvg.check(t("accent"), t("text-on-fill")),
        "check-off.svg": boxedSvg.checkOff(t("surface-default"), t("border-control")),
        "check-mixed.svg": dash(t("accent"), t("text-on-fill")),
        "radio-on.svg": boxedSvg.radio(t("accent"), t("text-on-fill")),
        "radio-off.svg": boxedSvg.radioOff(t("surface-default"), t("border-control")),
        "check-on-disabled.svg": boxedSvg.check(half("accent"), half("text-on-fill")),
        "check-off-disabled.svg": boxedSvg.checkOff(half("surface-default"), half("border-control")),
        "check-mixed-disabled.svg": dash(half("accent"), half("text-on-fill")),
        "radio-on-disabled.svg": boxedSvg.radio(half("accent"), half("text-on-fill")),
        "radio-off-disabled.svg": boxedSvg.radioOff(half("surface-default"), half("border-control")),
        "chevron-up.svg": chevronSvg.up(t("text-secondary")),
        "chevron-down.svg": chevronSvg.down(t("text-secondary")),
        "chevron-right.svg": chevronSvg.right(t("text-secondary")),
        "branch-open.svg": chevronSvg.down(t("text-tertiary")),
        "branch-closed.svg": chevronSvg.right(t("text-tertiary")),
        "branch-open-selected.svg": chevronSvg.down(t("text-heading")),
        "branch-closed-selected.svg": chevronSvg.right(t("text-heading")),
    };
}

function stylesheet(scheme) {
    const t = loadTokens(scheme);
    const a = (name, alpha) => qssRgba(t(name), alpha);
    const assets = `assets/${scheme}`;

    /* §6.1 fades a disabled control to half opacity; a style sheet has no opacity,
       so each colour is the enabled one at half opacity over the frame surface,
       which is what a control with no fill of its own sits on. */
    const half = (name, under = "surface-secondary") => blend(t(name), 0.5, t(under));

    /* The web sheet's tint for a selected row of data. */
    const rowSelected = t(ROW_SELECTED[scheme]);

    /* qt6ct prepends this sheet to the application's own, so an application rule
       naming the same widget wins every tie. Listing a selector twice, the second
       time under an ancestor, gives the rule a specificity nothing at one type
       selector can reach while the bare form still covers a top-level widget. */
    const held = (...selectors) =>
        selectors.concat(selectors.map((s) => `QWidget ${s}`)).join(",\n");

    return `/* GENERATED FILE — do not edit.
 * Halon for Qt, ${scheme} scheme. Built from gtk/Halon/shared/_tokens-${scheme}.css
 * by scripts/build-qt.mjs; edit the mapping there, then rebuild.
 *
 * Geometry is THEME-DESIGN-GUIDE.md §4: one 32px control height, 28px rows, a
 * 34px frame, and the radius ladder. Load it over the Fusion style — it assumes
 * Fusion's element structure for everything it does not restyle.
 */

/* ---------- base ---------- */

QWidget {
    color: ${t("text-body")};
    font-size: ${m("text-control")};
    selection-background-color: ${t("accent")};
    selection-color: ${t("text-on-fill")};
}

QWidget:disabled {
    color: ${half("text-body")};
}

QMainWindow,
QDialog,
QDockWidget {
    background-color: ${t("surface-secondary")};
}

/* Content views are the raised surface, §6.2 — everything else recedes. */
QAbstractScrollArea,
QAbstractItemView,
QTextEdit,
QPlainTextEdit,
QTextBrowser {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-default")};
}

/* ---------- the frame — §6.4 ---------- */

QMenuBar,
QToolBar,
QStatusBar {
    background-color: ${t("surface-navigation")};
    color: ${t("text-on-navigation")};
    border: none;
}

QMenuBar,
QToolBar {
    min-height: ${m("title-bar-height")};
    padding: 2px 8px;
    spacing: 4px;
}

QStatusBar {
    min-height: 27px;
    padding: 0px 12px;
}

QStatusBar::item {
    border: none;
}

QMenuBar::item {
    background-color: transparent;
    color: ${t("text-on-navigation")};
    padding: 6px 9px;
    border-radius: ${m("radius-small")};
}

QMenuBar::item:selected,
QMenuBar::item:pressed {
    background-color: ${t("surface-navigation-hover")};
    color: ${t("text-heading")};
}

QToolBar::separator {
    background-color: ${t("border-default")};
    width: 1px;
    margin: 6px 4px;
}

/* ---------- buttons — §6.1, three weights ---------- */

QPushButton {
    background-color: transparent;
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-small")};
    color: ${t("text-body")};
    font-weight: 500;
    min-height: 16px;
    padding: 7px ${m("control-padding-x")};
}

QPushButton:hover {
    border-color: ${t("accent")};
}

/* A style sheet cannot draw a ring outside the widget, so focus is a 2px accent
   border (§6.2), the padding giving back the extra pixel so nothing moves. */
QPushButton:focus {
    border: 2px solid ${t("accent")};
    outline: none;
    padding: 6px 13px;
}

/* The one primary action on a view. Qt marks it for us; nothing else is filled. */
QPushButton:default {
    background-color: ${t("accent")};
    border-color: ${t("accent")};
    color: ${t("text-on-fill")};
}

QPushButton:default:hover {
    background-color: ${a("accent", 0.85)};
    border-color: ${a("accent", 0.85)};
}

QPushButton:disabled {
    border-color: ${half("border-default")};
    color: ${half("text-body")};
}

QPushButton:default:disabled {
    background-color: ${half("accent")};
    border-color: ${half("accent")};
    color: ${half("text-on-fill")};
}

/* Tool buttons are the flat weight: no border until hover, never a fill swap,
   because a fill swap can paint out an independently-coloured icon (§6.1). */
QToolButton {
    background-color: transparent;
    border: ${m("border-width")} solid transparent;
    border-radius: ${m("radius-small")};
    color: ${t("text-secondary")};
    min-width: 22px;
    min-height: 22px;
    padding: 4px;
}

QToolButton:hover {
    border-color: ${t("border-default")};
    color: ${t("text-heading")};
}

QToolButton:pressed,
QToolButton:checked {
    background-color: ${t("surface-navigation-hover")};
    color: ${t("text-heading")};
}

/* In the frame, a tool button takes the frame's own label colour. */
QToolBar > QToolButton {
    color: ${t("text-on-navigation")};
}

QToolBar > QToolButton:hover {
    border-color: ${t("surface-navigation-hover")};
    color: ${t("text-heading")};
}

/* A split tool button's menu half is a sub-control, and the style-sheet engine
   paints it as a black block wherever the sheet styles QToolButton but leaves
   the sub-control unnamed. The padding is what reserves room for it. */
QToolButton[popupMode="1"] {
    padding-right: 18px;
}

QToolButton::menu-button {
    background-color: transparent;
    border: none;
    width: 14px;
}

QToolButton::menu-arrow,
QToolButton::menu-indicator {
    height: 8px;
    image: url(${assets}/chevron-down.svg);
    subcontrol-origin: padding;
    subcontrol-position: center right;
    width: 8px;
}

/* A line edit's action icons are tool buttons, and Qt positions them for the
   height it means to give them but then lets a minimum clamp make them taller,
   which drops the icon below the field's centre. Waiving the minimum here is
   what lets the button keep the height the position was computed from. */
QLineEdit > QToolButton {
    min-height: 0px;
    min-width: 0px;
}

/* ---------- inputs — §6.2 ---------- */

${held("QLineEdit", "QSpinBox", "QDoubleSpinBox", "QDateEdit", "QTimeEdit", "QDateTimeEdit")} {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-small")};
    color: ${t("text-body")};
    min-height: 16px;
    padding: 7px 11px;
    selection-background-color: ${t("accent")};
    selection-color: ${t("text-on-fill")};
}

/* The fill never moves — only the boundary does. Dropping the field to the
   secondary surface on hover would put the placeholder at 4.34:1. */
QLineEdit:hover,
QSpinBox:hover,
QDoubleSpinBox:hover,
QDateTimeEdit:hover {
    border-color: ${t("accent")};
}

/* Focus is a 2px accent border, the padding giving back the extra pixel. */
QLineEdit:focus,
QSpinBox:focus,
QDoubleSpinBox:focus,
QDateTimeEdit:focus,
QTextEdit:focus,
QPlainTextEdit:focus {
    border: 2px solid ${t("accent")};
}

QLineEdit:focus {
    padding: 6px 10px;
}

QSpinBox:focus,
QDoubleSpinBox:focus,
QDateTimeEdit:focus {
    padding: 6px 25px 6px 10px;
}

QLineEdit:disabled,
QSpinBox:disabled,
QDoubleSpinBox:disabled,
QDateTimeEdit:disabled {
    background-color: ${half("surface-default")};
    border-color: ${half("border-default")};
    color: ${half("text-body")};
}

/* §6.3's hazard reaches the stepper too, not just the combo box: restyling the
   field's background drops the base style's button behind each arrow, and what
   is left is the bare arrow, positioned against a box it no longer fits — it
   lands outside the rounded border. A stepper cannot be left unstyled the way
   an arrow can, so its geometry is stated here and the glyph comes off the
   shared chevron. The right padding is the room the two buttons need. */
QSpinBox,
QDoubleSpinBox,
QDateEdit,
QTimeEdit,
QDateTimeEdit {
    padding-right: 26px;
}

QSpinBox::up-button,
QSpinBox::down-button,
QDoubleSpinBox::up-button,
QDoubleSpinBox::down-button,
QDateEdit::up-button,
QDateEdit::down-button,
QTimeEdit::up-button,
QTimeEdit::down-button,
QDateTimeEdit::up-button,
QDateTimeEdit::down-button {
    background-color: transparent;
    border: none;
    subcontrol-origin: border;
    width: 20px;
}

QSpinBox::up-button,
QDoubleSpinBox::up-button,
QDateEdit::up-button,
QTimeEdit::up-button,
QDateTimeEdit::up-button {
    subcontrol-position: top right;
    margin: 3px 5px 0px 0px;
}

QSpinBox::down-button,
QDoubleSpinBox::down-button,
QDateEdit::down-button,
QTimeEdit::down-button,
QDateTimeEdit::down-button {
    subcontrol-position: bottom right;
    margin: 0px 5px 3px 0px;
}

QSpinBox::up-arrow,
QDoubleSpinBox::up-arrow,
QDateEdit::up-arrow,
QTimeEdit::up-arrow,
QDateTimeEdit::up-arrow {
    image: url(${assets}/chevron-up.svg);
    width: 10px;
    height: 10px;
}

QSpinBox::down-arrow,
QDoubleSpinBox::down-arrow,
QDateEdit::down-arrow,
QTimeEdit::down-arrow,
QDateTimeEdit::down-arrow {
    image: url(${assets}/chevron-down.svg);
    width: 10px;
    height: 10px;
}

/* A closed combo box is an action affordance, not a text field — §6.3. The
   arrow is left to the base style: overriding it here is how ports lose it. */
QComboBox {
    background-color: transparent;
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-small")};
    color: ${t("accent")};
    font-weight: 500;
    min-height: 16px;
    padding: 7px 11px;
}

QComboBox:hover,
QComboBox:on {
    border-color: ${t("accent")};
}

QComboBox:focus {
    border: 2px solid ${t("accent")};
    padding: 6px 10px;
}

QComboBox:disabled {
    border-color: ${half("border-default")};
    color: ${half("accent")};
}

/* The open list is a normal readable surface, whatever the closed control does. */
QComboBox QAbstractItemView {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-default")};
    color: ${t("text-body")};
    padding: 5px;
    selection-background-color: ${t("surface-navigation-hover")};
    selection-color: ${t("text-heading")};
}

/* ---------- toggles — §6.2: the boundary is the control, so it clears 3:1 ---------- */

QCheckBox,
QRadioButton {
    color: ${t("text-body")};
    spacing: 8px;
}

QCheckBox::indicator,
QRadioButton::indicator {
    width: 16px;
    height: 16px;
}

QCheckBox::indicator:unchecked        { image: url(${assets}/check-off.svg); }
QCheckBox::indicator:checked          { image: url(${assets}/check-on.svg); }
QCheckBox::indicator:indeterminate    { image: url(${assets}/check-mixed.svg); }
QRadioButton::indicator:unchecked     { image: url(${assets}/radio-off.svg); }
QRadioButton::indicator:checked       { image: url(${assets}/radio-on.svg); }

QCheckBox::indicator:unchecked:disabled     { image: url(${assets}/check-off-disabled.svg); }
QCheckBox::indicator:checked:disabled       { image: url(${assets}/check-on-disabled.svg); }
QCheckBox::indicator:indeterminate:disabled { image: url(${assets}/check-mixed-disabled.svg); }
QRadioButton::indicator:unchecked:disabled  { image: url(${assets}/radio-off-disabled.svg); }
QRadioButton::indicator:checked:disabled    { image: url(${assets}/radio-on-disabled.svg); }

QCheckBox:disabled,
QRadioButton:disabled {
    color: ${half("text-body")};
}

/* ---------- lists, trees, tables — §6.5 ---------- */

QAbstractItemView {
    alternate-background-color: ${t("surface-secondary")};
    outline: none;
    selection-background-color: ${rowSelected};
    selection-color: ${t("text-heading")};
}

QAbstractItemView::item {
    min-height: 22px;
    padding: 3px 8px;
}

/* A row of data hovers with the secondary surface, §6.5. */
QAbstractItemView::item:hover {
    background-color: ${t("surface-secondary")};
    color: ${t("text-heading")};
}

/* A selected row of data is tinted, §6.5, never the accent fill. */
QAbstractItemView::item:selected {
    background-color: ${rowSelected};
    color: ${t("text-heading")};
}

/* A selected row you navigate with, such as a file dialog's places, is raised.
   A style sheet cannot draw a shadow on a row, so the card is drawn with a
   hairline instead; every row carries a clear one so selecting moves nothing. */
QSidebar::item,
KFilePlacesView::item {
    border: ${m("border-width")} solid transparent;
}

QSidebar::item:hover,
KFilePlacesView::item:hover {
    background-color: ${t("surface-navigation-hover")};
}

QSidebar::item:selected,
KFilePlacesView::item:selected {
    background-color: ${t("surface-default")};
    border-color: ${t("border-default")};
    color: ${t("text-heading")};
}

/* Inactive selection is left to the palette, which already carries it at 30%
   (§6.5) in its inactive colour group. A :!active rule here would fight it
   rather than help: the style sheet's :active follows widget focus while the
   indent column beside it follows window activation, so the two disagree the
   moment a view is merely unfocused — and the row splits into a pale band with
   a full-strength block welded to its left. One authority, no seam. */

/* Qt paints ::item per cell, not per row, so a radius here cuts a multi-column
   row into one chip per column with a gap at every boundary. Only a view that
   is single-column by construction can carry the row radius; a tree or a table
   takes a square fill and reads as one continuous band. The padding is what
   keeps the rounded ends off the frame, which would otherwise clip them flat. */
QListView {
    padding: 4px;
}

QListView::item {
    border-radius: ${m("radius-small")};
}

QTreeView::item,
QTableView::item {
    border-radius: 0px;
}

/* The indent column is outside ::item, so the style paints it from the palette:
   left alone it fills at full-strength Highlight while the row beside it is the
   30% inactive fill, which reads as a stray block welded to the row. It is held
   transparent in every state instead, so the selection band is exactly the row.
   ::branch honours :selected but not :!active, so matching the fill is not an
   option — only clearing it is.

   Styling ::branch at all is §6.3's hazard in its exact form: the moment there
   is a rule here, the base style stops drawing the expander and the tree loses
   the one control that opens it. That is why the arrows are restated below
   rather than left to Fusion — off the same chevron as the stepper. */
QTreeView::branch:has-children:!has-siblings:closed,
QTreeView::branch:closed:has-children:has-siblings {
    image: url(${assets}/branch-closed.svg);
}

QTreeView::branch:open:has-children:!has-siblings,
QTreeView::branch:open:has-children:has-siblings {
    image: url(${assets}/branch-open.svg);
}

/* On a selected row the arrow takes the row's heading text colour. */
QTreeView::branch:has-children:!has-siblings:closed:selected,
QTreeView::branch:closed:has-children:has-siblings:selected {
    image: url(${assets}/branch-closed-selected.svg);
}

QTreeView::branch:open:has-children:!has-siblings:selected,
QTreeView::branch:open:has-children:has-siblings:selected {
    image: url(${assets}/branch-open-selected.svg);
}

/* Last, and stated at every specificity the arrow rules above reach: Qt resolves
   ::branch by the most specific match, so a plain :selected rule placed first is
   discarded for exactly the rows that have an arrow — which is all of them.
   Transparent is not enough — the base style has already painted the highlight
   underneath by then, so the selected states name the fill they want. */
QTreeView::branch,
QTreeView::branch:hover {
    background-color: transparent;
}

QTreeView::branch:selected,
QTreeView::branch:has-children:selected,
QTreeView::branch:has-siblings:selected,
QTreeView::branch:open:has-children:selected,
QTreeView::branch:open:has-children:has-siblings:selected,
QTreeView::branch:open:has-children:!has-siblings:selected,
QTreeView::branch:closed:has-children:selected,
QTreeView::branch:closed:has-children:has-siblings:selected,
QTreeView::branch:has-children:!has-siblings:closed:selected {
    background-color: ${rowSelected};
}

QHeaderView {
    background-color: transparent;
    border: none;
}

QHeaderView::section {
    background-color: ${t("surface-secondary")};
    border: none;
    border-bottom: ${m("border-width")} solid ${t("border-default")};
    border-right: ${m("border-width")} solid ${t("border-default")};
    color: ${t("text-secondary")};
    font-size: ${m("text-caption")};
    font-weight: 600;
    padding: 6px 12px;
}

/* The header meets the view's 8px frame, so its outer sections carry the same
   corner — a square section against a rounded frame leaves a visible notch. A
   tree's first section is its own top-left corner; a table's is the corner
   button below, because the row header owns that column. */
QTreeView QHeaderView::section:first {
    border-top-left-radius: ${m("radius-default")};
}

QHeaderView::section:horizontal:last {
    border-top-right-radius: ${m("radius-default")};
}

/* The square between the two headers, and the one between the two scroll bars. */
QTableCornerButton::section {
    background-color: ${t("surface-secondary")};
    border: none;
    border-bottom: ${m("border-width")} solid ${t("border-default")};
    border-right: ${m("border-width")} solid ${t("border-default")};
    border-top-left-radius: ${m("radius-default")};
}

QAbstractScrollArea::corner {
    background-color: transparent;
    border: none;
}

QTableView {
    gridline-color: ${t("border-default")};
}

/* ---------- menus — §6.6 ---------- */

QMenu {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-default")};
    color: ${t("text-body")};
    padding: 5px;
}

QMenu::item {
    border-radius: ${m("radius-small")};
    min-height: 20px;
    padding: 6px 24px 6px 9px;
}

QMenu::item:selected {
    background-color: ${t("surface-navigation-hover")};
    color: ${t("text-heading")};
}

QMenu::item:disabled {
    color: ${half("text-body", "surface-default")};
}

QMenu::separator {
    background-color: ${t("border-default")};
    height: 1px;
    margin: 5px 9px;
}

QMenu::icon {
    padding-left: 9px;
}

${held("QToolTip")} {
    background-color: ${t("surface-navigation")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-small")};
    color: ${t("text-heading")};
    padding: 5px 9px;
}

/* ---------- tabs — §6.4: a raised card, marked by lift, text and the accent ---------- */

QTabWidget::pane {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-default")};
    top: -1px;
}

QTabBar {
    background-color: transparent;
    qproperty-drawBase: 0;
}

/* Only the top corners round. The selected tab is marked by an accent
   border-bottom, and a radius on that edge bends the underline up into a U. */
QTabBar::tab {
    background-color: transparent;
    border: ${m("border-width")} solid transparent;
    border-top-left-radius: ${m("radius-default")};
    border-top-right-radius: ${m("radius-default")};
    color: ${t("text-on-navigation")};
    margin: 3px 1px;
    min-height: 20px;
    padding: 4px 10px;
}

QTabBar::tab:hover {
    background-color: ${t("surface-navigation-hover")};
    color: ${t("text-heading")};
}

QTabBar::tab:selected {
    background-color: ${t("surface-default")};
    border-bottom: 2px solid ${t("accent")};
    color: ${t("text-heading")};
}

QTabBar::close-button:hover {
    background-color: ${t("status-danger")};
    border-radius: ${m("radius-small")};
}

/* ---------- scrollbars — §6.8 ---------- */

QScrollBar:vertical,
QScrollBar:horizontal {
    background-color: transparent;
    border: none;
    margin: 0px;
}

QScrollBar:vertical   { width: 10px; }
QScrollBar:horizontal { height: 10px; }

QScrollBar::handle:vertical,
QScrollBar::handle:horizontal {
    background-color: ${t("border-hover")};
    border: 1px solid transparent;
    border-radius: 4px;
}

QScrollBar::handle:vertical   { min-height: 28px; }
QScrollBar::handle:horizontal { min-width: 28px; }

QScrollBar::handle:hover {
    background-color: ${t("text-tertiary")};
}

QScrollBar::add-line,
QScrollBar::sub-line,
QScrollBar::add-page,
QScrollBar::sub-page {
    background: none;
    border: none;
    height: 0px;
    width: 0px;
}

/* ---------- progress, sliders, splitters ---------- */

/* The track is a line on a surface, not a fill on the frame: at
   surface-secondary it is the same colour as the window it usually sits on and
   the unfilled part of the bar disappears. §4.3 sets the 6px height, and §3.6
   puts the value in a label beside the bar rather than inside it — 6px cannot
   hold text, and Qt draws it clipped across the middle if it is left visible. */
QProgressBar {
    background-color: ${t("border-default")};
    border: none;
    border-radius: 3px;
    color: transparent;
    max-height: 6px;
}

QProgressBar::chunk {
    background-color: ${t("accent")};
    border-radius: 3px;
}

QSlider::groove:horizontal {
    background-color: ${t("border-default")};
    border-radius: 3px;
    height: 6px;
}

QSlider::sub-page:horizontal {
    background-color: ${t("accent")};
    border-radius: 3px;
}

/* Sub-controls are drawn by the style sheet, so the palette's disabled ramp
   never reaches them and a locked slider is otherwise identical to a live one. */
QSlider::sub-page:horizontal:disabled {
    background-color: ${half("accent")};
}

QSlider::handle:horizontal:disabled {
    background-color: ${half("surface-default")};
    border-color: ${half("border-control")};
}

QProgressBar::chunk:disabled {
    background-color: ${half("accent")};
}

QSlider::handle:horizontal {
    background-color: ${t("surface-default")};
    border: ${m("border-width")} solid ${t("border-control")};
    border-radius: 8px;
    height: 16px;
    margin: -6px 0px;
    width: 16px;
}

QSlider::handle:horizontal:hover {
    border-color: ${t("accent")};
}

/* Gutters are invisible until grabbed, §6.8. */
QSplitter::handle {
    background-color: transparent;
}

QSplitter::handle:hover,
QSplitter::handle:pressed {
    background-color: ${t("accent")};
}

/* ---------- containers ---------- */

QGroupBox {
    background-color: transparent;
    border: ${m("border-width")} solid ${t("border-default")};
    border-radius: ${m("radius-default")};
    color: ${t("text-heading")};
    font-weight: 600;
    margin-top: 12px;
    padding: 16px;
}

QGroupBox::title {
    color: ${t("text-secondary")};
    font-size: ${m("text-caption")};
    left: 12px;
    padding: 0px 4px;
    subcontrol-origin: margin;
    subcontrol-position: top left;
}

QDockWidget {
    color: ${t("text-secondary")};
    titlebar-close-icon: none;
    titlebar-normal-icon: none;
}

QDockWidget::title {
    background-color: ${t("surface-secondary")};
    border-bottom: ${m("border-width")} solid ${t("border-default")};
    padding: 7px 12px;
    text-align: left;
}

QFrame[frameShape="4"] {
    background-color: ${t("border-default")};
    border: none;
    max-height: 1px;
}

QFrame[frameShape="5"] {
    background-color: ${t("border-default")};
    border: none;
    max-width: 1px;
}
`;
}

/* ---------- write or check ---------- */

const outputs = [];
for (const scheme of ["light", "dark"]) {
    const name = scheme === "dark" ? "Halon-Dark" : "Halon";
    const { qt5, qt6 } = palette(scheme);
    outputs.push([`qt/colors/qt5ct/${name}.conf`, qt5]);
    outputs.push([`qt/colors/qt6ct/${name}.conf`, qt6]);
    outputs.push([`qt/${name}.qss`, stylesheet(scheme)]);
    for (const [file, contents] of Object.entries(indicators(scheme))) {
        outputs.push([`qt/assets/${scheme}/${file}`, contents]);
    }
}

let stale = false;
for (const [relative, contents] of outputs) {
    const outPath = join(root, relative);

    if (check) {
        if (!existsSync(outPath) || readFileSync(outPath, "utf8") !== contents) {
            console.error(`${outPath} is stale — run: node scripts/build-qt.mjs`);
            stale = true;
        }
        continue;
    }

    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, contents);
}

if (check) {
    if (!stale) console.log(`qt: ${outputs.length} files are up to date.`);
    else process.exit(1);
} else {
    console.log(`Wrote ${outputs.length} files under qt/`);
}
