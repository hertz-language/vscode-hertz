# Changelog

## [0.0.3] - 2026-12-27

### Added
- Integrated Hertz Language Server with incremental document synchronization.
- Compiler-backed parse and static semantic diagnostics.
- Completion, hover, signature help, definition, references and open-document rename.
- Document outline, folding, highlights and selection ranges.
- Quick fix for the required \`main() -> int\` native entrypoint.
- Cancellable compiler commands and active process cleanup.
- Separate build and run-existing-executable commands.
- VS Code Build and Run task provider.
- Cross-platform native executable path handling.
- Language server and compiler settings.

### Changed
- Updated extension documentation to distinguish compiler diagnostics from source-text heuristics.
- Runtime language-server dependencies are packaged with the extension.
- Updated release milestone to M1–M4 partial delivery.

### Known limitations
- Hertz v0.0.3 does not emit stable source spans or structured diagnostics; fallback diagnostics are file-level.
- Completion and navigation are source-text based and scoped to open documents.
- No authoritative Hertz formatter or import organizer is available.
- Debug Adapter Protocol, breakpoints, stepping and stack inspection are blocked on compiler/backend debug information.
- No general runtime, package manager, modules or standard library are available in compiler v0.0.3.
