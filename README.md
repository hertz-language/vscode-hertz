# Hertz Language Support for Visual Studio Code

Editor support for Hertz source files (`.hz`) using Python 3.14 syntax.

## Features

- `.hz` language association, comments, brackets and Python-style syntax highlighting.
- Python syntax snippets for functions and annotated locals.
- **Hertz: Check Current File** and **Hertz: Run Current File** commands.
- Compiler output in the Hertz Output channel.

## CLI integration

Build the compiler from `hertz-language/hertz` with `cargo build --release`, then open the core repository root in VS Code. The extension looks for `target/release/hertz` by default. Configure `hertz.executable` to override the executable path.

## Current support boundary

The compiler frontend parses Python 3.14 grammar. The v0.0.1 native execution subset is limited to annotated scalar functions, local variables, arithmetic, comparisons, boolean expressions, `if`, `while`, calls, and constrained print/conversion builtins. Other valid Python constructs are diagnosed as unsupported for native execution. Full Python semantic compatibility, LSP, formatter and debugger are not yet implemented.

The compiler frontend currently uses Python 3.14 at compile time; generated executables do not link or depend on CPython.

## Development

Run `pnpm install --frozen-lockfile`, `pnpm run compile`, `pnpm run lint`, `pnpm test` and `pnpm run package`.

## Marketplace publishing

The publisher identifier is `hertz-language`; it must match a verified Visual Studio Marketplace publisher account. Configure `VSCE_PAT` as an Actions secret. Never commit the token.
