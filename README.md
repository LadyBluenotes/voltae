# Voltae

Lightweight CLI for indexing and suggesting agent rules/skills from
`wshobson/agents`, optimized for small code and low token usage.

## Setup

1. Install dependencies:

```bash
npm install
```

2. Build the CLI:

```bash
npm run build
```

3. Link the CLI globally:

```bash
npm link
```

4. Update the snapshot and build the index:

```bash
voltae update
voltae reindex
```

To include semantic embeddings (slower but higher recall):

```bash
npm install @xenova/transformers
voltae reindex --semantic
```

## Usage

Keyword search (returns pages):

```bash
voltae search "remove dead code"
```

Filter by type (derived from folder names like `skills/`, `agents/`, `commands/`):

```bash
voltae search --agent "clean code"
voltae search --skill "typescript advanced types"
voltae search --command "remove dead code"
```

Show matching chunks instead of pages:

```bash
voltae search --chunks "remove dead code"
```

Semantic search:

```bash
voltae search --semantic "remove dead code"
```

Tag-filtered search:

```bash
voltae search --tag typescript "remove dead code"
```

Suggest the most applicable page (summary only):

```bash
voltae suggest "remove dead code"
```

Inject suggestions into a ready-to-paste block:

```bash
voltae inject "remove dead code"
```

Show a full page by id or path:

```bash
voltae show 42
voltae show plugins/code-refactoring/commands/refactor-clean.md
```

## Configuration

- `VOLTAE_CACHE_DIR`: override the cache location (default: `~/.cache/agents`)
- `AGENTS_SNAPSHOT_DIR`: override snapshot location (default: `<cache>/snapshot`)

## Notes

- Indexed sources: `plugins/*/skills`, `plugins/*/agents`, and `plugins/*/commands`.
- Tags are derived from frontmatter, path, and headings.
- `--tag` enforces strict tag filtering.
- Keyword search uses a lightweight in-memory index; no native binaries required.
