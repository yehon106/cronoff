# Cronoff Native (Tauri 2 + Rust)

Desktop app that runs real programs. Languages are JSON files in the app data folder `languages/`.

## Run it
1. Install Rust (rustup.rs) and Node 20+. Linux also needs `libwebkit2gtk-4.1-dev`.
2. In this folder: `npm install`, `node scripts/prepare-site.js`, `npx tauri icon src-tauri/app-icon.png`
3. `npm run dev` (first build: 5-8 minutes), or `npm run build` for an installer.
4. Self-test without clicking: `CRO_SELFTEST=1 src-tauri/target/debug/cro-native`

## Language config fields
id, name, ext, file (entry file), run, compile?, mise?, bin[], install?, repl?, lsp?, env? ("venv"), image? (sandbox), extra? {file: content}.
`{file}`, `{out}`, `{exe}` are filled in. Only import configs you trust: they run commands on your PC.

## From the page (DevTools console)
`cro.addLanguage("https://github.com/user/repo")` (reads cro-language.json), `cro.exportLanguage("python")`,
`cro.installPkg("python","requests")`, `cro.replStart("python")`, `cro.lspStart("python")`. Reload after adding a language.
