# Hertz Language Support for Visual Studio Code

Editor support for the experimental, indentation-based Hertz language (`.hz`).

## Features

- `.hz` file association, comments, brackets and syntax highlighting.
- Snippets for functions, typed locals and conditionals.
- **Hertz: Check Current File** and **Hertz: Run Current File** commands.
- Compiler output is shown in the dedicated Hertz Output channel.
- **Hertz: Show Status** reports the current implementation boundary.

## CLI integration

The extension invokes the standalone Hertz CLI; it does not bundle a compiler.
Build it from the `hertz` repository:

```sh
cargo build --release
```

Open the Hertz repository root in VS Code. By default, the extension looks for
`target/release/hertz` (or `target/release/hertz.exe` on Windows) in the workspace.
Set `hertz.executable` to override the executable path.

## Current language support

The first executable prototype supports typed function declarations, `i32`,
`i64`, `bool`, `str`, `None`, local variables, arithmetic, comparisons,
function calls, `print`, `return`, `if/else` and `while`.

Execution currently uses the independent Rust interpreter. Native code generation,
modules/imports, classes, async, a formatter, semantic diagnostics, LSP and debugger
are not implemented. This is not a full Python-compatible language.

## Development

Run `pnpm install --frozen-lockfile`, `pnpm run compile`, `pnpm run lint`,
`pnpm test` and `pnpm run package`.

## Marketplace publishing

The publisher identifier is `hertz-language`; it must match a verified
Visual Studio Marketplace publisher account. Configure the Actions secret
`VSCE_PAT` to enable publishing. Never commit this token.
