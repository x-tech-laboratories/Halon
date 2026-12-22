# Halon for the web

An implementation of [THEME-DESIGN-GUIDE.md](../THEME-DESIGN-GUIDE.md) for web pages, the one the X-apps draw their
dashboards with. Published as `@x-tech-laboratories/halon`.

```
web/
  _tokens.css        Layer 1 — SOURCE. The token sheet, naming the sheet's colours and metrics as @name.
  halon-tokens.css   GENERATED. _tokens.css with every @name filled in, light and dark.
  halon.css          Layer 2 — SOURCE. Every component rule. No colours.
  site.css           SOURCE. The insides of a page built with X-Libs' `x-libs-site`: article, outline, hero, code. No colours.
  fonts/             VENDORED. Noto Sans from Fontsource, its SIL Open Font License and the manifest the build reads.
```

`halon-tokens.css` is written by `scripts/build-web.mjs` from `_tokens.css` and the same
`halon.otheme.json` token sheet that drives the other ports. The build also fails if a colour literal appears in
`halon.css` or `site.css`.

```sh
node scripts/build-web.mjs           # regenerate halon-tokens.css
node scripts/build-web.mjs --check   # fail if the output is stale
```

The colours only the web uses, the chart series, the info status and the solid fills, are literal in `_tokens.css`.
The web app's own layout values (top bar height, sidebar width, table header and cell padding, layers) are in the
sheet's `vendor.x-app` group; the measure and the letter spacings are literal in `_tokens.css`.

On a phone (700px and narrower) the sidebar is a menu that slides in under the top bar. It takes the screen's height
however few rows it holds, its rows scroll and its foot stays at the bottom, and while it is open a swipe scrolls the
menu, never the page behind it.

## Noto Sans

