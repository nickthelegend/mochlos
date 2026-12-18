# Mochlos art (v2, Dec 17 2026)

One render set in one material language: glossy white porcelain, polished and bead-blasted stainless steel, and
ultramarine anodised aluminium (#2e3cf6) for every pivot and accent, lit by soft cool daylight. It matches the UI's
porcelain-steel ground (#e6e9f2) and its single ultramarine accent. All images are original 3D renders made for
Mochlos with the Codex CLI image tool (model gpt-6.2-astra); they are renders, not photos, and contain no text, logos
or real brands. Full prompts: `apps/web/public/art/PROMPTS.md`.

| File | Subject | Used in |
|---|---|---|
| `hero.webp` (976x874) | Porcelain lever on a steel fulcrum with an ultramarine pivot, lifting a steel disc | Landing hero, OG card |
| `3x.webp` | Lever angled up, three ultramarine discs on its tip | 3x XLM fund card, row glyph, closing CTA |
| `inverse.webp` | Lever angled down, pressing a steel disc onto an anvil | -2x XLM fund |
| `gold-2x.webp` | Lever lifting two small gold ingots | 2x Gold fund, gold note market |
| `cap.webp` | Lever stopped by an ultramarine hard-stop block | Capped note card, payoff card, note markets |
| `rebalance.webp` | Beam balanced level with equal weights | Controller card, protections row |
| `no-liq.webp` | Lever resting on a stop block | Wind-down row, error states |
| `empty.webp`, `ui/empty-dome.webp` | Empty porcelain tray with an ultramarine rim | Empty states, 404 |
| `ui/setup-lock.webp` | Porcelain padlock, ultramarine shackle | "Setup required" states (Pyth Pro key, agent server) |
| `ui/oracle-beacon.webp` | Steel tower with an ultramarine lens | Stale-oracle states |
| `ui/dial-knob.webp` | Porcelain dial with one ultramarine index line | Loading states, ticket seam |
| `ui/vault.webp` | Porcelain safe with a round ultramarine door | Writer vault meter |
| `ui/keeper-crank.webp` | Steel hand crank with an ultramarine grip | Keeper crank bars |
| `ui/ripcord.webp` | Porcelain T-handle on an ultramarine cord | Ripcord row |
| `ui/agent-puck.webp` | Porcelain puck with an ultramarine light ring | Keeper agent console |
| `mark-512.png`, `mark-128.webp` | Ultramarine fulcrum with a level beam on a navy tile | Favicon, top bar, footer |
| `og.jpg` (1200x630) | Hero render with the claim, composed in HTML | Social card |

Sizes: every WebP is under 40 KB (cutouts trimmed to their alpha box and resized to 640 px). Sources (PNG, 1024 px)
live outside the repo in `grokbot/assets-gen/mochlos-v2-ui/`.

## More art (Dec 18 2026)

22 more renders from the same tool and model, in the same material set and with the same rules (no text, logos, real
brands or people). They live in `apps/web/public/art/more/`. Cutouts are trimmed to their alpha box and fit in 512 px
(16 to 38 KB each). The bench banner is 1536x440 (20 KB). Prompts: the "More art" section of
`apps/web/public/art/PROMPTS.md`. Sources (PNG, 1024 px) are outside the repo, with the generation log.

| File | Subject | Used in |
|---|---|---|
| `more/perp-snap.webp` | Lever beam snapped past its fulcrum, its steel disc slid off | Landing problem band, "A 3x perp over a wick" rail (the note rail uses `cap.webp`) |
| `more/fund-token.webp` | Porcelain share coin with an ultramarine inset and a tiny lever emblem | Landing how-it-works "fund" item, mint/redeem receipt, Docs "How funds work" |
| `more/note-capsule.webp` | Sealed porcelain capsule, ultramarine end caps, steel band | Notes page header, how-it-works "note" item, note receipt, Docs "How notes work" |
| `more/note-settled.webp` | Opened capsule, end cap aside, a steel disc rolled out | Empty "Settled" tabs (Notes, note market) |
| `more/funds-rack.webp` | Three small levers on a steel rail (up steep, down, up) | Funds page header |
| `more/stock-index.webp` | Porcelain bar-chart blocks with an ultramarine top block | Stock note pages (header, setup payoff card), stock "Setup required" rows |
| `more/vault-open.webp` | Porcelain safe, round ultramarine door open, empty inside | Vault "No open liabilities" state |
| `more/premium-coins.webp` | Porcelain dish with a stack of steel coins | Vault "Premium income" card title, vault receipt |
| `more/stopwatch.webp` | Porcelain stopwatch, ultramarine crown and hand, blank dial | Keeper "Open notes and their expiry" card title |
| `more/log-tape.webp` | Porcelain spool unwinding blank ultramarine tape | Keeper log title, landing "Last on chain", empty log tabs |
| `more/agent-chat.webp` | Two speech-bubble pebbles, porcelain and ultramarine | Keeper agent intro (agent online, no messages), Docs "Agent and keeper" |
| `more/error-jammed.webp` | Two steel gears stopped by an ultramarine wedge | Error state cards |
| `more/lost-pivot.webp` | Beam lying apart from its empty fulcrum, pivot pin rolled out | 404, "No such fund", "No such market" |
| `more/caliper.webp` | Steel caliper with porcelain grips closed on a porcelain cube | Landing comparison section |
| `more/chain-link.webp` | Porcelain, steel and ultramarine links | Landing "Every contract, with a link.", Docs "Contracts on testnet" |
| `more/loupe.webp` | Porcelain loupe with an ultramarine ring and a steel pin | Landing FAQ ("What this is not.") |
| `more/risk-gauge.webp` | Porcelain pressure gauge, blank dial, ultramarine needle | Docs "Risks" |
| `more/credit-blocks.webp` | Porcelain and steel blocks topped by an ultramarine cube | Docs "Prior art and credit" |
| `more/wallet-plug.webp` | Porcelain puzzle-piece connector (generic, no Freighter logo) | Wallet sheet, Freighter option |
| `more/wallet-key.webp` | Porcelain key with an ultramarine bow | Wallet sheet, testnet burner option |
| `more/faucet-tap.webp` | Steel tap with an ultramarine handle dropping a steel coin | Wallet sheet, "Get 300 XLM of USDC" |
| `more/docs-bench.webp` | Porcelain bench carrying lever, capsule, safe, crank and dial | Docs header (in a bezel card) |

Motion: the larger new pieces (page heads, section asides, rails, FAQ, docs spots, agent intro) use the existing
`.float` drift; small icons stay still. Everything is static under `prefers-reduced-motion`, through the global rule
in `tokens.css`.
