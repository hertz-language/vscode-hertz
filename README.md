# Hertz Language Support for Visual Studio Code

Experimental editor support for Hertz source files (.hz).

## Included in 0.0.1

- .hz file association.
- TextMate syntax highlighting for the current proposed syntax.
- Brackets, comments and indentation configuration.
- Starter snippets.
- A status command that identifies the experimental state.

## Not included

No compiler, formatter, language server, debugger, semantic diagnostics, or code execution integration is implemented. The grammar follows the current proposal and may change.

## Development

Requires Node.js 22+. Run npm ci, npm run compile, npm run lint, npm test, and npm run package.

## Marketplace publishing

The package publisher identifier is set to hertz-language and must correspond to a verified Visual Studio Marketplace publisher account. Add a publisher token as the repository Actions secret VSCE_PAT. Never commit or share this token.
