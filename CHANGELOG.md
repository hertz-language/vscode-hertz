# Changelog

## [0.0.2] - 2026-12-27

### Added
- Compiler discovery using configured path, workspace locations and PATH.
- Hertz compiler commands for status, doctor, parse, check, object, compile and run.
- Reusable Hertz output channel and compiler availability status bar.
- Language snippets for supported Python-syntax Hertz programs.
- Compatibility documentation for the Hertz v0.0.3 compiler baseline.
- Automated manifest, grammar, language configuration and snippet tests.
- Cross-platform CI matrix for Linux, Windows and macOS.

### Fixed
- Corrected the native executable entrypoint snippet to `def main() -> int:`.
- Removed outdated claims about interpreter execution.
- Added an MIT license and corrected extension package metadata.
- Improved subprocess lifecycle handling and compiler-not-found guidance.

### Notes
- The previously published v0.0.1 release remains unchanged.
- This release does not claim LSP, formatter, debugger, package manager or full Python runtime support.
