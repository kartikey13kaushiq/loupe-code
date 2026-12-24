# Changelog

All notable changes to Loupe. Versions follow [Semantic Versioning](https://semver.org).

## [1.8.2] - 2026-12-25

### Added
- Two fast montage videos of Loupe at work: the full flow, and a short teaser. The demo now shows how to pick your AI.

### Fixed
- An empty "Call chain" heading no longer shows for web request methods that only tests reach.
- Flowchart boxes with a backslash or a backtick in the code showed a stray `&` in front of it.
- Flowchart questions made from Ruby names such as `nil?` ended in two question marks.

## [1.8.1] - 2026-12-25

### Added
- **Tests that go through a web address now count.** A test that asks for `/owners` is linked to the method that answers `/owners`. Before this, Loupe said "No test in this codebase reaches this code" for almost every web request method. It covers Spring, Flask, FastAPI, NestJS and the other frameworks whose addresses Loupe can read. On Spring's PetClinic, all 17 request methods are now linked to their tests.
- `TESTING.md`: what has been tested, what has not, and where help is wanted.
- An animated film and a demo of Loupe in VS Code.

### Fixed
- When the AI quoted a line of a test or another file, Loupe could cross it out as a line that does not exist. The AI now sees which file each line belongs to.

## [1.8.0] - 2026-12-24

First public release.

### Changed
- **The mouse pointer stays normal.** The magnifying glass pointer is gone. Rest on a line for a short note, and click the note to open Loupe on that function.
- **Selecting code starts nothing by itself**, so selecting and copying work as usual. The setting `loupe.onSelect` brings the old behaviour back.
- **Every colour follows your VS Code theme**, including the colours of code inside the chat. Diagrams are redrawn when you switch themes.
- **Clearer names.** The four views are now Summary, Analogy, Flow and Full report. "Who calls it" is Call chain, "Watch out" is Risks, and risks are High, Medium or Low. In the terminal, `--mode` takes `summary`, `analogy`, `flow` or `full`; the old names still work.
- With nothing selected, Loupe explains the function around the line, not the line alone.

### Fixed
- In the walk through a flowchart, "How you got here" could show HTML that was inside the code being read, instead of printing it as text. Scripts could not run.

### Added
- Releases are built and signed by GitHub, with checksums and a list of every package used. `SECURITY.md` tells how to check a download and report a problem.
- Automatic tests and security scans on every push, a list of the open source parts Loupe is built on, and this changelog.
- A check that the extension starts and that every command in its menus exists.

## [1.7.1] - 2026-12-24

### Added
- **The chat has its own tab.** Drag it anywhere, or give it its own window. The conversation moves with it.
- Switch the AI under the message box. Rest on "line 67" in an answer to see that line.
- **The flowchart works with the mouse:** point at a box to see what connects to it, click it for its code, click a yes or no to go that way, drag to move, Ctrl and wheel to zoom.

### Fixed
- A method inside an unnamed class, such as `new WebViewClient() { ... }`, was said to belong to the class around it.
- The chat icon jumped between two places on the first line.
- The lens on the first box of a flowchart was cut off.
- A framework label could point to the same label on the function above.
- Names that are in the file, but were not sent to the AI, were reported as "not found".

## [1.7.0] - 2026-12-24

### Added
- **Functions called by a framework:** who calls it, when, and how Loupe knows, with a link to the documentation where there is one. Covers Spring, Flask, FastAPI, Click, React, Go and others.
- **The call chain:** every caller with its line, followed up to the web request, command or program start. Also available to assistants as the MCP tool `call_chain`.
- **Chat about a line or a remark** with the AI of your choice.
- **Your path:** back, forward, a dot for every stop, and a map of how you got there.

### Fixed
- Explanations stayed blank until the whole answer was finished. They now appear as they are written.

## [1.6.0] - 2026-12-24

### Added
- **A second look for small models.** They read the code once more with one job: finding mistakes. In a blind test on 36 planted mistakes, Haiku 5.5 found 31 this way, and Sonnet 5.6 found 33 with one look.
- **The answer is checked:** every line number, file and name the AI mentions is looked up, and you are told when one does not exist.

## [1.5.0] - 2026-12-24

Covers the work since 1.1.0. Versions in between were not kept.

### Added
- The code being explained is highlighted, with marks where it starts and at every exit.
- A step-by-step walk through the flowchart, at reading pace, with the matching line lit up in the editor.
- An interactive map of who uses a function and what it relies on.
- Explore any file or folder, and a guided agent for Claude Code and Copilot Chat.
- Links are checked by the language tools already in your editor.
- An AI settings page, with support for the Copilot, Codex, OpenCode and Antigravity programs, and for services you add yourself.
- A full specification in `SPEC.md`.

## [1.1.0] - 2026-12-23

### Added
- **Any programming language.** Hand-tuned support for the most used ones, real grammars for about 30 more, and a universal reader for the rest.

## [1.0.0] - 2026-12-23

First version: a VS Code extension, a browser app, terminal commands and an MCP server that explain code, with callers, tests, flowcharts and common mistakes worked out without AI.

[1.8.1]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.8.0...v1.8.1
[1.8.0]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.7.1...v1.8.0
[1.7.1]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.1.0...v1.5.0
[1.1.0]: https://github.com/kartikey13kaushiq/loupe-code/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/kartikey13kaushiq/loupe-code/releases/tag/v1.0.0
