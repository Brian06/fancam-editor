# Fancam editor

Adds a watermark to concert videos and exports them for Instagram, TikTok and YouTube, in the browser.
Astro, TypeScript, Tailwind CSS v4 and Mediabunny. One Cloudflare Pages function writes captions with
Gemini. The README has the details.

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Checks

| Command | What it does |
|---|---|
| `pnpm exec astro check` | Types |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm build` | Build into `dist/` |

CI runs all three. There is no linter, formatter or end-to-end suite, so try changes to the editor and
the export in a browser with a short video, and say in the pull request what you couldn't test.

## Standards

- **The video never leaves the device.** Don't upload it, or any frame of it, anywhere.
- `GEMINI_API_KEY` and `TURNSTILE_SECRET_KEY` stay in `functions/` and `src/server/`. Anything starting
  with `PUBLIC_` is visible to everyone.
- The captions endpoint costs money: keep its Turnstile check, input limits and validation.
- Logic with no DOM goes in `src/lib/` and gets unit tests in `tests/`. DOM work goes in `src/scripts/`,
  and encoding in `src/workers/`.
- Works on phones and in Safari as well as Chrome, in light and dark, and by keyboard.
- New logic gets a test, and a bug fix gets a regression test.

## Git

- Never commit to `main`. Branch from it as `<type>/<issue>-<slug>`, for example `fix/12-empty-search`.
  Without an issue, drop the number. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`,
  `chore`, `ci`.
- Commit subjects are short imperative sentences. The body says why.
- Pull requests use the shared template. Its **Changelog** section becomes the release notes, so write
  it for the people who use the project, or `- None`.

## Agent tooling

- `/work-on-issue <number>` takes a GitHub issue to a reviewed pull request. The skill and its
  reviewers come from [Brian06/.github](https://github.com/Brian06/.github): change them there, not here.
- Installed skills are in `.agents/skills/`, linked from `.claude/skills/` and pinned in
  `skills-lock.json`. Don't edit them by hand.
- Throwaway scripts go in `.tmp/`, which git ignores. Delete them when you're done.
- `minimumReleaseAge` in `pnpm-workspace.yaml` blocks package versions less than a day old. Don't
  lower it or add exclusions without asking.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)
