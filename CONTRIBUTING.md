# Contributing

Not sure where to start? [TESTING.md](TESTING.md#where-help-is-wanted) lists what needs help most, and half of it needs no code.

Wrong answers are the most useful thing you can report. Open an issue with the code (or a small piece that shows the same thing), what Loupe said, and what is true.

## Working on Loupe

You need Node.js 20.3 or newer.

```
npm install
npm run build
npm test
npm run package   # makes loupe.vsix
```

`SPEC.md` describes how everything works, and section 15 shows where to add a language, a check, a framework label or an AI.

**One rule for every fix:** when an answer is wrong, find the pattern behind it, fix the pattern, and add a small sample to the tests so it cannot come back.

## Making a release

1. Run `npm version 1.8.1 --no-git-tag-version` (with the new number), and describe the changes in `CHANGELOG.md`.
2. Run `node scripts/notices.mjs` if the dependencies changed.
3. Push a tag such as `v1.8.1`. GitHub builds, tests and publishes the release by itself.
