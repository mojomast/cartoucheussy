# Cartouche GitHub Action

Cartouche is a TypeScript GitHub Action and CLI for validating family handwriting transcription packets stored in a repository. It adapts epigraphic transcription habits—diplomatic text, normalized text, lacunae, uncertainty, apparatus notes, and letterform comparison—to family recipe cards, letters, notebooks, captions, and other handwritten sources.

This implementation is intentionally **manual-first**. It does not OCR images and does not authenticate documents. It checks that a repository's transcription JSON makes uncertainty visible and explains doubtful readings with evidence.

## What the action does

Given JSON packet files in a directory such as `.cartouche/`, Cartouche:

1. Reads every `*.json` packet recursively.
2. Preserves line-level diplomatic transcription.
3. Uses supplied normalized text or derives a conservative normalized line for the report.
4. Detects uncertainty tokens such as `[word?]` and alternate readings like `{Mary?}`/`{Mary|Manny?}`.
5. Validates apparatus notes:
   - uncertain readings require an apparatus evidence note;
   - apparatus `lineId` values must resolve to real line IDs;
   - linked letterform IDs must exist.
6. Validates structured letterform observations and computes same-hand confidence hints from repeated features.
7. Emits a Markdown report with diplomatic text, normalized text, apparatus, unresolved questions, confidence summary, and CI pass/fail.

## Repository layout

```text
.cartouche/
  recipe-card.json
.github/workflows/cartouche.yml
```

This repository also includes an example packet at `examples/.cartouche/recipe-card.json`.

## Packet schema

A minimal packet:

```json
{
  "title": "Grandma Mae's Molasses Cookies",
  "source": {
    "objectType": "recipe card",
    "dateEstimate": "circa 1940s",
    "writer": "Mae Thompson",
    "provenanceNote": "Found in the blue kitchen recipe tin.",
    "language": "en"
  },
  "lines": [
    {
      "id": "L1",
      "n": 1,
      "diplomatic": "1 cup [molas?]ses",
      "normalized": "1 cup molasses",
      "confidence": "medium"
    }
  ],
  "apparatus": [
    {
      "id": "A1",
      "lineId": "L1",
      "noteType": "uncertain",
      "rationale": "Stain crosses the loop after 'molas'.",
      "evidenceNote": "The same final-s shape appears in another known word.",
      "linkedLetterforms": ["LF-s-final"]
    }
  ],
  "letterforms": [
    {
      "id": "LF-s-final",
      "writer": "Mae Thompson",
      "grapheme": "final s",
      "confidence": "high",
      "observations": [
        {
          "lineId": "L1",
          "description": "Tall narrow terminal stroke.",
          "features": ["tall terminal", "narrow loop"]
        }
      ]
    }
  ]
}
```

Packets may also group lines under `documents[].lines`; top-level `lines` and nested document lines are both supported.

## Supported transcription tokens

Cartouche recognizes common lightweight epigraphic markup in diplomatic lines:

| Markup | Meaning |
| --- | --- |
| `[word?]` | uncertain reading; requires apparatus evidence |
| `[...]`, `[… 2 words]`, `[illegible]`, `[lost]` | lacuna / illegible span |
| `<supplied>` | supplied editorial text |
| `tsp{teaspoon}` | expansion where diplomatic abbreviation is `tsp` and normalized text is `teaspoon` |
| `{salt|soda?}` | alternate uncertain reading |

The normalized transcription is kept separate. Cartouche may derive a readable normalized line for the report, but it never modifies the source JSON.

## GitHub Action usage

Create `.github/workflows/cartouche.yml` in a repository that contains `.cartouche/*.json` packets:

```yaml
name: Cartouche

on:
  pull_request:
  push:
    branches: [main]

jobs:
  validate-transcriptions:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ./
        with:
          input: .cartouche
          output: CARTOUCHE-REPORT.md
          fail-on-warnings: "false"
      - uses: actions/upload-artifact@v4
        if: always()
        with:
          name: cartouche-report
          path: CARTOUCHE-REPORT.md
```

When using Cartouche from another repository, replace `uses: ./` with the published action reference.

## CLI usage

Install and build locally:

```bash
npm install
npm run build
```

Run against the included example:

```bash
node dist/index.js --input examples/.cartouche --output CARTOUCHE-REPORT.md
```

Options:

```text
-i, --input <dir>          Directory containing Cartouche JSON packets (default: .cartouche)
-o, --output <file>        Markdown report path (default: CARTOUCHE-REPORT.md)
    --fail-on-warnings     Return non-zero when warnings are present
    --quiet                Suppress summary output
-h, --help                 Show help
```

## CI pass/fail rules

The report status is **FAIL** when any validation error exists. Warnings do not fail by default, but `--fail-on-warnings` or action input `fail-on-warnings: "true"` makes warnings fail CI.

Important error checks include:

- packet title is missing;
- packet has no lines;
- line lacks diplomatic text;
- uncertain readings lack apparatus evidence notes;
- apparatus references an unknown line;
- linked letterform IDs do not exist;
- letterform observations reference unknown lines.

Warnings include weak or missing letterform observations and high-confidence uncertain readings that do not link same-hand evidence.

## Development

```bash
npm install
npm run build
npm test
node dist/index.js --input examples/.cartouche --output CARTOUCHE-REPORT.md
```

Tests use Vitest with TypeScript. There is no Python test runner and no Python implementation.

## Files

- `src/index.ts` — CLI entry point used by the composite action.
- `src/cartouche.ts` — domain model, validation, same-hand hints, and report renderer.
- `action.yml` — composite GitHub Action.
- `tests/cartouche.test.ts` — TypeScript tests.
- `examples/.cartouche/recipe-card.json` — sample family handwriting transcription packet.
