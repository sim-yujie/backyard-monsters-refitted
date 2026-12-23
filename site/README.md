# bymrevamped.com

The public website for Backyard Monsters Revamped: landing page, changelog, guides, support and credits. The game itself is in `web/` and lives at play.bymrevamped.com; this folder is a separate Astro project and nothing in `web/` depends on it.

```sh
cd site
bun install
bun run dev      # local preview at http://localhost:4321
bun run build    # Vercel deployment output in .vercel/output/
```

Vercel uses the Astro preset with `site` as the root directory and `bun run build` as the build command. Leave the Output Directory setting on its default so the Astro adapter can deploy the homepage function alongside the static pages.

The homepage fetches the weekly player count from the game API when it renders. Set `PLAYER_COUNT_URL` to a different endpoint for local testing. The endpoint returns JSON with an `active7` count.

## Adding content

- **Changelog entry:** add `src/content/changelog/<yyyy-mm-dd>-<short-name>.md` with `title` and `date` in the front matter, then plain Markdown. Newest entries show first; the home page lists the latest two. Give a big update pictures: add its "What's new" cards (`web/src/data/changelog/`) to `src/data/updates.json` under the same file name, with the pictures in `public/images/updates/`. The full text then folds away under them.
- **Guide:** add `src/content/guides/<address>.md` with `title`, `description`, `topic` (one of the names in `src/data/topics.ts`), `order` (reading order across all topics), `updated` (the day you last changed it, `yyyy-mm-dd`; it feeds the sitemap and search data) and optionally `icon` (legacy image metadata). The file name becomes `/guides/<address>/`.
- Either kind can carry `draft: true` to keep it off the built site.

## Search engines

Every page carries structured data (JSON-LD, built from `src/data/schema.ts`) describing the site, and the home page also describes the game, the raid clip and the FAQ. The FAQ questions and answers live in `src/data/faq.ts`, which fills both the visible section and the data. `/sitemap.xml` and `/llms.txt` (a plain summary for AI answer engines) are built from the same settings and guides, so they stay current.

## Settings

`src/config.ts` holds every outside link (game, Patreon, Privacy, Terms). `discordUrl` is the community invite; set it to `""` and every Discord button and link is hidden.

## Images

The shared header uses the yard and two other game views in `public/images/yard/`. Only the selected large image loads. The other views start as thumbnails. The story is at `/three-months/`. The 1200x630 share picture is `public/og.jpg`.

## Turnable models

Each model under `public/models/` has a square WebP poster and a matching binary file. Keep the poster angle in sync with the viewer. The first tap, horizontal drag or keyboard turn imports `turn.ts` and fetches just that model. The canvas draws only on input. The poster also works without JavaScript or WebGL.

The binary format is little-endian. Two uint32 values give the vertex count and index count. Each vertex is 18 bytes, in this order.

- Three signed normalized int16 coordinates, Z up and centred in the unit sphere.
- Three signed normalized int8 normals and a padding byte.
- Four uint8 colour bytes. Alpha selects vertex colour (0) or texture (255).
- Two unsigned normalized uint16 texture coordinates.

Next come uint16 triangle indices and, for textured models, the WebP atlas filling the rest of the file.

The three Sniper Towers are pictures instead, so they match the game exactly: 48 steps rendered from the game's own Blender scene (`art-samples/sniper-3d/sniper3d.py`), turned by `frames.ts`. Their `.bin` is a little-endian uint32 count, the byte length of each WebP, then the WebPs (440 by 800).

## Fonts

Headings and buttons use Titan One. Body text uses Nunito. Both are self-hosted with their SIL Open Font License notices in `public/fonts/`.

## Champions and the two looks

The home showcase and `/champions/<name>/` use the same component. Without JavaScript the portraits link to the five pages and film links open directly. The list, sitemap and llms.txt share the roster in `src/data/champions.ts`. Keep the story and skill strings verbatim from `web/src/game/yard/championStories.ts` and `CHAMPION_ABILITIES` in `web/src/game/events/crystals.ts`. Krampus uses G7 for skills and story, G6 for art. The poster angles for champions live with this data.

Add recordings and stills in `public/film/` before building. Use `<slug>-<skill-id>.mp4` and the matching `.webp` poster. Without a recording the row stays plain text with its game icon. The comparison uses `look-yard-classic.webp` and `look-yard-modern.webp`, plus the matching `look-fight-*` pair when present. Only complete pairs appear. The optional 960 × 540 copies ending in `-small.webp` serve smaller screens and browsers with scripting disabled. Media availability is resolved at build time for both static pages and the home function.
