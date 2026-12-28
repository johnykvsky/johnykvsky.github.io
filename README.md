# Johny Kvsky DevTools

Small browser-based developer tools for common data formats and identifiers.

Demo: [https://johnykvsky.github.io][link-demo]

## Tools

- **JSON Formatter**: validate, format, and minify JSON. Keeps big numbers, key order, and duplicate keys intact, and reports the line and column of errors. Clean removes invisible characters without touching other Unicode text.
- **JSON Compare**: compare two JSON documents with highlighted differences and a change list. Matches up array items, so one inserted item is one change.
- **Base64 Encoder / Decoder**: encode and decode text and files (up to 20 MB), in standard or URL-safe Base64.
- **JWT Encoder / Decoder**: decode tokens, inspect claims and time status, verify signatures, and sign tokens.
- **UUID Generator**: generate up to 1000 UUID v4 or v7 values at once, and inspect UUID v1-8, nil, and max values.
- **Timestamp Converter**: convert Unix seconds, milliseconds, microseconds, and nanoseconds to dates and back, in any time zone.

The site also has a page about [Rust apps for Linux](apps/index.html). Its screenshots are not stored for offline use. The CI badges are loaded live from GitHub and show the latest run on `main`. The version badges are loaded live from shields.io and show the latest GitHub release.

## Design Goals

- Pure vanilla JavaScript, with no framework and no build step.
- Browser-only processing. A Content Security Policy on every page blocks scripts from making network requests.
- Works offline after the first visit, and can be installed as an app.
- Lightweight responsive CSS, with light and dark themes that follow the system by default.

Needs a browser from mid-2024 or later (for the CSS `light-dark()` function). Ed25519 needs a more recent one.

## JWT Support

| Algorithms | Verify with | Sign with |
|---|---|---|
| `HS256`, `HS384`, `HS512` | Secret or JWK | Secret or JWK, of at least 256, 384 or 512 bits (RFC 7518) |
| `RS256`-`RS512`, `PS256`-`PS512`, `ES256`-`ES512`, `EdDSA` (Ed25519) | PEM public key, JWK or JWK Set | PEM PKCS#8 private key or private JWK |
| `none` | - | Unsigned |

Encrypted tokens (JWE) are not supported.

## Development

Shared code is in `assets/toolkit/`: `tool.css`, `tool.js` (navigation, theme, copy), `json.js` (JSON parser) and `theme.js`.

When adding a tool, add it to `index.html`, to the list in `assets/toolkit/tool.js`, and to `PAGES` in `sw.js`. Files that are not listed in `sw.js` are not available offline.

When adding a Rust app, add it to `apps/index.html` and, as a `data-search-only` card, to `index.html`, so the search finds it. Its CI badge expects a `ci.yml` workflow and a `main` branch, and its version badge expects a published GitHub release.

Run the tests, which load each tool's real page and scripts into a small fake DOM:

```sh
node tests/smoke.js
```

## License

The MIT License (MIT). See [LICENSE.md](LICENSE.md).

[link-demo]: https://johnykvsky.github.io
