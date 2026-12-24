# What is tested, what is not, and where help is wanted

Loupe is young. This page says plainly what has been checked, so you know what to trust and where you can make a difference. Last updated for version 1.8.2. The numbers in full are in [SPEC.md](SPEC.md), section 11.

## Tested

| What | How | Result |
| --- | --- | --- |
| The engine: callers, calls, tests, flowcharts, common mistakes | 82 automatic checks, on every change | Passing on Windows and Linux |
| 34 languages | One small program written in each, same answers expected | Passing |
| Real projects | About 65 GitHub projects and thousands of random questions | No crashes in the last run |
| Accuracy, reading alone | 110 functions in 11 projects Loupe had never seen, graded by AI | 70% right in every detail, 94% of single facts |
| Accuracy, with the editor's help | 40 functions in Python, JavaScript and TypeScript | 90% right in every detail, 97% of single facts |
| Finding planted mistakes | 36 mistakes hidden by another AI | Haiku 5.5 found 31, Sonnet 5.6 found 33 |
| Tests that go through a web address | Spring PetClinic | All 17 request methods linked to their tests |
| VS Code on Windows | Installed and used by the maintainer, with Claude Code | Works |
| VS Code in the browser (code-server) on Linux | Every view, the walk and the chat; this is where the demo was recorded | Works |
| Security | CodeQL, dependency checks, and a project with hostile HTML in its names, comments and strings | Two builds compared: one hole found and fixed in 1.8.0 |

## Only partly tested

| What | What is missing |
| --- | --- |
| Answers in the chat | The chat works, but nobody has scored how good its answers are |
| Full explanations | Finding mistakes was scored. Whether the whole story is right was not |
| Copilot, Codex and OpenCode programs | The real programs were run against a stand-in AI, never with a real account |
| Cursor | It installs on Windows. Nobody has gone through its features |
| The graders | The accuracy grades came from AI. No person has checked a sample of them |

## Not tested at all

- **Loupe inside VS Code on a Mac.** All automatic tests pass on an Intel Mac with macOS 26. Nobody has clicked through the extension on a Mac yet, and nothing has run on Apple silicon, because GitHub's free machines of that kind have been full.
- **Linux desktop.** Only the automatic checks and the browser version of VS Code were run.
- **Antigravity.** Built from Google's documentation, and tried only with a stand-in program.
- **Copilot Chat's agent** with a real Copilot plan.
- **The editor's help in Java, C#, Go, Rust, PHP and the rest.** Only Python, JavaScript and TypeScript were scored.
- **Screen readers and working by keyboard only**, from start to end.
- **Very large projects.** Loupe stops after 6,000 files, and nobody has worked in one that size for a day.
- **People.** No study shows yet that Loupe helps anyone understand code faster. That is the whole point of it, so it matters most.

## Where help is wanted

You do not have to write code for the first four.

1. **Try it for a week on your own project**, and tell us where it was wrong. [Report a wrong answer](https://github.com/kartikey13kaushiq/loupe-code/issues/new/choose).
2. **Run it on a Mac**, or on a Linux desktop: install `loupe.vsix`, open a project, click through the four views and the chat, and say what broke.
3. **Use it with your own Copilot, Codex, OpenCode or Antigravity account**, and say whether the first answer arrives.
4. **Check ten functions by hand.** Pick ten in a language you know well, compare every caller and test with the truth, and post the ten results. Kotlin, Swift, Scala and Dart need it most.
5. **Teach Loupe a framework.** Add its labels to `LABELS` in `src/core/framework.mjs`, with a small sample in the tests. Django, Rails and Laravel routes are only partly followed.
6. **An installer for Mac and Linux**, like `Install.bat`.
7. **Make it work well without a mouse or without sight.**
8. **Help run a small study:** the same review task with and without Loupe, timed, with a few questions at the end.

[CONTRIBUTING.md](CONTRIBUTING.md) tells how to build and test Loupe. No contribution is too small. AI writes a lot of the code now. Understanding it should stay with people, so come and help make humans better again.
