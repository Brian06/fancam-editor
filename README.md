# Fancam editor

Add your name to a concert video and get the right files for Instagram, TikTok and YouTube. Video editing happens in your browser.

## Features

**Watermark**

- 4 looks (Shadow, Outline, Sticker, Tape), 3 fonts, any color, adjustable size and opacity
- Drag it, move it with the arrow keys, or pick one of 9 spots
- A bigger view plays the video almost full screen with your watermark on it
- Overlays show where Instagram, YouTube and TikTok put their own controls

**Export**

| | Instagram and TikTok (one shared file) | YouTube |
|---|---|---|
| Picture | H.264, shorter side up to 1080 px | Source size |
| Length | Up to 2:59. Longer videos lose the beginning or the end, your choice | 59 s parts, equal parts, or the full video |
| Extras | | Optional "Part 1/5" label on watermarked files |

Each app can get a version with the watermark, without it, or both.

- Watermarked files are re-encoded, and HDR becomes standard color.
- Files without a watermark keep the original picture quality when no re-encoding is needed. YouTube files always do. Instagram and TikTok files do when the source is H.264, at most 1080p and no longer than 2:59. If nothing needs to change, the app tells you to upload your original file instead of making a copy.
- Exact-quality cuts can only start on a key frame, so their parts may differ slightly from the watermarked ones.

**Captions**

A title, description and 5 hashtags, in Spanish, English or both, written by Google Gemini from the details you type.

## Privacy

- Your video stays on your device.
- Only the text in the caption form is sent to Google Gemini. On the free tier, Google [may use it to improve its products](https://aistudio.google.com/docs/pricing).
- Cloudflare Turnstile loads on the captions step to check that you're not a bot.
- Your settings are saved in your browser's local storage.

## Browser support

Use a recent Chrome or Edge on a computer for the best results. Safari on a Mac may also work. Browsers without a folder picker prepare each file first, then you save it with a button. On phones that button opens the share sheet, where you can save to your photos. Files over 300 MB are downloaded instead.

On iPhone, picking from Photos can be slow because iOS copies and may convert the video before the page receives it. Picking from Files is usually faster. Private tabs may not be able to store exported files.

## Getting started

You need Node.js 22.23.4 or newer and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev
```

Open the address shown in the terminal, usually <http://localhost:4321>. The editor and export work without any setup. Captions need an API key.

## Captions setup

1. Create a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
2. Copy the example file (`-n` keeps an existing `.env`):

   ```sh
   cp -n .env.example .env
   ```

3. Add your key after `GEMINI_API_KEY=`. Never commit `.env`.

| Variable | Needed | What it is |
|---|---|---|
| `GEMINI_API_KEY` | For captions | Your Gemini API key |
| `GEMINI_MODEL` | No | Model to use. Default: `gemini-3.5-flash-lite` |
| `TURNSTILE_SECRET_KEY` | In production | Secret key from Cloudflare Turnstile |
| `PUBLIC_TURNSTILE_SITE_KEY` | In production | Site key from Cloudflare Turnstile |

Leave both Turnstile variables empty on your computer. The dev server uses Cloudflare's test keys.

Your request limits are shown on the [AI Studio rate limit page](https://aistudio.google.com/rate-limit). One caption request usually makes one Gemini call, or two if the first answer is rejected.

## Deploying to Cloudflare Pages

1. In the Cloudflare dashboard, open **Workers & Pages**, choose **Create application**, then **Continue to Pages** (or **Get started**) at the bottom. If the form asks for a deploy command, you're in the Workers setup instead.
2. Import this repository and use these settings:

   | Setting | Value |
   |---|---|
   | Production branch | `main` |
   | Build command | `pnpm build` |
   | Build output directory | `dist` |
   | `NODE_VERSION` variable | `22.23.4` |
   | `PNPM_VERSION` variable | `12.25.1` |

3. After the first deploy, create a Turnstile widget with your `*.pages.dev` address as its hostname, for example `my-project.pages.dev`. Subdomains are included, so it covers staging too.
4. In the project's **Settings**, under **Variables and Secrets**, add `GEMINI_API_KEY` and `TURNSTILE_SECRET_KEY` as encrypted secrets and `PUBLIC_TURNSTILE_SITE_KEY` as a plain variable. Add them for both Production and Preview.
5. Deploy again. New values only apply to new deployments.

Cloudflare serves [`functions/api/captions.ts`](functions/api/captions.ts) at `/api/captions`. Without both secrets, that endpoint returns 503 and the rest of the app keeps working.

### Staging

Every branch other than `main` gets its own preview. Push to a `staging` branch to update `https://staging.<project>.pages.dev`:

```sh
git switch -c staging   # first time only, then: git switch staging
git push -u origin staging
```

When it looks right, merge `staging` into `main` to publish it. Preview links are public to anyone who has them, but search engines are told not to index them. To limit access, turn on the access policy in the project's general settings. Staging shares the Gemini request limit with production if both use the same key.

## Changelog, releases and pull requests

New pull requests start from a template with a **Changelog** section. When one is merged into `main`, [a GitHub Action](.github/workflows/changelog.yml) adds that section to [CHANGELOG.md](CHANGELOG.md) and creates a [release](https://github.com/Brian06/fancam-editor/releases) with the same notes. Empty sections are left out, and the PR link is added automatically. Write "- None" to skip the entry. Cloudflare doesn't build the changelog commit again.

Pull requests also run the type check, tests and build.

The template and the actions are shared by several projects and live in [Brian06/.github](https://github.com/Brian06/.github), which explains how to use them elsewhere.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Start the dev server, including the captions endpoint |
| `pnpm build` | Build the site into `dist/` |
| `pnpm preview` | Preview the built site (captions don't work here) |
| `pnpm test` | Run the unit tests |

## Project layout

```
functions/api/   Cloudflare Pages endpoint for captions
src/components/  Welcome and editor screens
src/lib/         Default settings, video info, watermark, splitting, quality and caption rules
src/scripts/     Browser code for the editor, export queue and captions
src/server/      Caption request handling and the Gemini client
src/workers/     Video export in a Web Worker
tests/           Unit tests
```

Built with [Astro](https://astro.build), [Tailwind CSS](https://tailwindcss.com) and [Mediabunny](https://mediabunny.dev).

## License

[MIT](LICENSE)
