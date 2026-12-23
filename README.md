# Loupe

Point at code and read what it means. Loupe is for people who review code they did not write, most of all code written by AI.

## Start

1. Double-click **Install.bat**. It adds Loupe to VS Code (and Cursor), and to Claude Code.
2. Restart VS Code and open a project. The mouse pointer turns into a magnifying glass over code.
   - **Rest on a line** to see what it does.
   - **Select lines** to get the full explanation beside your code and in a popup. Both have a Copy button.

No VS Code? Drag a project folder onto **Open Loupe.bat**. Loupe opens in your browser. You can also paste code there.

## The four modes

| Mode | What you get |
| --- | --- |
| Simple | What it does, how it fits, the idea behind it, what to watch out for, and tests |
| 10-year-old | The same code told through one everyday comparison |
| Diagram | A flowchart of the code, and a map of what uses it. Red boxes have a problem. Click a box to jump to its line |
| All | Everything together |

## More than one line

- **What changed**: every function changed in git, riskiest first. Risk goes up with pitfalls, with how many places use the code, and when no test reaches it. Tick off what you have read.
- **Whole project**: what the project is for, how its folders connect, and where to start reading.

## Which AI does it use?

Loupe works out callers, tests, diagrams and common mistakes **without any AI**, so those parts are always there and cannot be made up. The AI adds the story in plain words. Loupe uses the first of these it finds, or the one you choose:

| AI | Needs |
| --- | --- |
| Copilot or any model in VS Code | Your Copilot plan (inside VS Code only) |
| Claude Code | Your Claude subscription, signed in. Uses Haiku |
| Claude API, Gemini | A key |
| OpenAI, OpenRouter, LM Studio and others | An address and a model name |
| Ollama | A model on this computer. Code never leaves it |

Change it with **Loupe: Choose an AI** in VS Code, or the AI button in the app.

**What is sent:** the code you selected, short pieces of its callers, the code it calls and its tests, and the start of the README. Things that look like passwords or keys are hidden first. Ollama keeps everything local. Answers are saved in `.loupe` in your home folder for 30 days, so asking twice is free.

## In Claude Code, Copilot and other assistants (MCP)

Here the assistant you are already talking to writes the explanation, using Loupe's facts. No key is needed. Just ask:

- "Use loupe to explain `src/orders.py` lines 20 to 45 like I'm 10"
- "Use loupe to review my changes"
- "Who uses `UserService.save`?"
- "Which edge cases are not tested in `billing.ts`?"

Install.bat sets up Claude Code. In VS Code, Copilot sees Loupe once the extension is installed. For anything else, add:

```json
{ "loupe": { "command": "node", "args": ["C:\\path\\to\\loupe\\dist\\loupe.cjs", "mcp", "C:\\path\\to\\your\\project"] } }
```

**IntelliJ:** add a tool under Settings, Tools, External Tools. Program: `node`. Arguments:
`"C:\path\to\loupe\dist\loupe.cjs" "$ProjectFileDir$" --at "$FilePath$:$SelectionStartLine$-$SelectionEndLine$"`. Then right-click code and choose it.

## Command line

```
node dist/loupe.cjs explain src/app.py:10-40 --mode kid
node dist/loupe.cjs review main
```

## What it can and cannot tell

- Full support: Java, Python, JavaScript, TypeScript, React, Go, C#, PHP, Rust, Ruby, C and C++. Other text files (SQL, HTML, Kotlin and so on) get AI explanations only.
- Callers are found by reading the code, not running it. Calls made through reflection, string names or framework magic can be missed. Uncertain links say "likely".
- "No test found" means no test calls the code, directly or through up to two other functions. It is not a coverage report.
- Notes marked "confirmed by a check" come from fixed rules. Notes marked "the AI's view" can be wrong. Line numbers that do not exist are crossed out.

## For developers

```
npm install
npm test          # needs a build first
npm run package   # builds dist/ and loupe.vsix
```

| Folder | What is in it |
| --- | --- |
| `src/core` | The engine. `extract.mjs` reads files, `workspace.mjs` links callers and tests, `flow.mjs` draws, `rules.mjs` finds pitfalls, `prompt.mjs` talks to the AI |
| `src/ui` | The explanation card, shared by the app and VS Code |
| `src/vscode` | The VS Code extension |
| `src/server.mjs`, `src/mcp.mjs`, `src/cli.mjs` | The app, the MCP server and the commands |

To add a check, edit `rules.mjs`. To add a language, add one entry to `langs.mjs`.

Built on [tree-sitter](https://tree-sitter.github.io), [Mermaid](https://mermaid.js.org), [highlight.js](https://highlightjs.org) and the [Model Context Protocol](https://modelcontextprotocol.io) SDK. Loupe is under the MIT license.
