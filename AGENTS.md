# Instructions for AI agents

This repository holds the X-Tech Laboratories themes: Halon in `halon/` and the Joplin White Theme in
`joplin-white/`. Read `README.md` first, then the README of the theme you are changing.

## Setup and checks

- `nix develop` at the repository root gives the toolchain.
- `nix build .#<package>` must succeed for every package you touch; CI builds them all with `nix flake check`.
- For Halon, `nix run .#build -- --check`, `nix run .#audit` and `nix run .#lint` must pass.

## Rules

- Halon follows `halon/THEME-DESIGN-GUIDE.md`. A colour or a metric is decided in `halon/halon.otheme.json`
  and nowhere else. `_tokens-*.css` is generated from it.
- Never hand-edit a generated file; change the tokens or the build script under `halon/scripts/`, then run `nix run .#build`.
- Check a visual change by rendering it (`halon-shots`, the preview commands), not only by parsing it.
- Each theme's Nix outputs live in its own `outputs.nix`; the root `flake.nix` only merges them.
- Commit messages follow Conventional Commits and end with an `Assisted-by:` trailer naming the tool.

## X-Tech standards

- Follow the [Application Standard](https://x-tech-laboratories.github.io/standards/application/) and the
  [Design Guidelines](https://x-tech-laboratories.github.io/standards/design/), whose source is `src/content/docs/standards/`
  in [x-tech-laboratories.github.io](https://github.com/x-tech-laboratories/x-tech-laboratories.github.io). Ask before
  changing either, since a change applies to every X-app.
- Use [X-App](https://github.com/x-tech-laboratories/X-App) and [Halon](https://github.com/x-tech-laboratories/Halon)
  before writing your own code: check the module table in the X-App README first.
- A feature another app could use belongs in X-App, or Halon for styling, with tests and a README row. If that is out
  of reach, open an issue for it in X-App.
