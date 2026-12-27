# Hertz Language Support for Visual Studio Code

Hertz editor integration for canonical `.hz` source files using **100% Python syntax**. This extension does not introduce a separate Hertz syntax and does not require the VS Code Python extension.

## Features

- Hertz language association for `.hz` files.
- Python-style syntax highlighting, comments, indentation and snippets.
- Compiler discovery from an explicit setting, workspace build directories or `PATH`.
- Commands for compiler status, toolchain doctor, parse, check, object generation, build and run.
- Native compiler output and exit status in the Hertz Output channel.
- Status bar indicator for compiler availability.

## Requirements

Hertz v0.0.3 native compiler prototype or a compatible later version. Native linking prerequisites are platform-dependent; run `hertz doctor` for diagnostics.

The extension searches in this order:
1. `hertz.executable` setting.
2. Workspace `target/release/hertz` (or `hertz.exe`).
3. Workspace `target/debug/hertz`.
4. Workspace `bin/hertz`.
5. Executable named `hertz` on `PATH`.

Configure an explicit executable path in VS Code Settings under **Hertz: Executable** when necessary.

## Commands

- **Hertz: Show Compiler Status**
- **Hertz: Check Toolchain**
- **Hertz: Parse Current File**
- **Hertz: Check Current File**
- **Hertz: Generate Native Object**
- **Hertz: Build Current File**
- **Hertz: Run Current File**

The active `.hz` document is saved before source commands run.

## Current compiler compatibility boundary

The compiler v0.0.3 parser accepts Python 3.14 grammar through a Rust-native parser adapter. Parsing does not mean a construct is executable. The current native subset includes annotated scalar functions, `int` and `bool`, annotated local variables and assignments, same-module direct positional calls, integer addition/subtraction/multiplication, supported scalar comparisons, `if/else`, `while`, and a zero-argument `main() -> int` entrypoint.

Important limitations:
- `int` is signed 64-bit wrapping arithmetic, not Python arbitrary precision.
- Boolean conditions are strict `bool`; Python truthiness is not implemented.
- Division and modulo are not natively lowered in v0.0.3.
- `float`, `str` and `bytes` have no native lowering.
- Collections, classes, imports/modules, exceptions, async, generators and comprehensions are not executable.
- There is no general-purpose runtime, standard library, package manager, formatter, linter, LSP or debugger in compiler v0.0.3.

The extension only exposes currently implemented CLI features; language intelligence and other advanced capabilities are planned for later releases.

## Development

```bash
pnpm install --frozen-lockfile
pnpm run compile
pnpm run lint
pnpm test
pnpm run package
```

## License

MIT. See [LICENSE](LICENSE).
