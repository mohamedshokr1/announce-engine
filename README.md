# announce-engine

Turn a faculty website's announcements into structured data: announcement list → attached PDFs and images → table rows and candidate events → JSON a calendar UI can read.

Built for Arabic (RTL) Egyptian faculty sites, where schedules are published as Word-generated PDFs, scans and phone photos.

## What it does

1. **Collect** — reads a WordPress REST API (`/wp-json/wp/v2/posts`) and pulls the PDF/image links inside each post, falling back to the post's media attachments.
2. **Read documents** — text PDFs through `pdftotext`, scanned PDFs and images through `pdftoppm` + `tesseract` (Arabic). Flags documents with no text layer as scans.
3. **Extract** — finds dates, days, times, halls and sections in prose; parses "day / subjects / date" exam tables into rows; repairs Arabic text that PDFs store in visual order.
4. **Write** — one `data.json` the site can render, plus a local copy of every document.

## Requirements

Node 18+, and for document reading `poppler-utils` and `tesseract-ocr` with the Arabic pack:

```
apt-get install poppler-utils tesseract-ocr tesseract-ocr-ara
```

## Use

```
node bin/cli.js --source aswu-sci --out ../faculty-board
```

Options: `--max-docs 12`, `--max-announcements 24`, `--events prose|table|off`, `--cache .cache`.

## Adding a faculty

Add an entry to `src/sources/faculties.json`:

```json
{
  "id": "sci-example",
  "name": "كلية العلوم – جامعة …",
  "short": "علوم …",
  "site": "https://example.edu.eg/",
  "adapter": "wordpress",
  "options": { "perPage": 100, "pages": 2 },
  "keywordFilter": "امتحان|جدول|محاضر|لجان|إعلان"
}
```

A site that is not WordPress needs a small adapter in `src/sources/`.

## Honest limits

Table reconstruction from arbitrary PDFs is not exact. The engine marks what it is unsure about (`confidence`) and never invents a date or a hall. Anything it extracts is shown next to a link to the original document, and the user confirms before it reaches a calendar.

## License

MIT
