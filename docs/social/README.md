# Social assets

One source, `sentra-card.html`, renders every card (`?theme=light|dark`, `&h=<px>`). Nothing else to edit.

| Output | What it is | Rebuild |
|---|---|---|
| `sentra-share-card.png` | 1200×630 light: README (light theme) and the website Open Graph image (`website/static/img/social-card.png`, kept byte-identical) | `./docs/social/build-social-card.sh` |
| `sentra-share-card-dark.png` | 1200×630 dark twin for the README `<picture>`. **Not** copied to the website | same script |
| `sentra-social-card.jpg` | 1600×900 (16:9) dark card for LinkedIn and X | same script |
| `sentra-hero-dark.jpg` | 2400×1260 dark hero, also the GitHub social preview upload | `./docs/social/build-hero-dark.sh` |

Needs Google Chrome and macOS `sips`. Override the browser with `CHROME=/path/to/chrome`.

```bash
./docs/social/build-social-card.sh
cmp docs/social/sentra-share-card.png website/static/img/social-card.png   # must be identical
```

## Palette

The cards use the Sentra mark's gradient (`#ff5a15` → `#ff2d78` → `#7a5cff`) for the wordmark accent and the background wash,
and the console's blue (`#0a84ff` dark, `#0071e3` light) for the primary action. Light text `#1d1d1f`, dark text `#f5f5f7`.
Type is SF Pro / Helvetica Neue with Menlo for labels. The run and approval cards are illustrative, not a screenshot.

Copy follows [docs/POSITIONING.md](../POSITIONING.md) and the project README.

## GitHub social preview

The repository's "Social preview" image (Settings → Social preview) cannot be set through the API or `gh`. After
merging a redesign, upload `docs/social/sentra-share-card.png` there by hand.
