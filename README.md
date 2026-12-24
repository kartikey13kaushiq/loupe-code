# Loupe

[![Tests](https://github.com/kartikey13kaushiq/loupe-code/actions/workflows/test.yml/badge.svg)](https://github.com/kartikey13kaushiq/loupe-code/actions/workflows/test.yml) [![CodeQL](https://github.com/kartikey13kaushiq/loupe-code/actions/workflows/codeql.yml/badge.svg)](https://github.com/kartikey13kaushiq/loupe-code/actions/workflows/codeql.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/kartikey13kaushiq/loupe-code/badge)](https://scorecard.dev/viewer/?uri=github.com/kartikey13kaushiq/loupe-code) [![Release](https://img.shields.io/github/v/release/kartikey13kaushiq/loupe-code)](https://github.com/kartikey13kaushiq/loupe-code/releases/latest) [![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Point at code and read what it means. Loupe is for people who review code they did not write, most of all code written by AI.

[![A developer is buried under AI-written code, then sorts it out piece by piece with a magnifying glass](docs/film.gif)](#watch)

**[Watch](#watch)** · **[Install](#start)** · **[Help build it](TESTING.md#where-help-is-wanted)**

![Resting the mouse on a line of code shows a short note in plain English](docs/note.png)

![The Flow view: the control flow of a function as a chart, next to its code](docs/flow.png)

## Watch

**Everything it does**, 43 seconds:

https://github.com/user-attachments/assets/ed821e28-a3d6-442c-b724-a3ff89716a43

**The same in 17 seconds**, to share:

https://github.com/user-attachments/assets/1f29ef43-62e0-4f7c-88bd-ea3007adeb07

**The demo**, 72 seconds in VS Code, at normal speed:

https://github.com/user-attachments/assets/7e215366-ad66-4c51-979f-c6345ea52152

**The film**, one minute, with sound:

https://github.com/user-attachments/assets/0cb93f74-f915-4c1d-b1c0-f6452b50b6b5

Full quality to download: [montage](https://github.com/kartikey13kaushiq/loupe-code/raw/main/docs/video/loupe-montage.mp4), [teaser](https://github.com/kartikey13kaushiq/loupe-code/raw/main/docs/video/loupe-teaser.mp4), [demo](https://github.com/kartikey13kaushiq/loupe-code/raw/main/docs/video/loupe-demo.mp4), [film](https://github.com/kartikey13kaushiq/loupe-code/raw/main/docs/video/loupe-film.mp4).

## Start

Get the newest version from [Releases](https://github.com/kartikey13kaushiq/loupe-code/releases/latest). On Mac and Linux, download `loupe.vsix` and run `code --install-extension loupe.vsix`. On Windows, download the zip and unpack it:

1. Double-click **Install.bat**. It adds Loupe to VS Code (and Cursor), and to Claude Code.
2. Restart VS Code and open a project. Your mouse pointer stays as it is.
   - **Rest the mouse on a line** for a short note. Click the note to open Loupe on that function.
   - **Select lines** and rest on them to do the same for just that part, or press **Ctrl+Alt+E**. Selecting by itself starts nothing (setting: `loupe.onSelect`).

No VS Code? Drag a project folder onto **Open Loupe.bat**. Loupe opens in your browser. You can also paste code there.

## Finding your way in VS Code

- **Highlight and exits.** The code being explained is highlighted. An arrow marks where it starts, and every place it can be left: each `return`, each error, and the end. Press **Ctrl+Alt+N** to walk from one to the next, and **Esc** to clear the marks. Rest the mouse on the entry line to see who calls it.
- **Step through it.** Press the button on any function. A lens travels the flowchart and the matching line lights up in your code. Press Play to watch it find every exit at reading pace, with Slow, Normal and Fast, or answer each question yourself. Click any box for its code, a way to get there, and a question to the AI. Click a yes or no to go that way. Drag to move the chart, Ctrl and wheel to zoom. It follows the chart; it never runs your code.
- **The map.** Who uses a function, and what it relies on, as threads through a lens. Click a name to move there: the code opens and Loupe explains it.
- **Called by a framework?** When Spring, Flask, React, Go's web server and others call the function, Loupe says who, when, and what connects it: the label, the address, or the settings file. Click any label or library name for a popup with what it means, where else it is used, and a link to the official documentation.
- **Who calls it, all the way up.** Every caller with the exact line. Open a row to see who calls that one, or press **Expand to entry points** to reach the web request, command or program start.
- **Ask about one thing.** Rest the mouse on any sentence in Loupe and click the chat icon, or right-click a line of code and pick **Ask about this line**. The chat opens in its own tab, beside Loupe. Drag that tab anywhere, or press the window button to give it its own window. Switch the AI under the message box: Claude Code, Copilot, Antigravity, Codex, OpenCode, or any key you added. Rest on "line 67" in an answer to see that line. **Continue in AI chat** takes the talk to the full Claude Code or Copilot chat.
- **Your path.** Every step you take becomes a dot at the top. Rest on a dot to see where it was and how you got there, click it to go back, or open **Path map** to see the whole tree. Going back never asks the AI again.
- **The Loupe agent.** Click the Loupe icon in the left bar, then **Open the Loupe agent** (or press **Ctrl+Alt+G**). It walks you through the project step by step, in Claude Code or in Copilot Chat. The first message is filled in for you: press Enter. In Claude Code you can also type `/loupe`; in Copilot Chat, pick **Loupe** in the agent list.
- **Explore with Loupe.** Right-click any file or folder. You see who uses it and what it needs as threads through a lens, and what is inside as tiles. Point at a tile to see what it uses. Click a folder or file to go in, or a function to have it explained next to its code.
- **Checked by your editor.** Loupe asks the language tools you already have (Java, Python, C#, TypeScript and so on) to confirm its links. Those links say "checked". Without such a tool, Loupe relies on its own reading.

## The four views

| View | What you get |
| --- | --- |
| Summary | What it does, how it fits, the idea behind it, what to watch out for, and tests |
| Analogy | The same code explained with one everyday comparison |
| Flow | A flowchart of the code, and a map of what uses it. Red boxes have a problem. Click a box to jump to its line |
| Full report | Everything together |

## More than one line

- **Review changes**: every function changed in git, riskiest first. Risk goes up with pitfalls, with how many places use the code, and when no test reaches it. Tick off what you have read.
- **Project overview**: what the project is for, one line about each folder, how the folders connect, and where to start reading.

## Which AI does it use?

Loupe works out callers, tests, diagrams and common mistakes **without any AI**, so those parts are always there and cannot be made up. The AI adds the story in plain words. Loupe picks a ready one for you (never Copilot's, Codex's, OpenCode's or Antigravity's own program unless you choose it), or uses the one you choose:

| AI | Needs |
| --- | --- |
| Copilot or any model in VS Code | Your Copilot plan (inside VS Code only) |
| Claude Code | Your Claude subscription, signed in. Uses the newest Haiku unless you pick another |
| GitHub Copilot, Codex, OpenCode or Antigravity programs | The program installed and signed in |
| Claude API, Gemini | A key |
| OpenAI, OpenRouter, LM Studio and others | An address and a model name |
| Ollama | A model on this computer. Code never leaves it |

Change it on the **AI and models** page: in VS Code, click the Loupe icon in the left bar, then **AI and models**; in the app, click the AI button. There you can pick the model (each shown with its version), paste a key, try it, add any service that speaks the OpenAI format (OpenAI, OpenRouter, Groq, LM Studio and so on), and tell the AI about yourself.

**A small model is enough.** In a blind test on 36 functions with a planted mistake (8 open source projects Loupe had not been tuned on), Loupe with Haiku 5.5 pointed out 31, and with Sonnet 5.6 33. For small models Loupe looks at the code a second time with one job, finding mistakes. It also looks up every line number, file and name in the answer, and tells you when one does not exist. Details are in SPEC.md, section 11.

**What is sent:** the code you selected, short pieces of its callers, the code it calls and its tests, and the start of the README. Things that look like passwords or keys are hidden first. Ollama keeps everything local. Answers are saved in `.loupe` in your home folder for 30 days, so asking twice is free.

## In Claude Code, Copilot and other assistants (MCP)

Here the assistant you are already talking to writes the explanation, using Loupe's facts. No key is needed. Just ask:

- "Use loupe to explain `src/orders.py` lines 20 to 45 like I'm 10"
- "Use loupe to review my changes"
- "Use loupe to explore the `src/orders` folder"
- "Who uses `UserService.save`?"
- "Show the call chain of `UserService.save` up to the web request"
- "Which edge cases are not tested in `billing.ts`?"

Install.bat sets up Claude Code. In VS Code, Copilot sees Loupe once the extension is installed. For anything else, add:

```json
{ "loupe": { "command": "node", "args": ["C:\\path\\to\\loupe\\dist\\loupe.cjs", "mcp", "C:\\path\\to\\your\\project"] } }
```

**IntelliJ:** add a tool under Settings, Tools, External Tools. Program: `node`. Arguments:
`"C:\path\to\loupe\dist\loupe.cjs" "$ProjectFileDir$" --at "$FilePath$:$SelectionStartLine$-$SelectionEndLine$"`. Then right-click code and choose it.

## Command line

```
node dist/loupe.cjs explain src/app.py:10-40 --mode analogy
node dist/loupe.cjs review main
node dist/loupe.cjs explore src/orders
node dist/loupe.cjs explain src/app.py:10-40 --json   # just the facts, no AI
```

## What it can and cannot tell

- **Any language works.** Loupe turns every language into one common shape, and all its answers come from that.
  - 12 languages have a hand-tuned profile: Java, Python, JavaScript, TypeScript, React, Go, C#, PHP, Rust, Ruby, C and C++.
  - About 30 more use a real grammar: Kotlin, Swift, Scala, Dart, Groovy, Elixir, Erlang, Haskell, OCaml, Lua, R, Julia, Perl, Shell, PowerShell, Objective-C, Solidity, Zig, Nim, D, Ada, MATLAB, GDScript, Gleam, Elm, ReScript, GLSL, and the Lisp family (Clojure, Common Lisp, Scheme, Racket, Emacs Lisp).
  - Everything else is read by the universal reader, which relies on what languages share: words like `function` and `if`, brackets, `end` markers and indentation. That covers COBOL, Pascal, Fortran, F#, Visual Basic, PL/SQL, Tcl, Terraform, Vim script, assembly, and languages nobody has heard of.
  - Vue, Svelte, Astro and HTML pages: the script inside is read, and names used in the page count as uses.
  - Settings and data files (JSON, YAML, CSS and so on) get a sentence per line.
- If a grammar trips over unusual syntax, the universal reader fills the hole.
- Callers are found by reading the code, not running it. Calls made through reflection or string names can be missed. Calls from a framework are recognised by labels, parent classes, known names and settings files. When Loupe is not certain it says "Probably", and when it does not know the framework it says nothing. Uncertain links say "likely". When other places call something with the same name and Loupe cannot tell which one is meant, it says so and lists them.
- "No test found" means no test calls the code, directly or through up to two other functions. It is not a coverage report.
- Notes marked "verified by Loupe" come from fixed rules. Notes marked "AI finding" can be wrong. Line numbers that do not exist are crossed out.

## For developers

```
npm install
npm test          # needs a build first
npm run package   # builds dist/ and loupe.vsix
```

| Folder | What is in it |
| --- | --- |
| `src/core` | The engine. `adapt.mjs`, `lisp.mjs` and `universal.mjs` turn any language into the common tree in `neutral.mjs`, `extract.mjs` reads it, `workspace.mjs` links callers and tests, `flow.mjs` draws, `rules.mjs` finds pitfalls, `prompt.mjs` talks to the AI |
| `src/ui` | The explanation card, shared by the app and VS Code |
| `src/vscode` | The VS Code extension |
| `src/server.mjs`, `src/mcp.mjs`, `src/cli.mjs` | The app, the MCP server and the commands |

To add a check, edit `rules.mjs`. To add a grammar, add one line to `langs.mjs` and, if its names are unusual, one to `adapt.mjs`. A language without a grammar needs nothing.

Built on [tree-sitter](https://tree-sitter.github.io), [Mermaid](https://mermaid.js.org), [highlight.js](https://highlightjs.org) and the [Model Context Protocol](https://modelcontextprotocol.io) SDK. Loupe is under the MIT license. The parts it is built on are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). What changed in each version is in [CHANGELOG.md](CHANGELOG.md), and [CONTRIBUTING.md](CONTRIBUTING.md) tells how to help. To report a security problem, see [SECURITY.md](SECURITY.md).

## Come and help

Loupe is young, and AI writes more code every day. If you think people should still understand what they ship, come and build this with us. **[TESTING.md](TESTING.md)** says what is tested, what is not, and where help is wanted. The first four jobs need no code at all: try it on your project, on a Mac, with your own Copilot, or check ten answers by hand.

Let's make humans better again.

## How accurate is it?

An answer counts as right only when every detail is right: position, callers, calls, tests, chart and warnings. The projects were new to Loupe, and the graders were AI.

- **Reading alone, 12 languages:** 70% of 110 functions were right in every detail, and 94% of single facts.
- **In VS Code, with the editor checking the links:** 90% of 40 functions, and 97% of single facts. Only Python, JavaScript and TypeScript were measured, and an earlier set of 40, before the last fixes, got 55%.

These are small samples. Details are in `SPEC.md`, section 11. Check callers and tests yourself before a risky change.

In the videos, every screen is the real extension. The AI's answers were written by Claude Haiku 5.5 for exactly these questions and played back without the waiting time, and the AI list shows a computer that has every tool installed. Demo voice: Kokoro. Voices, music and sounds in the film, montage and teaser: ElevenLabs.