`fonts/` holds Noto Sans from [`@fontsource-variable/noto-sans`](https://fontsource.org/fonts/noto-sans), copied
unchanged: one variable file per script for upright and one for italic, each covering every weight from 100 to 900.
The scripts are Latin, Latin Extended, Vietnamese, Greek, Greek Extended, Cyrillic and Cyrillic Extended, about 730 kB
in all; a page downloads only the files for the characters it shows. Devanagari, CJK, Arabic, Hebrew and other scripts
are not bundled and use the system's fonts. `font-display: fallback` waits a moment for the bundled file, which loads
at once, so text neither flashes the fallback font nor stays hidden.

The fonts are under the [SIL Open Font License 1.1](fonts/OFL.txt), which lets them ship inside this GPL package as
separate files; the package's licence is `GPL-3.0-or-later AND OFL-1.1`. To take a newer release:

```sh
npm pack @fontsource-variable/noto-sans@<version> && tar xzf fontsource-variable-noto-sans-<version>.tgz
node scripts/vendor-fonts.mjs package    # copy the files, the licence and noto-sans.json into web/fonts/
node scripts/build-web.mjs               # rewrite the @font-face rules in halon-tokens.css
```

`build-web.mjs --check` fails when a font file no longer matches the checksum in `noto-sans.json`.

## Use

```ts
import "@x-tech-laboratories/halon/halon-tokens.css";
import "@x-tech-laboratories/halon/halon.css";
```

The dark scheme follows the system, and `data-theme="light"` or `data-theme="dark"` on `<html>` overrides it. `data-density="compact"`,
`"normal"` or `"comfortable"` on `<html>` or `.layout` sets the row height and table cell padding. The
widgets in `@x-tech-laboratories/x-libs` build the markup these rules style.

The font is Noto Sans, and it ships in this package: `halon-tokens.css` declares it from the files in `fonts/`, so a page
that imports the tokens draws in Noto Sans with no font package of its own and no network. A bundler such as Vite copies
the files into the build, and a plain `<link>` to `halon-tokens.css` finds them beside it. Text that the bundled files do
not cover falls back to the system's interface font. Code, paths and other monospace text use the system's monospace font.

`follows-host-theme` on `<html>` swaps the tokens for the colours a host page hands over as `--sidebar-*`
variables, such as the Linux sidebar. An item's own colour, such as a tag's, reaches `.chip.has-color`,
`.has-tint` and `.color-dot` through `--item-color`.

On a `body.contained` page, `fills` on one child of `main` (or of `.main-pane` beside a side pane), such as a board
under the page's heading, toolbar and a short panel, makes it take the height left and scroll by itself while the blocks
above it stay put, spaced by the gap; a wrapper between `main` and that child is marked `fills` too. The block right
under the page's heading keeps no gap above it, so the toolbar sits where it does on a page without `fills`. On a phone
(640px wide or less) nothing is held still: the blocks keep their gap but the page scrolls as a whole and the child takes
the height it needs. `.panel.compact` sits
tight around its head and rows, its head scrolling with it. A `.board` lines up with the page's heading and keeps no
margin of its own; one that is its own surface, such as a board filling a pane edge to edge, takes `inset` for a margin
inside it. A `.board-card-title` with nothing after it, or only an empty `.board-card-meta`, keeps no gap under it. A `.board-card` takes `tone-edge-bad`, `tone-edge-warn` or
`tone-edge-good` as an edge on its left in that tone, and a `.check` switch in a `.toolbar` is as tall as the controls
beside it.

A settings row (`.setting-row`) puts its control at the row's right edge, as wide as its own content; a field of free
text keeps 20rem. `label-above` puts the control below its label and the description (`.setting-hint`) under it, as in
a form. A row's description shows two lines at most, cut with an ellipsis. A stepper in a row has square − and + and a
number field `--number-chars` characters wide, set by X-App from the number's range; the unit box joined after it is as
wide as its word; at 0 a stepper X-App marks `.zero-word` shows its zero word with the unit box hidden, as wide as at any
other number. Only a row of a `.setting-text` and one control is laid out so: a row with no `.setting-text`, such as an
entry of an app's list editor, or with several controls keeps two columns its fields fill, a switch, a button or row
actions at the end. A `list` row gives its table or long text the row's whole width under its name and description. On
a phone a segmented button wider than its row shrinks its members to the row's width, each label wrapping and centred,
all as tall as the tallest; one that fits keeps each member as wide as its label. A
closed select draws its chevron with gradients, so a page that allows no `data:` images still
shows it. A `button.off-on` with `role="switch"` and two `span` halves is the Off/On switch, 88px. A
`.form-section-card` draws one line between every two neighbouring sections inside it, whatever kind each is, so a row
inside one draws no line of its own.

A `.card-grid` holds X-Libs' `CardGrid`: each `.card-grid-item` is a card the reader moves by its `.card-grid-handle` and
resizes from its corner, with react-grid-layout's placeholder drawn as a dashed accent outline; `.is-phone` lists the
cards in a column.

X-App's `ListedField` (`web/react/suggestions`) is a `.listed-field`: its suggesting field with the values its source
lists, or why there are none, close under it in a small muted line, and it narrows with its column rather than widening it.

X-Libs' `Dashboards` puts its tabs and buttons in a `.tab-row` and each card in a `.card-grid-item` as a
`.dashboard-card`: a `.dashboard-card-head` with its `.dashboard-card-title` and menu over a `.dashboard-card-body` that
takes the height left. A `.chart` in that body drops its own frame and caption and scales its drawing to the card's
height as well as its width, a donut and a treemap fill it too, and on a phone each takes its own height again; a chart
outside a dashboard card is unchanged. `.dashboard-number` shows one figure in `.dashboard-number-value`, sized by the
card's width, over a `.tile-label`, and a `.share-legend` under a chart names its splits. The chart editor's
`.dashboard-editor` puts its form beside a `.dashboard-preview` card, under it below 900px; a `.dashboard-editor-pair`
lines the controls of one setting up in a row that wraps, and each `.dashboard-condition` in its `.dashboard-conditions`
holds such a row with its remove button beside it.

A file's change, as X-App's `FileDiff` and `EditDiff` draw it, is a `table.diff-lines` in a `.diff-scroll`, `diff-split`
for old beside new or `diff-unified` for one column, with `.diff-number`, `.diff-mark` and `.diff-text` cells. A row or
cell marked `diff-removed` or `diff-added` is tinted in the danger or success tone, a `.diff-word` inside it (a `<mark>`)
tinted again for the words that changed, and `diff-empty` greys the side a line is missing from; `.diff-hunk` and
`.diff-fold` rows are a quiet band across the table. `.diff-counts` colours its `.diff-count-added` and
`.diff-count-removed`. `.file-tree` holds a filter box over a scrolling tree. An agent's transcript is a `.transcript`
log in a `.transcript-frame`, with `.transcript-step` rows, `.transcript-user` messages on a quiet card,
`.transcript-permission` and `.transcript-tool.failed` taking a `tone-edge-*` edge, `.transcript-code` for inputs and
results, `.transcript-jump` back to the latest and the `.transcript-message` box under it.

## Use with the X-Libs site framework

A site built with `x-libs-site` from `@x-tech-laboratories/x-libs` is drawn in the apps' own `Shell`, so it takes the
tokens, the widget sheet and the site sheet, in that order, through its `css` setting:

```ts
css: [
  "@x-tech-laboratories/halon/halon-tokens.css",
  "@x-tech-laboratories/halon/halon.css",
  "@x-tech-laboratories/halon/site.css",
],
```

The site sheet lays out the article with its outline in a column beside it (folded above it on a narrower window), the
landing page's hero, cards, asides, the previous and next links and the sidebar's groups, each folding from an arrow before its label and linking to its own page, and colours code through
the `--shiki-*` variables Shiki's CSS-variables theme writes, so code follows the scheme.

## Publish

A release is a version bump in `package.json` merged into `main`: the Publish Halon workflow then publishes that version from CI with npm
provenance, through npm's trusted publishing for this repository.
