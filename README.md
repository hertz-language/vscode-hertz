# Hertz Language Support for Visual Studio Code

Python-syntax editor support and native compiler integration for Hertz. Hertz source remains **100% Python syntax**: the extension does not introduce custom declaration keywords, braces or a separate language grammar.

## Features

### Language Server (M2)

- Compiler-backed parse and semantic-check diagnostics on open/change/save.
- Incremental document synchronization and stale-diagnostic protection.
- Completion for Python-compatible keywords, native scalar types and declarations in the current file.
- Hover and signature help for source declarations.
- Go to definition, find references and rename across currently open Hertz documents.
- Document outline, folding, document highlights and selection ranges.
- Quick fix for the native \`main() -> int\` entrypoint annotation.

**Accuracy boundary:** the current compiler reports diagnostics as text without stable source spans or machine-readable codes. When it does not provide a line/column, the language server attaches the diagnostic to the start of the file and explicitly labels that limitation. Completion, hover, symbol navigation and rename are source-text based, not compiler-resolved type intelligence. Rename/reference operations are limited to open documents. They are useful editing assistance, not a substitute for semantic symbol resolution.

### Editing support (M3)

- Python-style indentation, comments, bracket matching, folding and snippets.
- Document symbols, highlights, selection ranges and the entrypoint quick fix.
- No formatter is advertised: Hertz does not yet define an authoritative formatter/rule set. The extension will not invoke Python formatters to rewrite Hertz source.
- No import organizer or type-driven quick fixes: imports/modules and compiler-resolved semantic APIs are not available.

### Build and run (M4)

- Build the active file through \`hertz compile\`.
- Run the active file through \`hertz run\`.
- Run an already-built native executable separately without recompiling.
- VS Code Build and Run tasks are available for the active \`.hz\` file.
- Toolchain checks use \`hertz doctor\`; status uses \`hertz status\` and \`hertz version\`.
- Native executable naming follows the compiler: \`.hertz-bin\` on Linux and \`.hertz-bin.exe\` on Windows.

**Debugging boundary:** the current Hertz compiler/backend does not emit the debug information or runtime metadata needed for reliable breakpoints, stepping, stack frames or locals. A Debug Adapter Protocol implementation is therefore not included. The extension does not claim debugger support.

## Requirements and compiler discovery

Use Hertz v0.0.3 or a compatible later compiler. The extension searches:

1. \`hertz.executable\` setting.
2. Workspace \`target/release/hertz\` (or \`hertz.exe\`).
3. Workspace \`target/debug/hertz\`.
4. Workspace \`bin/hertz\`.
5. \`hertz\` on \`PATH\`.

Run **Hertz: Check Toolchain** to inspect native linker prerequisites.

## Commands

- Hertz: Show Compiler Status
- Hertz: Check Toolchain
- Hertz: Parse Current File
- Hertz: Check Current File
- Hertz: Generate Native Object
- Hertz: Build Current File
- Hertz: Run Current File
- Hertz: Run Existing Compiled Executable
- Hertz: Show Output
- Hertz: Cancel Running Compiler Process

## Current compiler compatibility boundary

The compiler v0.0.3 parser uses a Rust-native adapter for Python 3.14 grammar. Parsing does not mean a construct is executable. The native subset includes annotated scalar functions, \`int\` and \`bool\`, annotated local variables and assignments, same-module direct positional calls, integer addition/subtraction/multiplication, supported scalar comparisons, \`if/else\`, \`while\`, and a zero-argument \`main() -> int\` entrypoint.

- \`int\` is signed 64-bit wrapping arithmetic, not Python arbitrary precision.
- Boolean conditions are strict \`bool\`; Python truthiness is not implemented.
- Division and modulo are not natively lowered in v0.0.3.
- \`float\`, \`str\` and \`bytes\` have no native lowering.
- Collections, classes, imports/modules, exceptions, async, generators and comprehensions are not executable.
- There is no general-purpose runtime, standard library or package manager in compiler v0.0.3.
- The compile path does not require Python, CPython, generated C source or a C compiler.

## Settings

| Setting | Default | Purpose |
|---|---:|---|
| \`hertz.executable\` | empty | Compiler path/name |
| \`hertz.checkOnChange\` | \`true\` | Debounced parse and check on edits |
| \`hertz.languageServer.enabled\` | \`true\` | Enable the language server |

## Development

\`\`\`bash
pnpm install --frozen-lockfile
pnpm test
pnpm run package
\`\`\`

## Roadmap status

This release delivers the usable M1 foundation, an initial M2 language server and source assistance, selected M3 editing capabilities, and M4 build/run integration. The following remain blocked or planned: compiler source-span diagnostics, compiler-resolved symbols/types, an authoritative formatter, semantic refactoring, multi-document workspace symbol indexing, Debug Adapter Protocol integration, breakpoints and stepping.

See the project-root \`task.md\` for the complete M1–M4 acceptance checklist and later milestones.

## License

MIT. See [LICENSE](LICENSE).
