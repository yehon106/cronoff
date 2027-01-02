  const DEFAULT_CODE = "";   // new tabs start empty: Cronoff never fills in code for you
  const KEY = "pyro-code", LKEY = "pyro-layout";
  const $ = (id) => document.getElementById(id);
  const outEl = $("out"),
        runBtn = $("run"), stopBtn = $("stop"), statusEl = $("status"), retryBtn = $("retryBtn"),
        inputRow = $("inputRow"), inputEl = $("inputEl"),
        mainEl = $("main"), outSec = $("outSec"), resizer = $("resizer");

  /* ---------- Phase 5: key helpers (shared by the editor and by the shortcut list) ---------- */
  // Shortcuts are written like "Mod+Shift+K": Mod = Ctrl (Cmd on a Mac), then Alt, Shift, and a key named by its physical position (event.code),
  // so they work the same on every keyboard layout (Hebrew included).
  const IS_MAC = /Mac|iPhone|iPad|iPod/.test(navigator.platform || "") || /Mac OS X|iPhone|iPad/.test(navigator.userAgent || "");
  const KEY_BY_CODE = { Enter: "Enter", NumpadEnter: "Enter", Escape: "Esc", Space: "Space", Tab: "Tab", Backspace: "Backspace", Delete: "Delete", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right",
    Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert", Period: ".", Comma: ",", Slash: "/", Backslash: "\\", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`" };
  function keyNameOf(e) {
    const c = e.code || "";
    let m = /^Key([A-Z])$/.exec(c) || /^Digit(\d)$/.exec(c) || /^Numpad(\d)$/.exec(c);
    if (m) return m[1];
    if (/^F\d{1,2}$/.test(c)) return c;
    if (KEY_BY_CODE[c]) return KEY_BY_CODE[c];
    return !c && e.key && e.key.length === 1 ? e.key.toUpperCase() : "";   // no physical code (some virtual keyboards): use the character
  }
  function comboOf(e) {
    const k = keyNameOf(e);
    if (!k || (!IS_MAC && e.metaKey)) return "";
    const p = [];
    if (IS_MAC ? e.metaKey : e.ctrlKey) p.push("Mod");
    if (IS_MAC && e.ctrlKey) p.push("Ctrl");
    if (e.altKey) p.push("Alt");
    if (e.shiftKey) p.push("Shift");
    p.push(k);
    return p.join("+");
  }

  /* ---------- the editor: CodeMirror 6 (vendor/codemirror/cm.js) wrapped to look like the old textarea ---------- */
  // Everything below this block talks to `codeEl` the way it always did (value, selectionStart, setSelectionRange, addEventListener...).
  // If cm.js cannot be loaded, a plain textarea takes its place so Cronoff still runs (no colours or line numbers).
  const makeEditor = (host) => {
    const C = window.CM;
    if (!C) {
      const t = document.createElement("textarea");
      t.className = "mono"; t.wrap = "off"; t.spellcheck = false; t.setAttribute("aria-label", window.t("editor.aria", "Code (Ctrl+Enter to run)"));
      t.placeholder = window.t("editor.placeholder", "Type or paste your code here. Ctrl+Enter runs it.");
      t.style.cssText = "position:absolute;inset:0;width:100%;height:100%;margin:0;padding:14px;border:0;resize:none;background:transparent;color:var(--ink);white-space:pre;outline:none";
      host.appendChild(t);
      const bar = $("probBar"); bar.textContent = window.t("editor.no_cm", "The editor file vendor/codemirror/cm.js did not load: using the basic editor. Reload the page."); bar.hidden = false;
      t.el = t; t.gutterWidth = 0; t.setLang = () => {}; t.setMarks = () => {}; t.reveal = (p) => t.setSelectionRange(p, p);
      Object.defineProperty(t, "hasFocus", { get: () => document.activeElement === t });
      t.coordsAtCaret = () => { const r = t.getBoundingClientRect(); return { left: r.left + 20, top: r.top + 20, bottom: r.top + 43 }; };
      t.edit = (from, to, ins) => {
        t.setSelectionRange(from, to);
        let ok = false;
        try { ok = ins === "" ? document.execCommand("delete") : document.execCommand("insertText", false, ins); } catch {}
        if (!ok) { t.setRangeText(ins, from, to, "end"); t.dispatchEvent(new Event("input")); }
      };
      t.insertText = (s) => { if (!document.execCommand("insertText", false, s)) { t.setRangeText(s, t.selectionStart, t.selectionEnd, "end"); t.dispatchEvent(new Event("input")); } };
      t.undo = () => document.execCommand("undo"); t.redo = () => document.execCommand("redo");
      t.setKeymap = () => {}; t.keymapOwns = () => false; t.vimMode = () => ""; t.keymapMode = "default";   // Phase 5: no Vim or Emacs without the CodeMirror file
      t.setReadOnly = (b) => { t.readOnly = !!b; };   // Phase 7: shared read-only tabs
      t.presetBps = () => {}; t.setBps = () => {}; t.getBps = () => []; t.toggleBp = null; t.setBpStatus = () => {}; t.setDebugLine = () => {}; t.revealLine = () => {}; t.cursorLine = () => 1;   // Phase 11: no breakpoints gutter in the basic editor
      t.dom = null; t.posAt = () => -1; t.coordsOf = () => null;   // Phase 10: no hover docs in the basic editor
      return t;
    }

    const PROG = C.Annotation.define();                     // marks changes made by our own code (the input event is sent by hand)
    const setMarksEff = C.StateEffect.define();
    const BAD = C.Decoration.mark({ class: "bad" });
    class BadNum extends C.GutterMarker {}
    BadNum.prototype.elementClass = "gbad";
    const BADNUM = new BadNum();
    const EMPTY = { deco: C.Decoration.none, gut: new C.RangeSetBuilder().finish() };
    const markField = C.StateField.define({
      create: () => EMPTY,
      update(v, tr) {
        for (const e of tr.effects) if (e.is(setMarksEff)) return e.value;
        return tr.docChanged ? EMPTY : v;
      },
      provide: (f) => [C.EditorView.decorations.from(f, (v) => v.deco), C.lineNumberMarkers.from(f, (v) => v.gut)],
    });

    // Phase 11: breakpoints (a dot in their own gutter, they move with their line) and the highlighted line of the debugger
    const setBpsEff = C.StateEffect.define(), setDbgEff = C.StateEffect.define();
    class BpMarker extends C.GutterMarker {
      constructor(cond, stat, to) { super(); this.cond = cond || ""; this.stat = stat || ""; this.to = to || 0; }
      eq(o) { return o.cond === this.cond && o.stat === this.stat && o.to === this.to; }
      toDOM() {
        const d = document.createElement("div");
        d.className = "bp" + (this.cond ? " bpc" : "") + (this.stat === "u" ? " bpu" : "");
        const t = (this.cond ? window.t("dbg.bp_when", "Breakpoint when {cond}", { cond: this.cond }) : window.t("dbg.bp", "Breakpoint")) + (this.stat === "u" ? " " + window.t("dbg.bp_no_stop", "(no code on this line: it will not stop)") : this.to ? " " + window.t("dbg.bp_stops", "(stops at line {n})", { n: this.to }) : "");
        d.title = t; d.setAttribute("role", "img"); d.setAttribute("aria-label", t);
        return d;
      }
    }
    const BP_SPACER = new BpMarker();
    let curBps = [], pendingBps = null, loadingBps = false, bpKey = "[]";
    const bpFromList = (state, list) => {
      const b = new C.RangeSetBuilder(), seen = new Set();
      for (const it of list.slice().sort((x, y) => x.line - y.line)) {
        if (!(it.line >= 1 && it.line <= state.doc.lines) || seen.has(it.line)) continue;
        seen.add(it.line);
        const p = state.doc.line(it.line).from;
        b.add(p, p, new BpMarker(it.cond, it.stat, it.to));
      }
      return b.finish();
    };
    const bpField = C.StateField.define({
      create: (state) => bpFromList(state, pendingBps !== null ? pendingBps : curBps),
      update(v, tr) {
        for (const e of tr.effects) if (e.is(setBpsEff)) return bpFromList(tr.state, e.value);
        return tr.docChanged ? v.map(tr.changes) : v;
      },
    });
    const bpLines = (state) => {
      const out = [], seen = new Set();
      for (const it = state.field(bpField).iter(); it.value; it.next()) {
        const n = state.doc.lineAt(it.from).number;
        if (!seen.has(n)) { seen.add(n); out.push({ line: n, cond: it.value.cond, stat: it.value.stat, to: it.value.to }); }
      }
      return out;
    };
    const dbgField = C.StateField.define({
      create: () => C.Decoration.none,
      update(v, tr) {
        for (const e of tr.effects) if (e.is(setDbgEff)) {
          const x = e.value;
          if (!x || !(x.line >= 1 && x.line <= tr.state.doc.lines)) return C.Decoration.none;
          return C.Decoration.set([C.Decoration.line({ class: "dbg-" + x.kind }).range(tr.state.doc.line(x.line).from)]);
        }
        return tr.docChanged ? C.Decoration.none : v;
      },
      provide: (f) => C.EditorView.decorations.from(f),
    });
    let lpAt = 0, lpT = 0, lpFired = false, lastMenu = 0;
    const lineNo = (view, line) => view.state.doc.lineAt(line.from).number;
    const openMenu = (n) => { if (Date.now() - lastMenu < 1500) return; lastMenu = Date.now(); if (api.onBpMenu) api.onBpMenu(n); };
    const bpGutter = C.gutter({
      class: "cm-bpgutter", markers: (v) => v.state.field(bpField), initialSpacer: () => BP_SPACER,
      domEventHandlers: {
        mousedown(view, line, e) { if (e.button !== 0) return false; e.preventDefault(); if (Date.now() - lpAt < 900) return true; api.toggleBp(lineNo(view, line)); return true; },
        contextmenu(view, line, e) { e.preventDefault(); lpAt = Date.now(); openMenu(lineNo(view, line)); return true; },
        touchstart(view, line, e) {
          clearTimeout(lpT); lpFired = false;
          const tc = e.touches && e.touches[0];
          if (!tc) return false;
          // a touch event carries no clientY of its own, so the line is worked out from the finger
          const n = view.state.doc.lineAt(view.lineBlockAtHeight(tc.clientY - view.documentTop).from).number;
          lpT = setTimeout(() => { lpFired = true; lpAt = Date.now(); openMenu(n); }, 520); return false; },
        touchmove() { clearTimeout(lpT); return false; },
        touchend() { clearTimeout(lpT); if (lpFired) { lpAt = Date.now(); lpFired = false; } return false; },
        touchcancel() { clearTimeout(lpT); return false; },
      },
    });
    const bpListener = C.EditorView.updateListener.of((u) => {
      if (u.startState.field(bpField) === u.state.field(bpField)) return;
      const l = bpLines(u.state);
      curBps = l;
      if (loadingBps) return;
      const key = JSON.stringify(l.map((x) => [x.line, x.cond]));
      if (key === bpKey) return;
      bpKey = key;
      queueMicrotask(() => { if (api.onBps) api.onBps(l.map((x) => ({ line: x.line, cond: x.cond }))); });
    });

    // Prolog has no CodeMirror package: a tiny tokenizer built from the word lists of the old highlighter.
    const prologLang = () => C.StreamLanguage.define({
      startState: () => ({ blk: false }),
      token(st, state) {
        if (state.blk) { if (st.match(/^.*?\*\//)) state.blk = false; else st.skipToEnd(); return "comment"; }
        if (st.eatSpace()) return null;
        if (st.match("/*")) { state.blk = true; return "comment"; }
        if (st.match(/^%.*/)) return "comment";
        if (st.match(/^"(?:\\.|[^"\\])*"/) || st.match(/^'(?:\\.|[^'\\])*'/)) return "string";
        if (st.match(/^\d+\.?\d*/)) return "number";
        if (st.match(/^[A-Z_]\w*/)) return "atom";
        if (st.match(/^[a-z]\w*/)) { const w = st.current(); return LANGS.pl.kw.has(w) ? "keyword" : LANGS.pl.bi.has(w) ? "builtin" : null; }
        st.next(); return null;
      },
    });
    const langCache = {};
    const langExt = (k) => {
      if (!k) return [];
      if (langCache[k]) return langCache[k];
      let ext = [];
      try { ext = k === "pl" ? prologLang() : C.langs[k] ? C.langs[k]() : []; } catch (e) { console.error("language " + k, e); }
      return (langCache[k] = ext);
    };

    const t = C.tags;
    const hl = C.tagHighlighter([
      { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self, t.null, t.tagName], class: "tk" },
      { tag: [t.standard(t.variableName), t.function(t.variableName), t.className, t.typeName, t.attributeName, t.macroName, t.namespace, t.labelName], class: "tb" },
      { tag: [t.string, t.regexp, t.special(t.string), t.character, t.attributeValue], class: "ts" },
      { tag: [t.number, t.bool, t.atom, t.color, t.unit, t.escape], class: "tn" },
      { tag: [t.comment], class: "tc" },
    ]);

    // listeners: capture ones first, like on the old textarea
    const subs = { keydown: [[], []], beforeinput: [[], []], input: [[], []], scroll: [[], []] };
    const emit = (type, ev) => {
      const s = subs[type];
      for (const f of s[0].concat(s[1])) {
        try { f.call(api, ev); } catch (e) { console.error(e); }
        if (ev && ev.__stop) break;
      }
    };
    const withStop = (e) => {
      e.__stop = false;
      const orig = e.stopImmediatePropagation;
      e.stopImmediatePropagation = function () { e.__stop = true; return orig.call(e); };
      return e;
    };

    let pendingInput = null;
    function onUpdate(u) {
      if (!u.docChanged || u.transactions.some((tr) => tr.annotation(PROG))) return;
      const tr = u.transactions[u.transactions.length - 1];
      let inputType = "insertText", data = null;
      u.changes.iterChanges((a, b, c, d, ins) => { data = ins.toString(); });
      if (tr.isUserEvent("delete.backward")) { inputType = "deleteContentBackward"; data = null; }
      else if (tr.isUserEvent("delete")) { inputType = "deleteContentForward"; data = null; }
      else if (tr.isUserEvent("input.paste")) inputType = "insertFromPaste";
      else if (tr.isUserEvent("input.drop")) inputType = "insertFromDrop";
      else if (tr.isUserEvent("undo")) { inputType = "historyUndo"; data = null; }
      else if (tr.isUserEvent("redo")) { inputType = "historyRedo"; data = null; }
      else if (data === "\n" || (data && /^\n[ \t]*$/.test(data))) inputType = "insertLineBreak";
      const first = !pendingInput;
      pendingInput = { type: "input", inputType, data, isComposing: false };
      if (first) queueMicrotask(() => { const ev = pendingInput; pendingInput = null; emit("input", ev); });   // not inside the CodeMirror update
    }

    const keys = C.defaultKeymap.filter((k) => k.key !== "Enter" && k.key !== "Mod-Enter" && k.key !== "Shift-Enter");
    keys.push({ key: "Enter", run: C.insertNewline });
    const langC = new C.Compartment();
    let curKey = null;

    // Phase 5: keymaps. "default" = CodeMirror as before; "vim" and "emacs" come from the packages inside cm.js (no CDN).
    const kmC = new C.Compartment();
    let kmMode = "default";
    const kmExt = (m) => (m === "vim" && C.vim ? C.Prec.high(C.vim({ status: true })) : m === "emacs" && C.emacs ? C.Prec.high(C.emacs()) : []);   // status: Vim shows --NORMAL-- / --INSERT-- / --VISUAL-- in a bar under the text
    const vimState = () => { const cm = C.getCM && C.getCM(view); return cm && cm.state && cm.state.vim ? cm.state.vim : null; };
    const vimNormal = () => { if (kmMode !== "vim") return false; const v = vimState(); return !v || !v.insertMode; };   // Vim starts in NORMAL
    const VIM_CTRL = "abcdefhijmnoprtuvwxyz[]";            // Ctrl+letter keys Vim uses in NORMAL and VISUAL mode
    const emacsSet = new Set();                            // Ctrl / Alt chords Emacs uses, such as c:k or m:w
    try {
      for (const name of Object.keys(C.emacsKeys || {})) for (const alt of name.split("|")) {
        const m = /^((?:C-|M-|S-|CMD-)*)(.+)$/.exec(alt.split(" ")[0]);
        if (m && (m[1].includes("C-") || m[1].includes("M-"))) emacsSet.add((m[1].includes("C-") ? "c" : "") + (m[1].includes("M-") ? "m" : "") + (m[1].includes("S-") ? "s" : "") + ":" + m[2].toLowerCase());
      }
    } catch (e) { console.error(e); }
    // true = the keymap engine itself uses this key right now, so our own shortcuts and smart editing must stay out of its way
    const keymapOwns = (e) => {
      if (kmMode === "vim") { const k = keyNameOf(e); return vimNormal() && e.ctrlKey && !e.altKey && !e.metaKey && k.length === 1 && VIM_CTRL.includes(k.toLowerCase()); }
      if (kmMode === "emacs") { if (!(e.ctrlKey || e.altKey) || e.metaKey) return false; return emacsSet.has((e.ctrlKey ? "c" : "") + (e.altKey ? "m" : "") + (e.shiftKey ? "s" : "") + ":" + keyNameOf(e).toLowerCase()); }
      return false;
    };
    if (C.Vim && !C.Vim.cronoffEx) {                       // :w saves, :run runs
      C.Vim.cronoffEx = true;
      try {
        C.Vim.defineEx("write", "w", () => { if (window.CronoffKeys) window.CronoffKeys.run("save"); });
        C.Vim.defineEx("run", "run", () => { if (window.CronoffKeys) window.CronoffKeys.run("run"); });
      } catch (e) { console.error(e); }
    }

    let roOn = false;                                       // Phase 7: a read-only shared tab (typing, paste, drop and our own edits are all refused)
    const roC = new C.Compartment();
    const liveC = new C.Compartment();                      // Phase 6: live pair coding adds its extensions here
    let liveExt = [];
    const roExt = () => [C.EditorView.editable.of(!roOn), C.EditorState.readOnly.of(roOn)];
    const exts = [
      C.EditorState.changeFilter.of(() => !roOn),
      bpGutter, bpField, dbgField, bpListener, C.lineNumbers(), markField, C.history(), C.indentUnit.of("    "), C.EditorState.tabSize.of(4),
      C.bracketMatching(), C.syntaxHighlighting(hl),
      C.placeholder(window.t("editor.placeholder", "Type or paste your code here. Ctrl+Enter runs it.")),
      C.EditorView.contentAttributes.of({ spellcheck: "false", autocapitalize: "off", autocorrect: "off", autocomplete: "off", enterkeyhint: "enter", "aria-label": window.t("editor.aria", "Code (Ctrl+Enter to run)") }),
      C.Prec.highest(C.EditorView.domEventHandlers({
        // In Vim NORMAL / VISUAL mode and for Emacs chords the keymap engine gets the key first: auto-close, auto-indent, autocorrect and the suggestion list stay out.
        keydown(e) { if (kmMode === "vim" ? vimNormal() : keymapOwns(e)) return false; emit("keydown", withStop(e)); return e.defaultPrevented; },
        beforeinput(e) { if (vimNormal()) return false; emit("beforeinput", withStop(e)); return e.defaultPrevented; },
      })),
      C.keymap.of(C.historyKeymap.concat(keys)),
      C.EditorView.updateListener.of(onUpdate),
    ];
    const makeState = (text) => C.EditorState.create({ doc: text, selection: { anchor: text.length }, extensions: [exts, langC.of(langExt(curKey)), kmC.of(kmExt(kmMode)), roC.of(roExt()), liveC.of(liveExt)] });
    const view = new C.EditorView({ state: makeState(""), parent: host });
    view.scrollDOM.addEventListener("scroll", () => emit("scroll", { type: "scroll" }));

    let hasMarks = false;
    const apply = (from, to, ins) => { if (roOn) return; view.dispatch({
      changes: { from, to, insert: ins }, selection: { anchor: from + ins.length },
      userEvent: ins === "" ? "delete.backward" : "input.type", annotations: PROG.of(true), scrollIntoView: true,
    }); };
    const api = {
      el: view.contentDOM, view,
      get value() { return view.state.doc.toString(); },
      set value(v) {                                           // like a textarea: new text, caret at the end, undo history cleared
        loadingBps = true;
        try { view.setState(makeState(String(v))); } finally { loadingBps = false; }
        curBps = bpLines(view.state); bpKey = JSON.stringify(curBps.map((x) => [x.line, x.cond])); pendingBps = null;
      },
      get selectionStart() { return view.state.selection.main.from; },
      get selectionEnd() { return view.state.selection.main.to; },
      get scrollTop() { return view.scrollDOM.scrollTop; }, set scrollTop(v) { view.scrollDOM.scrollTop = v; },
      get scrollLeft() { return view.scrollDOM.scrollLeft; }, set scrollLeft(v) { view.scrollDOM.scrollLeft = v; },
      get clientWidth() { return view.scrollDOM.clientWidth - api.gutterWidth; },
      get clientHeight() { return view.scrollDOM.clientHeight; },
      get gutterWidth() { const g = view.dom.querySelector(".cm-gutters"); return g ? g.offsetWidth : 0; },
      get hasFocus() { return view.hasFocus; },
      getBoundingClientRect() { return view.scrollDOM.getBoundingClientRect(); },
      setSelectionRange(a, b) { view.dispatch({ selection: { anchor: a, head: b == null ? a : b }, annotations: PROG.of(true) }); },
      setRangeText(ins, from, to) { apply(from, to, ins); },                       // like a textarea: sends no input event
      edit(from, to, ins) {                                                         // one undoable replacement, input event sent
        if (roOn) return;
        apply(from, to, ins);
        emit("input", { type: "input", inputType: ins === "" ? "deleteContentBackward" : "insertText", data: ins || null, isComposing: false });
      },
      insertText(s) { if (roOn) return; view.dispatch(view.state.update(view.state.replaceSelection(s), { userEvent: "input.type", scrollIntoView: true })); },
      undo() { C.undo(view); }, redo() { C.redo(view); },
      focus() { view.focus(); }, blur() { view.contentDOM.blur(); },
      setAttribute(n, v) { view.contentDOM.setAttribute(n, v); }, removeAttribute(n) { view.contentDOM.removeAttribute(n); },
      // Phase 11: debugger
      presetBps(list) { pendingBps = (list || []).map((x) => ({ line: x.line, cond: x.cond })); },
      setBps(list) { view.dispatch({ effects: setBpsEff.of((list || []).map((x) => ({ line: x.line, cond: x.cond, stat: x.stat, to: x.to }))), annotations: PROG.of(true) }); },
      getBps() { return bpLines(view.state).map((x) => ({ line: x.line, cond: x.cond })); },
      setBpStatus(map) {                                                            // { requestedLine: lineThatRuns (0 = none) } or null
        const l = bpLines(view.state).map((x) => { const to = map ? map[x.line] : undefined; return { line: x.line, cond: x.cond, stat: map && to === 0 ? "u" : "", to: to && to !== x.line ? to : 0 }; });
        view.dispatch({ effects: setBpsEff.of(l), annotations: PROG.of(true) });
      },
      toggleBp(n, cond) {
        if (!(n >= 1 && n <= view.state.doc.lines)) return;
        const l = bpLines(view.state), i = l.findIndex((x) => x.line === n);
        if (i >= 0 && cond === undefined) l.splice(i, 1);
        else if (i >= 0) l[i] = { line: n, cond: cond || "" };
        else l.push({ line: n, cond: cond || "" });
        view.dispatch({ effects: setBpsEff.of(l), annotations: PROG.of(true) });
      },
      setDebugLine(line, kind) { view.dispatch({ effects: setDbgEff.of(line ? { line, kind: kind || "cur" } : null), annotations: PROG.of(true) }); },
      revealLine(n) { if (n >= 1 && n <= view.state.doc.lines) view.dispatch({ effects: C.EditorView.scrollIntoView(view.state.doc.line(n).from, { y: "center" }), annotations: PROG.of(true) }); },
      cursorLine() { return view.state.doc.lineAt(view.state.selection.main.head).number; },
      get lineCount() { return view.state.doc.lines; },
      reveal(pos) { view.dispatch({ effects: C.EditorView.scrollIntoView(pos, { y: "center" }), annotations: PROG.of(true) }); },
      dom: view.dom,                                                                // Phase 10: hover docs
      posAt(x, y) { const p = view.posAtCoords({ x, y }); return p == null ? -1 : p; },
      coordsOf(pos) { try { return view.coordsAtPos(pos); } catch (e) { return null; } },
      coordsAtCaret() { return view.coordsAtPos(view.state.selection.main.head) || { left: view.scrollDOM.getBoundingClientRect().left, top: view.scrollDOM.getBoundingClientRect().top, bottom: view.scrollDOM.getBoundingClientRect().top + 23 }; },
      setKeymap(m) {                                                                // "default", "vim" or "emacs"
        m = m === "vim" || m === "emacs" ? m : "default";
        if ((m === "vim" && !C.vim) || (m === "emacs" && !C.emacs)) m = "default";
        if (m === kmMode) return;
        kmMode = m;
        view.dispatch({ effects: kmC.reconfigure(kmExt(m)), annotations: PROG.of(true) });
      },
      get keymapMode() { return kmMode; },
      vimMode() { const v = kmMode === "vim" ? vimState() : null; return kmMode !== "vim" ? "" : v && v.mode ? String(v.mode) : "normal"; },
      keymapOwns,
      setReadOnly(b) {                                                              // Phase 7
        b = !!b;
        if (b === roOn) return;
        roOn = b;
        view.dispatch({ effects: roC.reconfigure(roExt()), annotations: PROG.of(true) });
      },
      get readOnly() { return roOn; },
      setLiveExt(ext) {                                                             // Phase 6
        liveExt = ext || [];
        view.dispatch({ effects: liveC.reconfigure(liveExt), annotations: PROG.of(true) });
      },
      liveApply(changes, ann) {                                                     // Phase 6: a change from another person: no undo entry, no input event
        const Tr = view.state.update({}).constructor;
        view.dispatch({ changes, annotations: [PROG.of(true), ann.of(true), Tr.addToHistory.of(false)] });
      },
      setLang(k) {
        if (k === curKey) return;
        curKey = k;
        view.dispatch({ effects: langC.reconfigure(langExt(k)), annotations: PROG.of(true) });
      },
      setMarks(list) {                                                              // [{s, e, line}]: red wavy text and a red line number
        if (!list.length && !hasMarks) return;
        hasMarks = list.length > 0;
        const doc = view.state.doc, b = new C.RangeSetBuilder(), g = new C.RangeSetBuilder(), lines = new Set();
        let last = 0;
        for (const q of list.slice().sort((x, y) => x.s - y.s)) {
          const s = Math.min(q.s, doc.length), e = Math.min(q.e, doc.length);
          if (s >= last && e > s) { b.add(s, e, BAD); last = e; }
          lines.add(q.line);
        }
        for (const n of [...lines].sort((x, y) => x - y)) if (n >= 1 && n <= doc.lines) g.add(doc.line(n).from, doc.line(n).from, BADNUM);
        view.dispatch({ effects: setMarksEff.of({ deco: b.finish(), gut: g.finish() }), annotations: PROG.of(true) });
      },
      addEventListener(type, fn, opts) {
        if (subs[type]) subs[type][(opts === true || (opts && opts.capture)) ? 0 : 1].push(fn);
        else view.contentDOM.addEventListener(type, fn, opts);
      },
      dispatchEvent(ev) {
        if (subs[ev.type]) { emit(ev.type, withStop(ev)); return !ev.defaultPrevented; }
        return view.contentDOM.dispatchEvent(ev);
      },
    };
    return api;
  };

  /* ---------- languages: the file extension picks one ---------- */
  // Keep these two versions in sync with LIB_PATHS / LIBS in sw.js.
  // Each runtime is loaded from this site first (/vendor/..., filled in at deploy time by local-server/get-vendor.js),
  // and only if that fails from the public CDN. Keep the versions in sync with local-server/get-vendor.js and sw.js.
  const VENDOR = location.origin + "/vendor/";
  const PYODIDE_VERSION = "0.26.4";   // pinned: must equal PYODIDE in local-server/get-vendor.js, PYO_VERSION in sw.js and the files in /vendor/pyodide/
  const PYODIDE_LOCAL = VENDOR + "pyodide/";
  const PYODIDE_CDN = "https://cdn.jsdelivr.net/pyodide/v" + PYODIDE_VERSION + "/full/";
  const PYODIDE_FALLBACK = "https://cdn.jsdelivr.net/pyodide/v0.28.0/full/";   // used only if the pinned build cannot start on a device (Python 3.13 build)
  const bases = (...b) => "const BASES = " + JSON.stringify(b) + ";\nconst BASE = BASES[0];\n";
  const SQL_BASE = "https://cdn.jsdelivr.net/npm/sql.js@1.14.2/dist/";
  const LUA_BASE = "https://cdn.jsdelivr.net/npm/wasmoon@1.16.0/dist/";
  const RUBY_BASE = "https://cdn.jsdelivr.net/npm/@ruby/3.4-wasm-wasi@2.8.1/dist/";
  const words = (s) => new Set(s.split(" "));
  const LANGS = {
    py: {
      name: "Python", exts: ["py"], worker: "w-py", mime: "text/x-python",
      probe: VENDOR + "pyodide/pyodide.asm.wasm",
      extra: () => bases(PYODIDE_LOCAL, PYODIDE_CDN) + "const PYO_VERSION = " + JSON.stringify(PYODIDE_VERSION) + ";\nconst PYO_FALLBACK = " + JSON.stringify(PYODIDE_FALLBACK) + ";\nconst PYGAME = " + JSON.stringify($("py-pygame").textContent) + ";\nconst TURTLE = " + JSON.stringify($("py-turtle").textContent) + ";\nconst PREP = " + JSON.stringify($("py-prep").textContent) + ";\n" + "const IDE_PY = " + JSON.stringify($("py-ide").textContent) + ";\n" + "const DBG_PY = " + JSON.stringify($("py-dbg").textContent) + ";\n",
      token: /(#.*$)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(\d+\.?\d*)\b|\b([A-Za-z_]\w*)\b/gm,
      kw: words("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield"),
      bi: words("print input len range int str float list dict set tuple bool sum min max abs sorted enumerate zip map filter open type isinstance round reversed any all"),
    },
    js: {
      name: "JavaScript", exts: ["js", "mjs"], worker: "w-js", mime: "text/javascript",
      extra: () => "const BASE = " + JSON.stringify(location.origin + "/") + ";\n",
      probe: "/",
      token: /(\/\/.*$|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\b(0[xX][\da-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_$][\w$]*)\b/gm,
      kw: words("async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield null undefined true false"),
      bi: words("console Math JSON Object Array String Number Boolean Date RegExp Map Set Promise Symbol BigInt Error parseInt parseFloat isNaN input prompt alert setTimeout setInterval clearTimeout clearInterval fetch"),
    },
    sql: {
      name: "SQL", exts: ["sql"], worker: "w-sql", mime: "application/sql", ci: true,
      probe: VENDOR + "sqljs/sql-wasm.wasm",
      extra: () => bases(VENDOR + "sqljs/", SQL_BASE),
      token: /(--.*$|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`)|\b(\d+\.?\d*)\b|\b([A-Za-z_]\w*)\b/gm,
      kw: words("SELECT FROM WHERE INSERT INTO VALUES UPDATE SET DELETE CREATE TABLE DROP ALTER ADD COLUMN RENAME TO INDEX VIEW TRIGGER AS AND OR NOT NULL IS IN LIKE GLOB BETWEEN EXISTS CASE WHEN THEN ELSE END ORDER BY GROUP HAVING LIMIT OFFSET JOIN INNER LEFT RIGHT OUTER CROSS ON USING UNION ALL INTERSECT EXCEPT DISTINCT PRIMARY KEY FOREIGN REFERENCES DEFAULT UNIQUE CHECK CONSTRAINT AUTOINCREMENT IF BEGIN COMMIT ROLLBACK TRANSACTION WITH RECURSIVE ASC DESC CAST COLLATE REPLACE PRAGMA EXPLAIN VACUUM TRUE FALSE RETURNING OVER PARTITION"),
      bi: words("INTEGER INT TEXT REAL BLOB NUMERIC VARCHAR CHAR BOOLEAN DATE DATETIME FLOAT DOUBLE COUNT SUM AVG MIN MAX ABS ROUND LENGTH UPPER LOWER SUBSTR TRIM LTRIM RTRIM COALESCE IFNULL NULLIF RANDOM TYPEOF TIME STRFTIME JULIANDAY INSTR PRINTF GROUP_CONCAT INPUT ROW_NUMBER RANK"),
    },
    lua: {
      name: "Lua", exts: ["lua"], worker: "w-lua", mime: "text/x-lua",
      probe: VENDOR + "wasmoon/glue.wasm",
      extra: () => bases(VENDOR + "wasmoon/", LUA_BASE) + "const PRELUDE = " + JSON.stringify($("lua-prelude").textContent) + ";\n",
      token: /(--\[=*\[[\s\S]*?\]=*\]|--.*$)|(\[\[[\s\S]*?\]\]|\[=\[[\s\S]*?\]=\]|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|\b(0[xX][\da-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?)\b|\b([A-Za-z_]\w*)\b/gm,
      kw: words("and break do else elseif end false for function goto if in local nil not or repeat return then true until while"),
      bi: words("print io os string table math tostring tonumber type pairs ipairs next select error assert pcall xpcall require setmetatable getmetatable rawget rawset rawequal rawlen unpack coroutine utf8 load dofile"),
    },
    rb: {
      name: "Ruby", exts: ["rb"], worker: "w-ruby", mime: "text/x-ruby",
      probe: VENDOR + "ruby/ruby+stdlib.wasm",
      extra: () => bases(VENDOR + "ruby/", RUBY_BASE) + "const PRELUDE = " + JSON.stringify($("ruby-prelude").textContent) + ";\n",
      token: /::|(#.*$|^=begin[\s\S]*?^=end)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\\n])*`|:[A-Za-z_]\w*[?!]?)|\b(\d[\d_]*\.?\d*)\b|\b([A-Za-z_]\w*[?!]?)/gm,
      kw: words("BEGIN END alias and begin break case class def defined? do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield"),
      bi: words("puts print p pp gets require require_relative attr_accessor attr_reader attr_writer include extend lambda proc raise loop format sprintf printf Integer Float String Array Hash Struct Comparable Enumerable Kernel Math Time Rational Complex"),
    },
    cpp: {
      name: "C/C++", exts: ["cpp", "cc", "cxx", "c"], worker: "w-cpp", mime: "text/x-c++src",
      probe: "/jscpp.js",
      extra: () => "const BASE = " + JSON.stringify(location.origin + "/") + ";\n",
      token: /(\/\/.*$|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[ \t]*include[ \t]*[<"][^>"\n]*[>"])|\b(0[xX][\da-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?[fFlLuU]*)\b|(#[ \t]*[a-z]+|\b[A-Za-z_]\w*)\b/gm,
      kw: words("auto break case char class const continue default do double else enum extern float for goto if int long namespace new private protected public return short signed sizeof static struct switch typedef union unsigned using virtual void volatile while bool true false nullptr #include #define #ifdef #ifndef #endif #if #else #pragma #undef"),
      bi: words("cout cin cerr endl printf scanf puts getchar putchar malloc free strlen strcpy strcmp sqrt pow abs main setw setprecision NULL EOF"),
    },
  };
  // TypeScript runs in the browser too: same runner as JavaScript, types removed first.
  LANGS.ts = {
    name: "TypeScript", exts: ["ts"], worker: "w-js", mime: "text/typescript", probe: "/ts.js",
    extra: () => "const BASE = " + JSON.stringify(location.origin + "/") + ";\n",
    after: () => $("w-ts").textContent,
    token: new RegExp(LANGS.js.token.source, "gm"),
    kw: new Set([...LANGS.js.kw, ...words("interface type enum implements namespace declare readonly abstract public private protected as is keyof infer satisfies")]),
    bi: new Set([...LANGS.js.bi, ...words("string number boolean any unknown never object Record Partial Required Readonly Promise")]),
  };
  // More languages that run fully in the browser (no server, no internet after the first visit).
  const BASE_URL = () => "const BASE = " + JSON.stringify(location.origin + "/") + ";\n";
  LANGS.scm = {
    name: "Scheme", exts: ["scm", "ss"], worker: "w-scheme", mime: "text/x-scheme", probe: "/scheme.js", extra: BASE_URL,
    token: /(;.*$|#\|[\s\S]*?\|#)|("(?:\\.|[^"\\])*")|\b(\d+\.?\d*)\b|([^\s()'"`,;]+)/gm,
    kw: words("define lambda let let* letrec if cond else case and or not begin do set! quote quasiquote unquote delay define-syntax syntax-rules let-values when unless define-record-type"),
    bi: words("display newline read-line read write car cdr cons list map for-each append length reverse apply null? pair? number? string? symbol? zero? + - * / = < > <= >= abs min max sqrt expt modulo remainder quotient string-append number->string string->number list-ref vector make-vector vector-ref vector-set! assoc member eq? equal?"),
  };
  LANGS.pl = {
    name: "Prolog", exts: ["pl", "pro"], worker: "w-prolog", mime: "text/x-prolog", probe: "/prolog.js", extra: BASE_URL,
    token: /(%.*$|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(\d+\.?\d*|[A-Z_]\w*)\b|\b([a-z]\w*)\b/gm,
    kw: words("is mod rem not dynamic discontiguous initialization"),
    bi: words("write nl print read assert asserta assertz retract findall bagof setof member append length reverse sort msort nth0 nth1 atom_codes atom_length atom_chars format between succ plus halt true fail forall"),
  };
  // Languages that cannot run inside a browser run on the code server (needs internet). Everything above stays local.
  const CLIKE = /(\/\/.*$|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`)|\b(0[xX][\da-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?[fFlLuUdD]*)\b|\b([A-Za-z_$][\w$]*)\b/gm;
  const remote = (name, ext, id, mime, kw, bi) => ({ name, exts: [ext], remote: id, mime, token: CLIKE, kw: words(kw), bi: words(bi) });
  LANGS.java = remote("Java", "java", "java", "text/x-java",
    "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record true false null",
    "String System Math Integer Double Long Boolean Character List ArrayList Map HashMap Set HashSet Scanner Arrays Collections Object Exception out println print main");
  LANGS.cs = remote("C#", "cs", "csharp", "text/x-csharp",
    "abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var async await record",
    "Console Math List Dictionary String Int32 Convert Environment System Linq Task WriteLine ReadLine Write");
  LANGS.go = remote("Go", "go", "go", "text/x-go",
    "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil",
    "fmt Println Printf Sprintf Scan Scanln len cap make new append copy delete panic recover string int int64 float64 bool byte rune error os bufio strings strconv math");
  LANGS.rs = remote("Rust", "rs", "rust", "text/x-rust",
    "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while",
    "println print format vec Vec String Option Some None Result Ok Err Box i32 i64 u32 u64 f64 bool usize str char main std io");
  LANGS.kt = remote("Kotlin", "kt", "kotlin", "text/x-kotlin",
    "as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while by catch constructor finally init import override open abstract sealed data enum companion",
    "println print readLine String Int Double Boolean List MutableList Map mapOf listOf arrayOf main");
  // HTML shows a live preview in a sandboxed frame (no worker). CSS is for HTML tabs to use.
  const CSS_PROPS = "align-items align-content animation background background-color background-image border border-radius bottom box-shadow box-sizing color cursor display flex flex-direction flex-wrap font font-family font-size font-weight gap grid grid-template-columns height justify-content left letter-spacing line-height margin margin-bottom margin-left margin-right margin-top max-height max-width min-height min-width opacity outline overflow padding padding-bottom padding-left padding-right padding-top position right text-align text-decoration text-transform top transform transition visibility white-space width z-index";
  LANGS.html = {
    name: "HTML", exts: ["html", "htm"], preview: true, mime: "text/html", noMarks: true,
    token: /(<!\x2d-[\s\S]*?-->)|("[^"\n]*")|\b(\d+\.?\d*)\b|\b([A-Za-z_]\w*)\b/gm,
    kw: words(""), bi: words(""),
  };
  LANGS.css = {
    name: "CSS", exts: ["css"], assets: true, mime: "text/css", noMarks: true,
    token: /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(#[\da-fA-F]{3,8}\b|\b\d+\.?\d*(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?)|\b([A-Za-z_][\w-]*)\b/gm,
    kw: words(CSS_PROPS), bi: words("absolute relative fixed sticky block inline inline-block flex grid none auto center solid dashed bold normal hidden visible pointer transparent inherit column row wrap nowrap"),
  };
  for (const k of Object.keys(LANGS)) if (!["py", "js", "ts", "html", "css"].includes(k)) { const v = LANGS[k]; delete LANGS[k]; LANGS[k] = v; }   // keep HTML and CSS next to JavaScript in the list
  const EXT = Object.create(null);
  for (const k in LANGS) for (const e of LANGS[k].exts) EXT[e] = k;
  const EXT_LIST = Object.keys(EXT).map((e) => "." + e).join(", ");
  function langOf(name) {
    const m = /\.([^.]+)$/.exec(name);
    return (m && EXT[m[1].toLowerCase()]) || null;
  }
  function defaultFor() { return ""; }

  /* ---------- editor: syntax colours and line numbers come from CodeMirror 6 (vendor/codemirror) ---------- */
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /* ---------- red markers, layer 1: brackets and strings ---------- */
  const barEl = $("probBar");
  let marksOn = true, problems = [], marksTimer = 0, barIdx = 0;
  const runErr = {};                  // tabId -> { line, msg, code }: where the last run failed (kept while the code is unchanged)
  let baseProblems = [], synProblems = [], tsProblems = [], checkSeq = 0, checkWant = null;
  const CHECK_LANGS = new Set(["js", "ts", "py", "lua", "pl"]);   // languages with a real syntax check (run in an idle worker)
  function queueMarks(v) {            // any edit clears the markers at once; they come back when you pause
    clearTimeout(marksTimer);
    problems = []; baseProblems = []; synProblems = []; tsProblems = [];
    codeEl.setMarks([]);
    barEl.hidden = true;
    if (marksOn) marksTimer = setTimeout(computeMarks, 300);
  }
  // Start and end offsets of one line's text (without the indent); a blank line borrows the last line above it that has text.
  function lineSpan(v, line) {
    const starts = [0];
    for (let i = v.indexOf("\n"); i >= 0; i = v.indexOf("\n", i + 1)) starts.push(i + 1);
    for (let n = Math.min(line, starts.length); n >= 1; n--) {
      const s0 = starts[n - 1];
      let e0 = n < starts.length ? starts[n] - 1 : v.length;
      let a = s0; while (a < e0 && /[ \t]/.test(v[a])) a++;
      while (e0 > a && /[ \t\r]/.test(v[e0 - 1])) e0--;
      if (e0 > a) return { s: a, e: e0, line: n };
    }
    return null;
  }
  function computeMarks() {
    const v = codeEl.value, k = langOf(files[active].name), L = k && LANGS[k];
    baseProblems = L && marksOn && !L.noMarks ? EDIT.check(v, { key: k, token: L.token }) : [];
    synProblems = [];
    renderMarks();
    if (marksOn) { askCheck(v); askTs(v); }
  }
  // Phase 10: the TypeScript service (own worker) reports errors for .ts files and a short list of sure ones for .js files.
  function askTs(v) {
    const k = curKey(), id = tid();
    if (!marksOn || (k !== "js" && k !== "ts") || !window.CronoffIde) return;
    window.CronoffIde.diag(v, k).then((list) => {
      if (!list || id !== tid() || codeEl.value !== v) return;
      tsProblems = list.map((q) => {
        const nl = v.indexOf("\n", q.s), end = nl < 0 ? v.length : nl;
        return { s: q.s, e: Math.max(q.s + 1, Math.min(q.e, end)), line: v.slice(0, q.s).split("\n").length, msg: q.msg };
      });
      renderMarks();
    });
  }
  // Ask an idle worker of this language for a real syntax check of the code (the answer arrives later).
  function askCheck(v) {
    const k = curKey(), id = tid();
    if (!marksOn || !k || !CHECK_LANGS.has(k) || runs[id]) return;
    const x = (pool[k] || []).find((w) => !w.owner && w.state === "ready" && w.worker && (!w.safe || files[active].un));
    if (!x) return;
    checkWant = { id, seq: ++checkSeq, code: v };
    x.worker.postMessage({ type: "check", tabId: id, seq: checkWant.seq, code: v });
  }
  // The error line of a finished run, and a short message, from what the program printed.
  function errLineFrom(key, text) {
    let m;
    if (key === "py" && (m = /Error on line (\d+)/.exec(text))) return +m[1];
    if (key === "lua" && (m = /(?:^|\s)(?:main|\[string "[^"]*"\]):(\d+):/.exec(text))) return +m[1];
    if (key === "rb" && (m = /(?:\(eval[^)]*\)|main\.rb|\(main\)):(\d+)/.exec(text))) return +m[1];
    if (key === "pl" && (m = /\[line\((\d+)\)/.exec(text))) return +m[1];
    if (key === "cpp" && (m = /\bline (\d+)\b/i.exec(text))) return +m[1];
    return 0;
  }
  function errMsgFrom(text) {
    const ls = String(text).split("\n").map((x) => x.trim()).filter(Boolean);
    const l = ls.find((x) => /^[\w.]*(Error|Exception)\b/.test(x)) || ls[0] || "Error";
    return l.length > 110 ? l.slice(0, 107) + "..." : l;
  }
  // Draw all problems: brackets and strings, the syntax check, and the line where the last run failed.
  function renderMarks() {
    if (!marksOn) return;
    const v = codeEl.value, list = baseProblems.slice(), seen = new Set(list.map((q) => q.line));
    for (const q of synProblems) if (!seen.has(q.line)) { list.push(q); seen.add(q.line); }
    for (const q of tsProblems) if (!seen.has(q.line)) { list.push(q); seen.add(q.line); }
    const re = runErr[tid()];
    if (re && re.code === v && !seen.has(re.line)) {
      const sp = lineSpan(v, re.line);
      if (sp) list.push({ s: sp.s, e: sp.e, line: sp.line, msg: re.msg + " (from the last run)" });
    }
    list.sort((a, b) => a.s - b.s);
    problems = list;
    barIdx = 0;
    if (!problems.length) return;
    codeEl.setMarks(problems);
    showBar();
  }
  function showBar() {
    const q = problems[barIdx % problems.length];
    barEl.textContent = window.t("bar.line", "Line {n}: {msg}", { n: q.line, msg: q.msg }) + (problems.length > 1 ? "   " + window.t("bar.more", "({i} of {n}, click for next)", { i: barIdx % problems.length + 1, n: problems.length }) : "");
    barEl.hidden = false;
  }
  barEl.addEventListener("click", () => {
    if (!problems.length) return;
    const q = problems[barIdx % problems.length];
    codeEl.focus();
    codeEl.setSelectionRange(q.s, q.e);
    codeEl.reveal(q.s);
    barIdx++;
    showBar();
  });

  function refresh() {
    const v = codeEl.value;
    const k = langOf(files[active].name);
    codeEl.setLang(k);
    queueMarks(v);
  }

  /* ---------- in-site popups (instead of the browser's own confirm / alert / prompt) ---------- */
  let uiQ = Promise.resolve();
  function uiDialog(o) {
    const run = () => new Promise((res) => {
      const d = $("uiDlg"), inp = $("uiInput"), ok = $("uiOk"), no = $("uiNo");
      $("uiTitle").textContent = o.title || "";
      $("uiText").textContent = o.text || "";
      inp.hidden = !o.input; inp.value = o.value || ""; inp.placeholder = o.input || "";
      ok.textContent = o.ok || "OK"; ok.className = "primary" + (o.danger ? " danger" : "");
      no.textContent = o.cancel || window.t("live.cancel", "Cancel"); no.hidden = !o.cancel;
      let done = false;
      const finish = (yes) => {
        if (done) return;
        done = true;
        ok.removeEventListener("click", onOk); no.removeEventListener("click", onNo);
        d.removeEventListener("cancel", onEsc); d.removeEventListener("click", onBack); inp.removeEventListener("keydown", onKey);
        if (d.open) d.close();
        res({ ok: yes, value: inp.value });
      };
      const onOk = () => finish(true), onNo = () => finish(false);
      const onEsc = (e) => { e.preventDefault(); finish(false); };
      const onBack = (e) => { const r = d.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) finish(false); };
      const onKey = (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } };
      ok.addEventListener("click", onOk); no.addEventListener("click", onNo);
      d.addEventListener("cancel", onEsc); d.addEventListener("click", onBack); inp.addEventListener("keydown", onKey);
      d.showModal();
      (o.input ? inp : o.danger && o.cancel ? no : ok).focus();
    });
    uiQ = uiQ.then(run, run);
    return uiQ;
  }
  const uiConfirm = (text, title, okLabel, danger) => uiDialog({ text, title, ok: okLabel || "OK", cancel: window.t("dlg.cancel", "Cancel"), danger }).then((r) => r.ok);
  const uiAlert = (text, title) => uiDialog({ text, title }).then(() => {});
  const uiPrompt = (text, title, hint) => uiDialog({ text, title, input: hint || t("dlg.type_here", "Type here"), cancel: t("dlg.cancel", "Cancel") }).then((r) => (r.ok ? r.value : null));

    // Two editors (pane 1 and pane 2). `codeEl` is whichever one has focus, so every other part of the page keeps talking to one editor.
  const eds = [makeEditor($("cm")), makeEditor($("cm2"))];
  let curEd = eds[0];
  const codeEl = new Proxy({}, {
    get(_, k) {
      if (k === "addEventListener") return (type, fn, opts) => eds.forEach((e) => e.addEventListener(type, fn, opts));
      const v = curEd[k];
      return typeof v === "function" ? v.bind(curEd) : v;
    },
    set(_, k, v) { curEd[k] = v; return true; },
  });

  const FKEY = "pyro-files";
  let fileSeq = 0;
  function newFileId() { return "f" + Date.now().toString(36) + (fileSeq++).toString(36) + Math.random().toString(36).slice(2, 6); }
  function cleanTests(t) {   // Phase 3: the tests saved with a tab (also used for lessons and challenges)
    if (!t || !Array.isArray(t.cases)) return null;
    const s = (x) => String(x == null ? "" : x).slice(0, 20000);
    const o = { limit: Math.max(1, Math.min(60, Math.round(Number(t.limit)) || 5)), cases: t.cases.slice(0, 50).filter((c) => c && typeof c === "object").map((c) => (c.hidden ? { input: s(c.input), expected: s(c.expected), hidden: true } : { input: s(c.input), expected: s(c.expected) })) };
    if (Array.isArray(t.rules)) { const r = t.rules.slice(0, 10).filter((x) => x && typeof x.re === "string" && x.re.length < 200).map((x) => Object.assign({ re: x.re, msg: s(x.msg).slice(0, 200) }, x.not ? { not: true } : {}, x.raw ? { raw: true } : {})); if (r.length) o.rules = r; }
    return o;
  }
  let files = [{ id: newFileId(), name: "main.py", code: DEFAULT_CODE, stdin: "" }], active = 0;
  // B10: caps on what is read back. LOAD_TABS is above MAX_TABS because a two-window clash can add a tab past the limit.
  const LOAD_TABS = 24, MAX_CODE = 2 * 1024 * 1024, MAX_STDIN = 400000;
  const overCap = (f) => !!f && (String(f.name || "").length > 60 || String(f.code || "").length > MAX_CODE || String(f.stdin || "").length > MAX_STDIN);
  // One saved record -> one tab, or null when the record is damaged.
  function readTab(f) {
    if (!f || typeof f !== "object" || typeof f.name !== "string" || typeof f.code !== "string") return null;
        const o = { id: typeof f.id === "string" && /^f[a-z0-9]{6,40}$/.test(f.id) ? f.id : newFileId(), name: fitName(f.name || "main.py"), code: f.code.slice(0, MAX_CODE), stdin: typeof f.stdin === "string" ? f.stdin.slice(0, MAX_STDIN) : "" };
        if (Array.isArray(f.bps)) { const b = f.bps.filter((x) => x && Number.isInteger(x.line) && x.line > 0).slice(0, 200).map((x) => ({ line: x.line, cond: typeof x.cond === "string" ? x.cond.slice(0, 300) : "" })); if (b.length) o.bps = b; }   // Phase 11: breakpoints
        { const tt = cleanTests(f.tests); if (tt) o.tests = tt; }   // Phase 3: test cases saved per tab
        if (typeof f.ch === "string" && /^[a-z0-9-]{1,40}$/.test(f.ch)) o.ch = f.ch;   // Phase 3/4: this tab is a challenge or a lesson
        if (typeof f.ls === "string" && /^[a-z0-9-]{1,40}$/.test(f.ls)) o.ls = f.ls;
        if (f.ro === true) o.ro = true;   // Phase 7: a read-only shared tab stays read-only until Fork
        if (f.chk === true) o.chk = true;   // 7d-4: shared code not yet run or dismissed (survives a reload)
        if (f.un === true || (typeof f.sid === "string" && /^[0-9a-f]{8}:\d{1,2}$/.test(f.sid))) o.un = true;   // 7d-4b: from a share link, runs in safe mode
        if (f.lv === true) { o.lv = true; o.un = true; }   // live session text: other people wrote it, so it runs in safe mode until trusted
        if (f.ns === true || o.un) o.ns = true;   // B11: came from a share link or live session: no cloud copy without consent (stays after Trust)
        if (typeof f.cid === "string" && /^[A-Za-z0-9_-]{4,40}$/.test(f.cid)) o.cid = f.cid;   // Phase 8: the tab's id in the cloud and in the history
        if (typeof f.sid === "string" && /^[0-9a-f]{8}:\d{1,2}$/.test(f.sid)) o.sid = f.sid;
        if (f.src === "folder" || f.src === "file") { o.src = f.src; o.eol = f.eol === "\r\n" ? "\r\n" : "\n"; o.saved = typeof f.base === "string" ? f.base : o.code; if (f.src === "folder" && typeof f.path === "string") o.path = f.path; else if (f.src === "folder") o.src = undefined; }   // Phase 6: a tab opened from a folder or with Open files
        if (f.code.length > MAX_CODE) { delete o.src; delete o.path; delete o.saved; delete o.eol; }   // cut text must never be written back to the disk file
    return o;
  }
  function parseStore(raw) {
    try {
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.files)) return null;
      const kept = s.files.slice(0, LOAD_TABS), all = kept.map(readTab), list = all.filter(Boolean), ids = new Set();
      for (const f of list) { if (ids.has(f.id)) f.id = newFileId(); ids.add(f.id); }
      return { list, bad: s.files.length - list.length + kept.filter(overCap).length, active: s.active | 0 };
    } catch { return null; }
  }
  let lastRaw = null, damaged = false, holdSave = false, saveFailed = false;
  const seen = new Map();   // tab id -> [name, code, stdin] as storage held it the last time this window read or wrote it
  const note = (list) => { seen.clear(); for (const f of list) seen.set(f.id, [f.name, f.code, f.stdin || ""]); };
  const isSeen = (f) => { const a = seen.get(f.id); return !!a && a[0] === f.name && a[1] === f.code && a[2] === (f.stdin || ""); };
  try {
    const raw = lastRaw = localStorage.getItem(FKEY);
    const s = raw ? parseStore(raw) : null;
    if (raw && (!s || s.bad)) { damaged = true; try { localStorage.setItem(FKEY + "-damaged", raw); } catch { holdSave = true; } }   // no room for the copy: do not overwrite the original
    if (s && s.list.length) {
      files = s.list;
      active = Math.min(Math.max(0, s.active), files.length - 1);
      note(files);
    } else if (!raw) {
      files[0].code = localStorage.getItem(KEY) || DEFAULT_CODE;
      files[0].name = localStorage.getItem("pyro-name") || "main.py";
    }
  } catch {}
  codeEl.value = files[active].code;
  function saveWarn(kind) {   // a warning that stays on screen: nothing is lost without the person knowing
    const box = $("saveWarn");
    if (!kind) { if (box.dataset.kind === "failed") box.hidden = true; return; }
    box.dataset.kind = kind; box.hidden = false;
    $("saveMsg").textContent = kind === "failed" ? window.t("backup.failed", "Could not save: browser storage is full or blocked. Download your code now.")
      : window.t("backup.corrupt", "Some saved tabs were damaged and were skipped. A copy of the old data was kept in this browser.");
  }
  // Another browser window wrote the tabs: merge them in. When both changed the same tab, both versions are kept.
  function syncStore() {
    let raw = null;
    try { raw = localStorage.getItem(FKEY); } catch { return; }
    if (raw == null || raw === lastRaw) return;
    lastRaw = raw;
    const s = parseStore(raw);
    if (!s || !s.list.length) return;
    const activeId = files[active].id, theirs = new Set(s.list.map((f) => f.id)), changed = new Set(), clashes = [];
    let added = false, removed = false;
    for (const r of s.list) {
      const f = files.find((x) => x.id === r.id), was = seen.get(r.id);
      const theyChanged = !was || was[0] !== r.name || was[1] !== r.code || was[2] !== (r.stdin || "");
      if (!theyChanged) continue;
      if (!f) { files.push(r); added = true; }
      else if (f.name === r.name && f.code === r.code && (f.stdin || "") === (r.stdin || "")) continue;
      else if (isSeen(f)) { for (const k of Object.keys(f)) delete f[k]; Object.assign(f, r); changed.add(f.id); }
      else { const c = Object.assign({}, r, { id: newFileId(), name: uniqueName(r.name, -1) }); delete c.cid; delete c.sid; files.push(c); added = true; clashes.push(f.name); }
    }
    for (let i = files.length - 1; i >= 0; i--) {
      const f = files[i];
      if (!theirs.has(f.id) && isSeen(f) && files.length > 1 && !runs[f.id] && !(window.CronoffLive && window.CronoffLive.isLive(f.id))) { files.splice(i, 1); removed = true; }
    }
    note(s.list);
    const mine = files.length !== s.list.length || files.some((f) => !isSeen(f));
    const back = files.findIndex((f) => f.id === activeId);
    if (removed || back < 0) { L.split = "none"; shown[0] = null; shown[1] = null; switchTo(Math.max(0, back)); }
    else {
      active = back;
      for (let n = 0; n < 2; n++) { const g = files[pane[n]]; if (g && changed.has(g.id)) loadPane(n, true); }
      if (changed.has(activeId)) { stdinBox.value = files[active].stdin || ""; refresh(); }
      if ((added || changed.size) && !renaming) renderTabs();
    }
    for (const name of clashes) write(window.t("backup.clash", "{name} was also changed in another window. Both versions were kept.", { name }) + "\n", "info");
    if (mine) saveFiles();
  }
  // 7e-3: typing saves at once, then at most every 400 ms (not the whole store on every key). Leaving or hiding the page writes what is waiting.
  var saveT = 0, savedAt = 0;
  function saveSoon() {
    const wait = savedAt + 400 - performance.now();
    if (wait <= 0) saveFiles(); else if (!saveT) saveT = setTimeout(saveFiles, wait);
  }
  function flushSave() { if (saveT) saveFiles(); }
  window.addEventListener("pagehide", flushSave);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushSave(); });
  function saveFiles() {   // Phase 8: autosave follows every change
    clearTimeout(saveT); saveT = 0; savedAt = performance.now();
    const failedBefore = saveFailed;
    try {
      if (holdSave) throw new Error("the old data could not be copied: not overwritten");
      syncStore();
      const next = JSON.stringify({ files: files.map((f) => (f.src ? Object.assign({}, f, { saved: undefined, mtime: undefined, base: f.saved !== f.code ? f.saved : undefined }) : f)), active });
      localStorage.setItem(FKEY, next);
      lastRaw = next; note(files); saveWarn(""); saveFailed = false;
    } catch (e) { console.warn("save failed", e); saveFailed = true; saveWarn("failed"); }
    if (saveFailed !== failedBefore && window.CronoffSync) window.CronoffSync.refresh();
    if (window.CronoffSync) window.CronoffSync.changed();
  }
  window.addEventListener("storage", (e) => { if (e.key === FKEY) syncStore(); });
  $("saveClose").addEventListener("click", () => { $("saveWarn").hidden = true; });
  $("saveDownload").addEventListener("click", () => {
    const text = files.map((f) => "===== " + f.name + " =====\n" + f.code + (f.stdin ? "\n----- stdin -----\n" + f.stdin : "")).join("\n\n");
    if (window.cronoffAndroid) {
      const u8 = new TextEncoder().encode(text); let bin = "";
      for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      try { window.cronoffAndroid.save("cronoff-backup.txt", "text/plain", btoa(bin)); } catch {}
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    a.download = "cronoff-backup.txt";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  if (damaged) setTimeout(() => saveWarn("corrupt"), 0);
  function isDirty(f) { return !!(f && f.src && typeof f.saved === "string" && f.code !== f.saved); }   // Phase 6: changed since it was read / saved / downloaded
  function updateDots() {   // the unsaved dot on the tabs, without redrawing them
    for (const t of tabsEl.querySelectorAll(".ftab[data-fid]")) {
      const f = files.find((x) => x.id === t.dataset.fid), has = t.querySelector(".udot");
      if (isDirty(f) && !has) { const u = document.createElement("span"); u.className = "udot"; u.title = window.t("tab.unsaved", "Unsaved changes"); u.setAttribute("role", "img"); u.setAttribute("aria-label", u.title); const lb = t.querySelector(".tn > span:not([class])"); if (lb) lb.after(u); else t.querySelector(".tn").appendChild(u); }
      else if (!isDirty(f) && has) has.remove();
    }
    const F = window.CronoffFS; if (F) F.refresh();
  }
  /* ---------- stdin: one Input box under the editor, saved per tab, read line by line by every language ---------- */
  const stdinPanel = $("stdinPanel"), stdinBox = $("stdinBox");
  stdinBox.value = files[active].stdin || "";
  stdinBox.readOnly = !!files[active].ro;
  stdinBox.addEventListener("input", () => { files[active].stdin = stdinBox.value; saveSoon(); });
  $("stdinClear").addEventListener("click", () => { stdinBox.value = ""; files[active].stdin = ""; saveFiles(); stdinBox.focus(); });
  // null = the box is empty: the program asks while it runs (the Input row under the output). Otherwise the lines it will read.
  function stdinLinesOf(text) {
    const t = String(text || "").replace(/\r\n?/g, "\n");
    if (!t) return null;
    const lines = t.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    return lines;
  }
  // A line goes to the worker through shared memory, in as many pieces as it needs.
  function giveLine(run, r, text) { run.pending = new TextEncoder().encode(text); giveChunk(run, r); }
  function giveChunk(run, r) {
    const part = run.pending.subarray(0, r.bytes.length);
    run.pending = run.pending.subarray(part.length);
    r.bytes.set(part);
    r.i32[1] = part.length;
    Atomics.store(r.i32, 0, run.pending.length ? 2 : 1);
    Atomics.notify(r.i32, 0);
  }
  // The program asked for a line: answer from the Input box, or tell it there is no more. Reading to the end is normal
  // (sys.stdin.read(), "for line in sys.stdin"), so the red note is printed only if the run then fails.
  function feedStdin(run, r, id) {
    if (!r.i32) {      // debugger fallback mode: answered by message
      let line = null;
      if (run.stdinPos < run.stdinLines.length) line = run.stdinLines[run.stdinPos++];
      else run.stdinShort = true;
      r.worker.postMessage({ type: "dbgin", line });
      return;
    }
    if (run.stdinPos < run.stdinLines.length) {
      giveLine(run, r, run.stdinLines[run.stdinPos++]);
      return;
    }
    run.stdinShort = true;
    r.i32[1] = -1;   // end of input
    Atomics.store(r.i32, 0, 1);
    Atomics.notify(r.i32, 0);
  }
  codeEl.addEventListener("input", () => {
    refresh();
    files[active].code = codeEl.value;
    saveSoon();
    updateDots();
  });

  /* ===== EDIT ENGINE (pure: no page code inside, tested in Node) ===== */
  // handle(text, [selStart, selEnd], {key, shift}, settings, ours, lang) -> null | {text, selection, ours, edit}
  //   null = the engine does not handle this key, let the browser do its normal thing.
  //   edit = {from, to, ins} is the one replacement that turns the old text into the new text (null = caret move only).
  //   ours = positions of the closing characters that Cronoff added (and nobody has typed over yet).
  //   lang = {key, token} or null. token is the syntax-color regex: group 1 = comment, group 2 = string.
  const EDIT = (() => {
    const OPEN = { "(": ")", "[": "]", "{": "}" };
    const CLOSE = { ")": "(", "]": "[", "}": "{" };
    const INDENT = "    ";
    const WORD = /[\p{L}\p{N}_]/u;
    const NEXT_OK = /[\s)\]};:,.]/;       // auto-close only when the next character is one of these (or the end)
    const BLOCK_END = /(\*\/|\|#|\]=*\]|^=end)$/;
    const NO_SQUOTE = new Set(["scm", "rs"]);                 // ' is not a string quote here (Scheme quote, Rust lifetimes)
    const BACKTICK = new Set(["js", "ts", "sql", "go"]);      // languages where ` pairs
    const PY_PREFIX = /^(r|u|b|f|br|rb|fr|rf)$/i;

    const quoteOk = (ch, lang) => {
      if (ch === '"') return true;
      if (ch === "'") return !(lang && NO_SQUOTE.has(lang.key));
      if (ch === "`") return !!(lang && BACKTICK.has(lang.key));
      return false;
    };
    const lineStart = (t, p) => t.lastIndexOf("\n", p - 1) + 1;
    const lineEnd = (t, p) => { const i = t.indexOf("\n", p); return i < 0 ? t.length : i; };

    function tokens(text, lang) {
      const out = [];
      if (!lang || !lang.token) return out;
      const re = new RegExp(lang.token.source, lang.token.flags.indexOf("g") < 0 ? lang.token.flags + "g" : lang.token.flags);
      let m;
      while ((m = re.exec(text))) {
        if (m[0] === "") { re.lastIndex++; continue; }
        if (m[1]) out.push({ s: m.index, e: m.index + m[0].length, t: "comment", x: m[0] });
        else if (m[2]) out.push({ s: m.index, e: m.index + m[0].length, t: "string", x: m[0] });
      }
      return out;
    }
    // What is around the caret: "code", "string" or "comment".
    function ctxAt(text, pos, lang) {
      for (const k of tokens(text, lang)) {
        if (k.s < pos && pos < k.e) return k.t;
        if (k.t === "comment" && pos === k.e && !BLOCK_END.test(k.x) && (pos >= text.length || text[pos] === "\n")) return k.t;
      }
      return "code";
    }
    // What a single character belongs to.
    function kindOfChar(text, i, lang) {
      for (const k of tokens(text, lang)) if (k.s <= i && i < k.e) return k.t;
      return "code";
    }
    const cleanOurs = (text, ours) => {
      const seen = new Set();
      for (const q of ours || []) if (q >= 0 && q < text.length && /[)\]}"'`]/.test(text[q])) seen.add(q);
      return [...seen].sort((a, b) => a - b);
    };
    // Shift the list after the text between from..to was replaced by insLen characters.
    function shiftOurs(ours, from, to, insLen) {
      const d = insLen - (to - from), out = [];
      for (const q of ours) { if (q < from) out.push(q); else if (q >= to) out.push(q + d); }
      return out;
    }
    // Same, for an edit we did not make ourselves (mouse, paste, undo...): work out what changed. caret = caret after the edit.
    function shiftOursByDiff(oldT, newT, ours, caret) {
      const ol = oldT.length, nl = newT.length;
      let from, to, ins;
      const suf = nl - caret;
      if (caret >= 0 && caret <= nl && suf <= ol && newT.slice(caret) === oldT.slice(ol - suf)) {
        let p = 0; const lim = Math.min(caret, ol - suf);
        while (p < lim && oldT[p] === newT[p]) p++;
        from = p; to = ol - suf; ins = caret - p;
      } else {
        let p = 0;
        while (p < ol && p < nl && oldT[p] === newT[p]) p++;
        let b = 0;
        while (b < ol - p && b < nl - p && oldT[ol - 1 - b] === newT[nl - 1 - b]) b++;
        from = p; to = ol - b; ins = nl - b - p;
      }
      return shiftOurs(ours, from, to, ins);
    }

    function result(text, from, to, ins, selS, selE, ours, add) {
      let o = shiftOurs(ours, from, to, ins.length);
      if (add) o = o.concat(add);
      o = [...new Set(o)].sort((a, b) => a - b);
      return { text: text.slice(0, from) + ins + text.slice(to), selection: [selS, selE], ours: o, edit: { from, to, ins } };
    }
    const caretOnly = (text, s, e, ours) => ({ text, selection: [s, e], ours, edit: null });

    // Indent for a new line made at position s.
    function newIndent(text, s, lang) {
      const ls = lineStart(text, s);
      const lead = /^[ \t]*/.exec(text.slice(ls, lineEnd(text, ls)))[0];
      let ind = lead.slice(0, s - ls);
      let i = s - 1;
      while (i >= ls && (text[i] === " " || text[i] === "\t")) i--;
      if (i >= ls) {
        const c = text[i];
        if ((OPEN[c] || (c === ":" && lang && lang.key === "py")) && kindOfChar(text, i, lang) === "code") ind += INDENT;
      }
      return ind;
    }

    // Lines touched by a selection (a selection ending at the very start of a line does not touch that line).
    function lineRegion(text, s, e) {
      const endPos = e > s && text[e - 1] === "\n" ? e - 1 : e;
      return { ls: lineStart(text, s), le: lineEnd(text, endPos) };
    }
    function blockEdit(text, s, e, ours, shift) {
      const { ls, le } = lineRegion(text, s, e);
      const lines = text.slice(ls, le).split("\n");
      const delta = [];                 // per line: +n added or -n removed
      const nl = lines.map((l) => {
        if (!shift) { delta.push(l.length ? INDENT.length : 0); return l.length ? INDENT + l : l; }
        let n = 0;
        if (l[0] === "\t") n = 1; else while (n < 4 && l[n] === " ") n++;
        delta.push(-n);
        return l.slice(n);
      });
      const info = (p) => {             // which line is p on, and at which column
        let o = ls;
        for (let i = 0; i < lines.length; i++) { if (p <= o + lines[i].length) return { i, col: p - o }; o += lines[i].length + 1; }
        return { i: lines.length - 1, col: lines[lines.length - 1].length };
      };
      const total = delta.reduce((a, b) => a + b, 0);
      const mapChar = (q) => {
        if (q < ls) return q;
        if (q >= le) return q + total;
        const { i } = info(q);
        let add = 0;
        for (let j = 0; j < i; j++) add += delta[j];
        return q + add + delta[i];
      };
      const ins = nl.join("\n");
      const caret = (p) => {
        if (p < ls) return p;
        if (p > le) return p + total;
        const { i, col } = info(p);
        let add = 0;
        for (let j = 0; j < i; j++) add += delta[j];
        const lineNew = (() => { let o = ls; for (let j = 0; j < i; j++) o += lines[j].length + 1; return o; })();
        const base = lineNew + add;       // where this line starts after the edit
        const d = delta[i];
        const c2 = d >= 0 ? (col === 0 ? 0 : col + d) : Math.max(0, col + d);
        return base + c2;
      };
      const outOurs = [...new Set(ours.map(mapChar))].sort((a, b) => a - b);
      return { text: text.slice(0, ls) + ins + text.slice(le), selection: [caret(s), caret(e)], ours: outOurs, edit: ins === text.slice(ls, le) ? null : { from: ls, to: le, ins } };
    }

    // Python: a line that starts a block (if, for, def, else...) but has no colon yet. Returns where the colon goes, or -1.
    function colonSpot(text, end, lang) {
      if (!lang || lang.key !== "py") return -1;
      const ls = lineStart(text, end), le = lineEnd(text, end), line = text.slice(ls, le);
      const m = /^[ \t]*(?:(?:if|elif|while|for|def|class|with|except)\b|async[ \t]+(?:def|for|with)\b|(else|try|finally)\b)/.exec(line);
      if (!m) return -1;
      const kw0 = ls + /^[ \t]*/.exec(line)[0].length, toks = tokens(text, lang);
      if (toks.some((k) => k.s <= kw0 && kw0 < k.e)) return -1;                       // inside a string or comment
      const com = toks.find((k) => k.t === "comment" && k.s >= kw0 && k.s < le);
      let ce = com ? com.s : le;
      while (ce > kw0 && (text[ce - 1] === " " || text[ce - 1] === "\t")) ce--;
      if (end < ce) return -1;                                                          // caret is in the middle of the statement
      if (m[1] && text.slice(kw0 + m[1].length, ce).trim() !== "") return -1;          // else/try/finally take nothing
      let depth = 0;
      for (let i = kw0; i < ce; i++) {
        const k = toks.find((x) => x.s <= i && i < x.e);
        if (k) { i = k.e - 1; continue; }
        const c = text[i];
        if (OPEN[c]) depth++; else if (CLOSE[c]) depth--;
        else if (c === ":" && depth === 0 && text[i + 1] !== "=") return -1;           // already has its colon (or is a one-liner)
      }
      if (depth > 0) return -1;
      if (check(text.slice(0, ce), lang).some((q) => /never closed/.test(q.msg))) return -1;   // statement continues on the next line
      return ce;
    }
    // else / elif / except / finally: where should this line's indent go? Returns the indent of its if/try/..., or -1.
    function dedentFor(text, ls, lang) {
      if (!lang || lang.key !== "py") return -1;
      const line = text.slice(ls, lineEnd(text, ls));
      const m = /^( *)(else|elif|except|finally)\b/.exec(line);
      if (!m || !m[1].length || kindOfChar(text, ls + m[1].length, lang) !== "code") return -1;
      const need = { else: /^(if|elif|for|while|try|except)\b/, elif: /^(if|elif)\b/, except: /^(try|except)\b/, finally: /^(try|except|else)\b/ }[m[2]];
      for (let p = ls; p > 0;) {
        const st = lineStart(text, p - 1), l = text.slice(st, p - 1);
        p = st;
        if (l.trim() === "") continue;
        const li = /^ */.exec(l)[0].length;
        if (li < m[1].length) return need.test(l.slice(li)) ? li : -1;
      }
      return -1;
    }
    function colonResult(text, cs, end, ours, lang0) {
      const ls = lineStart(text, end), le = lineEnd(text, end);
      const lead = /^[ \t]*/.exec(text.slice(ls, le))[0], tg = dedentFor(text, ls, lang0);
      const newLead = tg >= 0 ? " ".repeat(tg) : lead, d = newLead.length - lead.length;
      const ins = newLead + text.slice(ls + lead.length, cs) + ":" + text.slice(cs, le) + "\n" + newLead + INDENT;
      const o = ours.map((q) => (q < ls ? q : q < le ? q + d : q + ins.length - (le - ls)));
      return { text: text.slice(0, ls) + ins + text.slice(le), selection: [ls + ins.length, ls + ins.length], ours: o, edit: { from: ls, to: le, ins } };
    }

    function handle(text, sel, key, settings, oursIn, lang) {
      const ours = cleanOurs(text, oursIn), has = new Set(ours);
      const s = Math.min(sel[0], sel[1]), e = Math.max(sel[0], sel[1]), collapsed = s === e;
      const k = key.key;

      /* ----- typed characters ----- */
      if (k.length === 1) {
        if (k === ":" && collapsed && settings.autoIndent && lang && lang.key === "py") {
          const ls = lineStart(text, s), tg = dedentFor(text, ls, lang);
          if (tg >= 0 && ctxAt(text, s, lang) === "code") {
            const lead = /^ */.exec(text.slice(ls, s))[0], ins = " ".repeat(tg) + text.slice(ls + lead.length, s) + ":", d = tg - lead.length;
            const o = ours.map((q) => (q < ls ? q : q < s ? q + d : q + ins.length - (s - ls)));
            return { text: text.slice(0, ls) + ins + text.slice(s), selection: [ls + ins.length, ls + ins.length], ours: o, edit: { from: ls, to: s, ins } };
          }
        }
        const isOpen = !!OPEN[k], isQuote = quoteOk(k, lang);
        // typing a closer that is already there and ours: type over it (and over our closers in between)
        if (collapsed && (CLOSE[k] || isQuote || k === '"' || k === "'" || k === "`")) {
          const run = [];
          for (let j = s; has.has(j); j++) run.push(j);
          const hit = run.findIndex((q) => text[q] === k);
          if (hit >= 0) {
            const to = run[hit] + 1;
            return caretOnly(text, to, to, ours.filter((q) => q < s || q >= to));
          }
        }
        if (!settings.autoClose) return null;
        if (isOpen || isQuote) {
          const close = isOpen ? OPEN[k] : k;
          if (!collapsed) {                                   // wrap the selection
            if (ctxAt(text, s, lang) !== "code" || ctxAt(text, e, lang) !== "code") return null;
            const o = ours.map((q) => (q < s ? q : q < e ? q + 1 : q + 2));
            return { text: text.slice(0, s) + k + text.slice(s, e) + close + text.slice(e), selection: [s + 1, e + 1], ours: o, edit: { from: s, to: e, ins: k + text.slice(s, e) + close } };
          }
          if (ctxAt(text, s, lang) !== "code") return null;
          const next = text[s];
          if (next !== undefined && !NEXT_OK.test(next)) return null;
          if (isQuote && !isOpen) {
            const prev = text[s - 1];
            if (prev === "\\" || prev === k) return null;
            if (prev && WORD.test(prev)) {
              const w = /[\p{L}\p{N}_]+$/u.exec(text.slice(0, s))[0];
              if (!(lang && lang.key === "py" && (k === '"' || k === "'") && PY_PREFIX.test(w))) return null;
            }
          }
          return result(text, s, s, k + close, s + 1, s + 1, ours, [s + 1]);
        }
        return null;
      }

      /* ----- Backspace ----- */
      if (k === "Backspace") {
        if (!collapsed || s === 0) return null;
        if (has.has(s)) {
          const c = text[s], opener = CLOSE[c] || c;
          if (text[s - 1] === opener) return result(text, s - 1, s + 1, "", s - 1, s - 1, ours);
        }
        if (settings.autoIndent) {
          const before = text.slice(lineStart(text, s), s);
          if (before.length > 0 && /^ +$/.test(before)) {
            const n = ((before.length - 1) % 4) + 1;
            return result(text, s - n, s, "", s - n, s - n, ours);
          }
        }
        return null;
      }

      /* ----- Enter / Shift+Enter ----- */
      if (k === "Enter") {
        const ind = settings.autoIndent ? newIndent(text, s, lang) : "";
        const base = settings.autoIndent ? /^[ \t]*/.exec(text.slice(lineStart(text, s), s))[0] : "";
        if (key.shift) {
          if (collapsed && OPEN[text[s - 1]] && OPEN[text[s - 1]] === text[s]) {      // foo(|) -> three lines, closer below
            const inner = base + (settings.autoIndent ? INDENT : "");
            return result(text, s, s, "\n" + inner + "\n" + base, s + 1 + inner.length, s + 1 + inner.length, ours);
          }
          return result(text, s, e, "\n" + ind, s + 1 + ind.length, s + 1 + ind.length, ours);
        }
        if (collapsed && settings.enterRemoves && has.has(s)) {                        // foo(|) -> our closers disappear
          let end = s;
          while (has.has(end)) end++;
          return result(text, s, end, "\n" + ind, s + 1 + ind.length, s + 1 + ind.length, ours);
        }
        if (collapsed && has.has(s)) {                                                 // foo(|) -> foo() and a new line: our closers stay on this line
          let end = s;
          while (has.has(end)) end++;
          if (settings.autoIndent) { const cs = colonSpot(text, end, lang); if (cs >= 0) return colonResult(text, cs, end, ours, lang); }
          const ind2 = settings.autoIndent ? newIndent(text, end, lang) : "";
          return result(text, end, end, "\n" + ind2, end + 1 + ind2.length, end + 1 + ind2.length, ours);
        }
        if (!settings.autoIndent) return null;
        if (collapsed) { const cs = colonSpot(text, s, lang); if (cs >= 0) return colonResult(text, cs, s, ours, lang); }
        return result(text, s, e, "\n" + ind, s + 1 + ind.length, s + 1 + ind.length, ours);
      }

      /* ----- Tab / Shift+Tab ----- */
      if (k === "Tab" && settings.autoIndent) {
        if (!key.shift && collapsed) return result(text, s, s, INDENT, s + INDENT.length, s + INDENT.length, ours);
        return blockEdit(text, s, e, ours, !!key.shift);
      }
      return null;
    }

    // Layer 1 problems: unmatched or mismatched ( ) [ ] { } and unclosed strings. Brackets inside strings and comments are ignored.
    function check(text, lang) {
      const out = [];
      if (!lang || !lang.token) return out;
      const toks = tokens(text, lang), stack = [];
      const lineOf = (p) => { let n = 1; for (let i = text.indexOf("\n"); i >= 0 && i < p; i = text.indexOf("\n", i + 1)) n++; return n; };
      let ti = 0;
      for (let i = 0; i < text.length; i++) {
        while (ti < toks.length && toks[ti].e <= i) ti++;
        if (ti < toks.length && toks[ti].s <= i) { i = toks[ti].e - 1; continue; }
        const c = text[i];
        if (OPEN[c]) stack.push(i);
        else if (CLOSE[c]) {
          if (!stack.length) out.push({ s: i, e: i + 1, msg: "`" + c + "` has no matching `" + CLOSE[c] + "`" });
          else if (text[stack[stack.length - 1]] !== CLOSE[c]) { const o = stack.pop(); out.push({ s: i, e: i + 1, msg: "`" + c + "` does not match `" + text[o] + "` on line " + lineOf(o) }); }
          else stack.pop();
        } else if (quoteOk(c, lang) && !(i > 0 && WORD.test(text[i - 1]))) {
          out.push({ s: i, e: Math.max(i + 1, lineEnd(text, i)), msg: "string is not closed" });
        }
      }
      for (const o of stack) out.push({ s: o, e: o + 1, msg: "`" + text[o] + "` is never closed" });
      return out.sort((a, b) => a.s - b.s).slice(0, 50).map((q) => ({ s: q.s, e: q.e, line: lineOf(q.s), msg: q.msg }));
    }

    return { handle, shiftOurs, shiftOursByDiff, ctxAt, check, INDENT };
  })();
  /* ===== END EDIT ENGINE ===== */

  /* ---------- stopper: typing stops at the right edge ---------- */
  const meter = document.createElement("canvas").getContext("2d");
  function maxCols() {
    meter.font = getComputedStyle(codeEl.el).font;
    const w = meter.measureText("0").width || 9;
    return Math.max(1, Math.floor((codeEl.clientWidth - 28) / w) - 1);
  }
  function lineLenAfter(add) {
    const v = codeEl.value, s = codeEl.selectionStart, e = codeEl.selectionEnd;
    const ls = v.lastIndexOf("\n", s - 1) + 1;
    let le = v.indexOf("\n", e);
    if (le < 0) le = v.length;
    return (s - ls) + (le - e) + add;
  }
  codeEl.addEventListener("beforeinput", (e) => {
    if (settings.stopper && !engineBusy && e.inputType === "insertText" && e.data && lineLenAfter(e.data.length) > maxCols()) e.preventDefault();
  });
  refresh();

  /* ---------- Phase 4: layout: console dock (bottom/right), split editor (two panes), presets ---------- */
  // L is saved. pane[n] = index of the tab shown in pane n; focus = the pane that Run, typing and the console follow (pane[focus] === active).
  const L2KEY = "cronoff-layout";
  const L = { dock: "bottom", dockSet: false, split: "none", splitLast: "v", fr: { right: 0.45, bottom: 0.4 }, sf: 0.5, pa: [-1, -1], fo: 0 };
  try {
    const sv = JSON.parse(localStorage.getItem(L2KEY) || "null");
    if (sv) {
      if (sv.dock === "right" || sv.dock === "bottom") L.dock = sv.dock;
      L.dockSet = sv.dockSet === true;
      if (["none", "v", "h"].includes(sv.split)) L.split = sv.split;
      if (sv.splitLast === "v" || sv.splitLast === "h") L.splitLast = sv.splitLast;
      if (sv.fr) for (const k of ["right", "bottom"]) if (typeof sv.fr[k] === "number" && sv.fr[k] >= 0.1 && sv.fr[k] <= 0.9) L.fr[k] = sv.fr[k];
      if (typeof sv.sf === "number" && sv.sf >= 0.1 && sv.sf <= 0.9) L.sf = sv.sf;
      if (Array.isArray(sv.pa)) L.pa = [sv.pa[0] | 0, sv.pa[1] | 0];
      L.fo = sv.fo === 1 ? 1 : 0;
    }
  } catch {}
  const pane = [active, -1], shown = [null, null], paneEls = [$("pane1"), $("pane2")], areaEl = $("editorArea"), paneDiv = $("paneDiv");
  let focus = 0;
  const narrowMq = window.matchMedia("(max-width: 699px)"), coarseMq = window.matchMedia("(pointer: coarse)");
  const isNarrow = () => narrowMq.matches;
  const curSplit = () => (isNarrow() ? "none" : L.split);
  // Phones turned sideways keep the old behaviour (console beside the code) until you choose a dock yourself.
  const curDock = () => window.CronoffLayout.dockOf();   // Phase 12: the layout tree decides where the console is
  const otherPick = (i) => (files.length < 2 ? -1 : (i + 1) % files.length);
  function saveLayout() {
    L.pa = [pane[0], pane[1]]; L.fo = focus;
    try { localStorage.setItem(L2KEY, JSON.stringify(L)); } catch {}
  }
  function loadPane(n, force) {
    const j = pane[n], ed = eds[n];
    if (j < 0 || j >= files.length) return;
    const f = files[j];
    if (!force && shown[n] === f.id) return;
    shown[n] = f.id;
    if (ed.presetBps) ed.presetBps(f.bps || []);   // Phase 11: breakpoints of this tab
    ed.value = f.code;
    ed.scrollTop = 0; ed.scrollLeft = 0;
    ed.setLang(langOf(f.name));
    if (ed.setReadOnly) ed.setReadOnly(!!f.ro);   // Phase 7
    if (window.CronoffDebug) window.CronoffDebug.paint(ed, f);   // Phase 11: current line of a paused program
  }
  function updatePaneHeads() {
    const sp = curSplit() !== "none";
    for (let n = 0; n < 2; n++) {
      const el = paneEls[n], f = files[pane[n]];
      el.classList.toggle("focus", !sp || n === focus);
      if (sp && n === focus) el.setAttribute("aria-current", "true"); else el.removeAttribute("aria-current");
      const nm = el.querySelector(".paneName"), t = f ? f.name : "";
      if (nm.textContent !== t) nm.textContent = t;
    }
  }
  // Initial panes: restore the saved pair when it is still valid.
  (() => {
    const [p0, p1] = L.pa, ok = (v) => v >= 0 && v < files.length;
    if (L.split !== "none" && files.length > 1 && ok(p0) && ok(p1) && p0 !== p1 && (L.fo ? p1 : p0) === active) { pane[0] = p0; pane[1] = p1; focus = L.fo; }
    else if (L.split !== "none" && files.length > 1) { pane[0] = active; pane[1] = otherPick(active); focus = 0; }
    else { L.split = "none"; }
    curEd = eds[focus];
    loadPane(0, true);
    if (pane[1] >= 0) loadPane(1, true);
  })();

  const isHoriz = () => curDock() === "right";
  // Narrowest the editor may get: wide enough to show the longest line.
  function neededEditor() {
    meter.font = getComputedStyle(codeEl.el).font;
    const w = meter.measureText("0").width || 9;
    let longest = 0;
    for (const ln of codeEl.value.split("\n")) longest = Math.max(longest, ln.replace(/\t/g, "    ").length);
    return codeEl.gutterWidth + 28 + Math.ceil((longest + 1) * w) + 17;
  }
  // Shortest the editor may get: tall enough to show every line.
  if (window.CronoffI18n) window.CronoffI18n.onChange(() => { applyLayout(); renderTabs(); if (problems.length) showBar(); });
  function neededEditorH() {
    const lh = parseFloat(getComputedStyle(codeEl.el).lineHeight) || 23.2;
    const lines = codeEl.value.split("\n").length;
    return document.querySelector("#editorSec .tab").offsetHeight + 28 + Math.ceil(lines * lh) + 2;
  }
  // Largest share of the space the console may take. With two panes the editors scroll, so only the plain limit applies.
  function maxFrac(total) {
    if (curSplit() !== "none") return 0.85;
    const need = isHoriz() ? neededEditor() : neededEditorH();
    const room = (total - need) / total;
    if (room < 0.15) return 0.85; // not enough space for both: move freely
    return Math.min(0.85, room);
  }
  const PRESET_OF = (sp, dock) => (sp === "none" && dock === "bottom" ? "single" : sp === "v" && dock === "bottom" ? "splitv" : sp === "h" && dock === "bottom" ? "splith" : sp === "none" && dock === "right" ? "right" : "custom");
  function applyLayout() {
    const narrow = isNarrow(), dock = curDock(), sp = curSplit();
    paneDiv.setAttribute("aria-valuemin", "15"); paneDiv.setAttribute("aria-valuemax", "85");
    paneDiv.setAttribute("aria-valuenow", String(Math.round(Math.min(0.85, Math.max(0.15, L.sf)) * 100)));
    paneDiv.setAttribute("aria-orientation", sp === "h" ? "horizontal" : "vertical");
    document.body.classList.toggle("narrow", narrow);
    // A phone-sized window shows one pane: make sure it is the pane you are using.
    if (narrow && focus === 1) {
      pane.reverse(); focus = 0; curEd = eds[0];
      loadPane(0, true); loadPane(1, true);
      refresh();
    }
    areaEl.dataset.split = sp;
    $("rotate").textContent = dock === "right" ? t("ui.console_right", "Console: Right") : t("ui.console_bottom", "Console: Bottom");
    $("rotate").setAttribute("aria-label", t("layout.console_position", "Console position: {now}. Click to move it to the {next}.", { now: dock === "right" ? t("pos.right", "right") : t("pos.bottom", "bottom"), next: dock === "right" ? t("pos.bottom", "bottom") : t("pos.right", "right") }));
    $("splitBtn").setAttribute("aria-pressed", String(sp !== "none"));
    $("splitBtn").textContent = sp === "none" ? t("ui.split", "Split") : t("ui.unsplit", "Unsplit");
    if (sp !== "none") {
      const o = 1 - focus;
      if (!(pane[o] >= 0 && pane[o] < files.length) || pane[o] === pane[focus]) { pane[o] = otherPick(pane[focus]); shown[o] = null; }   // coming back from a phone-sized window
      loadPane(o);
      paneEls[0].style.flexBasis = "calc((100% - 7px) * " + L.sf + ")";
      paneEls[1].style.flexBasis = "";
    } else {
      paneEls[0].style.flexBasis = ""; paneEls[1].style.flexBasis = "";
    }
    updatePaneHeads();
  }
  function setSplit(mode) {
    if (isNarrow() && mode !== "none") { L.split = mode; L.splitLast = mode; saveLayout(); applyLayout(); return; }   // remembered for when the window is wide again
    if (mode !== "none" && files.length < 2) {   // two panes need two tabs: make a new empty one
      files.push({ id: newFileId(), name: uniqueName("untitled." + newExt(), -1), code: "", stdin: "" });
    }
    if (mode === "none") {
      if (L.split !== "none") L.splitLast = L.split;
      L.split = "none";
      focus = 0; pane[0] = active; pane[1] = -1; shown[1] = null;
      curEd = eds[0]; loadPane(0);
    } else {
      L.split = mode; L.splitLast = mode;
      const o = pane[1 - focus] >= 0 && pane[1 - focus] < files.length && pane[1 - focus] !== active ? pane[1 - focus] : otherPick(active);
      pane[focus] = active; pane[1 - focus] = o;
      shown[1 - focus] = null;
    }
    saveFiles(); saveLayout(); applyLayout(); renderTabs(); refresh();
  }
  function toggleSplit() { if (!isNarrow()) setSplit(L.split === "none" ? L.splitLast : "none"); }
  function focusPane(n) {
    if (curSplit() === "none" || focus === n || pane[n] < 0) return;
    switchTo(pane[n]);
  }
  function applyPreset(v) {
    if (v === "custom") return;
    L.dock = v === "right" ? "right" : "bottom"; L.dockSet = true;
    setSplit(v === "splitv" ? "v" : v === "splith" ? "h" : "none");
  }
  $("rotate").addEventListener("click", () => { window.CronoffLayout.toggleDock(); applyLayout(); });
  $("splitBtn").addEventListener("click", () => { toggleSplit(); codeEl.focus(); });
  paneEls.forEach((el, n) => {
    el.addEventListener("pointerdown", () => focusPane(n), true);
    el.addEventListener("focusin", () => focusPane(n));
    el.querySelector(".paneX").addEventListener("click", () => {   // close this pane: the other one stays
      if (curSplit() === "none") return;
      const keep = pane[1 - n];
      if (keep < 0) return;
      L.splitLast = L.split; L.split = "none";
      shown[0] = null; shown[1] = null;
      switchTo(keep); eds[0].focus();
    });
  });
  window.addEventListener("resize", applyLayout);
  narrowMq.addEventListener("change", () => { applyLayout(); saveLayout(); });
  codeEl.addEventListener("input", applyLayout);
  document.addEventListener("keydown", (e) => {   // Ctrl+1 / Ctrl+2 pane (Alt+1 / Alt+2 too: browsers keep Ctrl+1..8 for their own tabs)
    if (e.defaultPrevented || e.isComposing || e.shiftKey) return;
    const mod = e.ctrlKey || e.metaKey;                       // Ctrl+\ (split) is now the "Toggle split" command of Phase 5
    const n = (e.key === "1" || e.code === "Digit1") ? 0 : (e.key === "2" || e.code === "Digit2") ? 1 : -1;
    if (n < 0 || !(mod ? !e.altKey : e.altKey)) return;
    if (curSplit() === "none") return;
    e.preventDefault(); focusPane(n); eds[n].focus();
  }, true);

  // Drag the divider between the console and the editor. The size is saved for each dock.
  resizer.addEventListener("pointerdown", (e) => {
    resizer.setPointerCapture(e.pointerId);
    resizer.classList.add("drag");
    mainEl.classList.add("dragging");
  });
  resizer.addEventListener("pointermove", (e) => {
    if (!resizer.hasPointerCapture(e.pointerId)) return;
    const r = mainEl.getBoundingClientRect(), dock = curDock();
    let size, total;
    if (dock === "right") { size = r.right - e.clientX; total = r.width; }
    else                  { size = r.bottom - e.clientY; total = r.height; }
    total -= 7;
    L.fr[dock] = Math.min(maxFrac(total), Math.max(0.15, size / total));
    applyLayout();
  });
  const endDrag = (e) => {
    resizer.classList.remove("drag");
    mainEl.classList.remove("dragging");
    if (resizer.hasPointerCapture(e.pointerId)) resizer.releasePointerCapture(e.pointerId);
    saveLayout();
  };
  resizer.addEventListener("pointerup", endDrag);
  resizer.addEventListener("pointercancel", endDrag);

  // Drag the divider between the two panes (or use the arrow keys on it).
  const setSf = (v) => { L.sf = Math.min(0.85, Math.max(0.15, v)); applyLayout(); };
  paneDiv.addEventListener("pointerdown", (e) => { paneDiv.setPointerCapture(e.pointerId); paneDiv.classList.add("drag"); areaEl.classList.add("dragging"); });
  paneDiv.addEventListener("pointermove", (e) => {
    if (!paneDiv.hasPointerCapture(e.pointerId)) return;
    const r = areaEl.getBoundingClientRect();
    setSf(curSplit() === "v" ? (e.clientX - r.left) / (r.width - 7) : (e.clientY - r.top) / (r.height - 7));
  });
  const endPaneDrag = (e) => {
    paneDiv.classList.remove("drag"); areaEl.classList.remove("dragging");
    if (paneDiv.hasPointerCapture(e.pointerId)) paneDiv.releasePointerCapture(e.pointerId);
    saveLayout();
  };
  paneDiv.addEventListener("pointerup", endPaneDrag);
  paneDiv.addEventListener("pointercancel", endPaneDrag);
  paneDiv.addEventListener("keydown", (e) => {
    const sp = curSplit(), k = e.key;
    if (k === "Home" || k === "End") { e.preventDefault(); setSf(k === "Home" ? 0.15 : 0.85); saveLayout(); return; }
    const d = sp === "v" ? (k === "ArrowLeft" ? -0.02 : k === "ArrowRight" ? 0.02 : 0) : (k === "ArrowUp" ? -0.02 : k === "ArrowDown" ? 0.02 : 0);
    if (!d) return;
    e.preventDefault(); setSf(L.sf + d); saveLayout();
  });
  applyLayout();

  /* ---------- tabs ---------- */
  const tabsEl = $("tabs");
  const MAX_TABS = 12;
  let renaming = false;
  const runs = {};        // tabId -> { key, input, ctl, slot, err }: the tabs that are running (or waiting) right now
  const pool = {};        // language key -> list of workers ("slots"); one slot runs one program at a time
  const queue = [];       // tab ids waiting for a free slot
  const tabMark = {};     // tabId -> "err" when its last run ended with errors
  let gfxOwner = null;    // tabId that owns the one graphics canvas (and sound)
  function splitExt(n) {
    const i = n.lastIndexOf(".");
    return i > 0 ? [n.slice(0, i), n.slice(i)] : [n, ""];
  }
  // A long name is cut before the extension, so the language stays the same. A very long "extension" is just text after a dot.
  function fitName(n, max = 60) {
    if (n.length <= max) return n;
    const [base, ext] = splitExt(n);
    const e = ext.length <= 16 && ext.length < max ? ext : "";
    return (e ? base : n).slice(0, max - e.length).replace(/[\uD800-\uDBFF]$/, "") + e;
  }
  // The extension is whatever the user types: it picks the language. No extension typed = keep the old one.
  function cleanName(s, old) {
    s = s.replace(/[\\/:*?"<>|\x00-\x1f]/g, "").trim().replace(/\s+/g, "_");
    if (!s) return null;
    const e = splitExt(old)[1];
    if (!s.includes(".") && e) s += e;
    return fitName(s);
  }
  function uniqueName(name, skip) {
    name = fitName(name);
    const taken = new Set(files.map((f, i) => (i === skip ? "" : f.name.toLowerCase())));
    if (!taken.has(name.toLowerCase())) return name;
    const [base, ext] = splitExt(name);
    let n = 2;
    const numbered = () => fitName(base, Math.max(1, 60 - ext.length - String(n).length - 1)) + "_" + n + ext;
    while (taken.has(numbered().toLowerCase())) n++;
    return numbered();
  }
  function switchTo(i) {
    let split = curSplit() !== "none";
    if (L.split !== "none" && files.length < 2) { L.split = "none"; split = false; }
    if (split) {
      const o = 1 - focus;
      if (!(pane[o] >= 0 && pane[o] < files.length)) pane[o] = otherPick(i);
      if (i === pane[o]) focus = o; else pane[focus] = i;    // a tab that is already open in the other pane: just focus that pane
    } else { focus = 0; pane[0] = i; pane[1] = -1; shown[1] = null; }
    active = i;
    curEd = eds[focus];
    tabMark[files[i].id] = "";
    loadPane(focus);
    stdinBox.value = files[i].stdin || "";
    stdinBox.readOnly = !!files[i].ro;
    refresh();
    applyLayout();
    renderTabs();
    saveFiles(); saveLayout();
    paintOut();
    syncInput();
    syncLang();
  }
  function addTab() {
    if (files.length >= MAX_TABS) { uiAlert(t("sync.no_room_text", "Close a tab first: {n} tabs are open.", { n: MAX_TABS }), t("sync.no_room", "No room for a new tab")); return; }
    files.push({ id: newFileId(), name: uniqueName("untitled." + newExt(), -1), code: "", stdin: "" });
    switchTo(files.length - 1);
    codeEl.focus();
  }
  const closing = new Set();   // tab ids whose close question is already open
  async function closeTab(i) {
    if (files.length < 2) return;
    const f = files[i];
    if (!f || closing.has(f.id)) return;
    const closeMsg = f.src && isDirty(f) ? (f.src === "folder" ? t("tab.close_dirty_folder", '"{name}" has unsaved changes. They will be lost (the file in the folder stays as it was last saved).', { name: f.name }) : t("tab.close_dirty", '"{name}" has unsaved changes. They will be lost.', { name: f.name }))
      : f.src === "folder" ? t("tab.close_folder", '"{name}" closes here. The file stays in the folder.', { name: f.name }) : t("tab.close_delete", '"{name}" and its code will be deleted.', { name: f.name });
    const runMsg = runs[f.id] ? " " + t("tab.close_running", "The program running in it will be stopped.") : "";
    closing.add(f.id);
    const yes = await uiConfirm(closeMsg + runMsg, t("tab.close_title", "Close this tab?"), t("tab.close_ok", "Close tab"), true);
    closing.delete(f.id);
    if (!yes) return;
    i = files.indexOf(f);
    if (i < 0 || files.length < 2) return;
    if (window.CronoffLive) window.CronoffLive.tabClosing(files[i].id);   // Phase 6: closing a live tab leaves the session
    stopRun(files[i].id, true);
    delete bufs[files[i].id]; delete runErr[files[i].id];
    if (previews[files[i].id]) { previews[files[i].id].remove(); delete previews[files[i].id]; }
    files.splice(i, 1);
    if (i < active) active -= 1;
    active = Math.min(active, files.length - 1);
    // Panes: a closed tab that was open in a pane joins the two panes back into one; otherwise just renumber.
    if (curSplit() !== "none" && (pane[0] === i || pane[1] === i)) { L.split = "none"; pane[0] = active; pane[1] = -1; focus = 0; }
    else for (let n = 0; n < 2; n++) if (pane[n] > i) pane[n] -= 1;
    shown[0] = null; shown[1] = null;
    switchTo(active);
  }
  function startRename(i, label) {
    renaming = true;
    const f = files[i];            // by object: tabs can be closed or moved while the name is being typed
    const inp = document.createElement("input");
    inp.id = "fnameInput";
    inp.value = f.name;
    inp.maxLength = 255;           // cleanName cuts to 60 and keeps the extension
    inp.setAttribute("aria-label", t("tab.file_name", "File name"));
    label.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      renaming = false;
      endRename = null;
      const at = files.indexOf(f);
      if (save && at >= 0) {
        const n = cleanName(inp.value, f.name);
        if (n && f.src === "folder" && window.CronoffFS) window.CronoffFS.renameTab(f, n);   // Phase 6: renames the real file; the tab label follows when it is done
        else if (n) { f.name = uniqueName(n, at); saveFiles(); }
      }
      label.textContent = f.name;
      if (inp.isConnected) inp.replaceWith(label);
      patchTabs();                 // in place: a full redraw here would swallow the click that ended the rename
      if (save) { refresh(); syncLang(); updatePaneHeads(); }
    };
    endRename = () => finish(true);
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); finish(true); }
      else if (e.key === "Escape") finish(false);
    });
    inp.addEventListener("blur", () => finish(true));
  }
  let endRename = null;
  function tabState(f, i) {
    const rn = runs[f.id];
    return rn ? (rn.input ? "input" : (!rn.slot && !rn.ctl ? "wait" : "run")) : (tabMark[f.id] === "err" && i !== active ? "err" : "");
  }
  function indicator(state) {
    const ind = document.createElement("span");
    ind.className = "ind " + state;
    ind.title = { input: window.t("tab.state_input", "Waiting for your input"), wait: window.t("tab.state_wait", "Waiting for a free run slot"), run: window.t("tab.state_run", "Running"), err: window.t("tab.state_err", "Finished with errors") }[state];
    return ind;
  }
  // Updates run marks and close labels without replacing the tabs, so a name that is being typed survives.
  function patchTabs() {
    for (const el of tabsEl.querySelectorAll(".ftab")) {
      const i = files.findIndex((f) => String(f.id) === el.dataset.fid);
      if (i < 0) continue;
      const old = el.querySelector(".ind"), state = tabState(files[i], i);
      if (old) old.remove();
      if (state) el.querySelector(".tn").prepend(indicator(state));
      const x = el.querySelector("button.x");
      if (x) x.setAttribute("aria-label", window.t("tab.close_named", "Close {name}", { name: files[i].name }));
    }
  }
  function renderTabs() {
    if (endRename) endRename();    // a redraw would remove the name box: keep what was typed first
    const had = tabsEl.contains(document.activeElement) ? document.activeElement : null;
    const hadFid = had && had.closest(".ftab") ? had.closest(".ftab").dataset.fid : "";
    tabsEl.textContent = "";
    files.forEach((f, i) => {
      const t = document.createElement("div");
      t.className = "ftab" + (i === active ? " active" : "") + (curSplit() !== "none" && i === pane[1 - focus] ? " other" : "");
      t.setAttribute("role", "presentation");
      // the tab itself and its close button are siblings: a button inside a tab is not reachable by screen readers
      const tn = document.createElement("div");
      tn.className = "tn";
      tn.setAttribute("role", "tab");
      tn.setAttribute("aria-selected", String(i === active));
      tn.tabIndex = i === active ? 0 : -1;
      if (files.length > 1) tn.setAttribute("aria-keyshortcuts", "Delete");
      t.appendChild(tn);
      const state = tabState(f, i);
      if (state) tn.appendChild(indicator(state));
      t.dataset.fid = f.id;
      const label = document.createElement("span");
      label.textContent = f.name;
      label.title = (f.path ? f.path + (i === active ? " " + window.t("tab.rename_file", "(click to rename the file)") : "") : i === active ? window.t("tab.rename", "Click to rename") : f.name);
      if (window.CronoffLive && window.CronoffLive.isLive(f.id)) { const lv = document.createElement("span"); lv.className = "liveDot"; lv.title = window.t("live.tab_live", "Live tab"); lv.setAttribute("role", "img"); lv.setAttribute("aria-label", lv.title); tn.appendChild(lv); }
      tn.appendChild(label);
      if (isDirty(f)) { const u = document.createElement("span"); u.className = "udot"; u.title = window.t("tab.unsaved", "Unsaved changes"); u.setAttribute("role", "img"); u.setAttribute("aria-label", u.title); tn.appendChild(u); }
      if (files.length > 1) {
        const x = document.createElement("button");
        x.className = "x";
        x.type = "button";
        x.tabIndex = -1;   // keyboard: Delete on the tab
        x.textContent = "\u00d7";
        x.title = window.t("ui.close", "Close");
        x.setAttribute("aria-label", window.t("tab.close_named", "Close {name}", { name: f.name }));
        x.addEventListener("click", (e) => { e.stopPropagation(); closeTab(i); });
        t.appendChild(x);
      }
      const activate = () => {
        if (renaming) return;
        if (i === active) { if (!files[i].ro) startRename(i, label); } else switchTo(i);
      };
      t.addEventListener("click", activate);
      tn.addEventListener("keydown", (e) => {
        if (e.target !== tn) return;
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); return; }
        if (e.key === "Delete") { e.preventDefault(); closeTab(i); return; }
        const rtl = document.documentElement.dir === "rtl" ? -1 : 1;
        let j = e.key === "ArrowRight" ? i + rtl : e.key === "ArrowLeft" ? i - rtl : e.key === "Home" ? 0 : e.key === "End" ? files.length - 1 : null;
        if (j === null || renaming) return;
        e.preventDefault();
        j = (j + files.length) % files.length;
        if (j !== active) switchTo(j);
        const now = tabsEl.querySelector(".ftab.active .tn");
        if (now) now.focus();
      });
      tabsEl.appendChild(t);
    });
    const plus = document.createElement("button");
    plus.id = "newTab";
    plus.textContent = "+";
    plus.title = t("ui.new_file", "New file");
    plus.setAttribute("aria-label", t("ui.new_file", "New file"));
    if (files.length >= MAX_TABS) {   // L7: still clickable, so touch screens can read why no tab is added
      plus.setAttribute("aria-disabled", "true");
      plus.style.opacity = ".45";
      plus.title = t("sync.no_room_text", "Close a tab first: {n} tabs are open.", { n: MAX_TABS });
    }
    plus.addEventListener("click", addTab);
    tabsEl.appendChild(plus);
    const act = tabsEl.querySelector(".ftab.active");
    if (act) act.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (had) {
      const same = tabsEl.querySelector('.ftab[data-fid="' + CSS.escape(hadFid) + '"] .tn');
      const to = had.id === "newTab" ? plus : same || (act && act.querySelector(".tn"));
      if (to) to.focus({ preventScroll: true });
    }
  }
  renderTabs();

  /* ---------- download ---------- */
  $("download").addEventListener("click", () => {
    const blob = new Blob([codeEl.value], { type: (curKey() && LANGS[curKey()].mime) || "text/plain" });
    if (window.cronoffAndroid) {       // inside the Android app a blob link cannot be saved: hand the text to the app
      const u8 = new TextEncoder().encode(codeEl.value); let bin = "";
      for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      try { window.cronoffAndroid.save(files[active].name, blob.type || "text/plain", btoa(bin)); } catch {}
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = files[active].name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  /* ---------- output + worker ---------- */
  // Every tab owns its console: bufs[tabId] = [{text, cls}...]. Only the active tab's buffer is drawn in #out.
  const OUT_MAX = 2000, OUT_CHARS = 400000;
  const bufs = {};
  function tid() { return files[active].id; }
  function bufOf(id) { return bufs[id] || (bufs[id] = { items: [], chars: 0 }); }
  function spanOf(it) {
    const span = document.createElement("span");
    if (it.cls) span.className = it.cls;
    if (it.cls && it.cls !== "err" && /[\u0590-\u08FF]/.test(it.text)) span.dir = "rtl";   // translated terminal lines keep their word order
    span.textContent = it.text;
    return span;
  }
  function write(text, cls, id) {
    id = id || tid();
    text = String(text);
    if (text.length > OUT_CHARS) text = cutNote(text.length - OUT_CHARS) + text.slice(-OUT_CHARS);
    const b = bufOf(id), it = { text, cls: cls || "" };
    b.items.push(it); b.chars += text.length;
    let cut = 0;
    while (b.items.length - cut > 1 && (b.items.length - cut > OUT_MAX || b.chars > OUT_CHARS)) b.chars -= b.items[cut++].text.length;
    if (cut) b.items.splice(0, cut);
    if (id !== tid()) return;
    // 7e-3: follow new output only if the console was at the bottom, so scrolling up to read is not undone by the next chunk.
    const follow = scrollQ || outEl.scrollHeight - outEl.scrollTop - outEl.clientHeight < 40;
    outEl.appendChild(spanOf(it));
    for (let c = cut; c > 0 && outEl.firstChild; c--) outEl.removeChild(outEl.firstChild);
    if (follow && !scrollQ) scrollQ = requestAnimationFrame(() => { scrollQ = 0; outEl.scrollTop = outEl.scrollHeight; });   // one layout per frame, however fast the output comes
  }
  let scrollQ = 0;
  function cutNote(n) { return window.t("run.output_cut", "[{n} characters of output were left out]", { n }) + "\n"; }
  function clearOut(id) {
    id = id || tid();
    bufs[id] = { items: [], chars: 0 };
    if (id === tid()) outEl.textContent = "";
  }
  function paintOut() {   // show the active tab's console
    if (typeof showPreview === "function") showPreview();
    const frag = document.createDocumentFragment();
    for (const it of bufOf(tid()).items) frag.appendChild(spanOf(it));
    outEl.textContent = "";
    outEl.appendChild(frag);
    outEl.scrollTop = outEl.scrollHeight;
  }

  let offlineReady = false;
  let serverReady = false;   // is a code server connected? (only then are server languages offered)
  let serverLocal = false;   // is it the local server on this computer? (then it works offline too)
  const serverBase = () => String(settings.serverUrl || "").replace(/\/+$/, "");   // "" = this site
  // 7d-4b: the access code goes only to the server it was typed for.
  // B10: the code is kept for this browser session only. A code saved by an older version is moved, then erased.
  try {
    const old = localStorage.getItem("cronoff-access");
    if (old !== null) { localStorage.removeItem("cronoff-access"); sessionStorage.setItem("cronoff-access", old); }
  } catch {}
  function accessCode() {
    try {
      const code = sessionStorage.getItem("cronoff-access") || "";
      if (!code) return "";
      let to = localStorage.getItem("cronoff-access-for");
      if (to === null) { to = serverBase(); localStorage.setItem("cronoff-access-for", to); }
      return to === serverBase() ? code : "";
    } catch { return ""; }
  }
  const rt = {};          // one runtime per language: { worker, i32, bytes, state, label }
  const offline = {};     // per language: cached for offline use?
  // How many programs may run at once: the setting, held down on small phones (each Pyodide worker is heavy).
  function maxRun() {
    const mem = navigator.deviceMemory || 8, phone = /Android|iPhone|iPad|Mobi/i.test(navigator.userAgent);
    const cap = mem <= 2 ? 1 : phone ? 2 : 4;
    return Math.max(1, Math.min(cap, settings.maxRuns | 0 || 2));
  }
  function localCount() { let n = 0; for (const id in runs) if (runs[id].slot) n++; return n; }
  function hideInput() { inputRow.classList.remove("show"); inputEl.value = ""; }
  // The input row belongs to the active tab: show it only if that tab is waiting for input.
  function syncInput() {
    const run = runs[tid()];
    if (run && run.input) { if (!inputRow.classList.contains("show")) inputRow.classList.add("show"); }
    else hideInput();
  }
  function gRt() { const run = gfxOwner && runs[gfxOwner]; return run ? run.slot : null; }
  function curKey() { return langOf(files[active].name); }
  const usable = (k) => !!(k && LANGS[k] && (!LANGS[k].remote || serverReady));   // server languages need a connected code server
  const newExt = () => { const k = curKey(); return usable(k) ? LANGS[k].exts[0] : "py"; };   // a new file never gets a dead language

  // 7d-4b: "Tabs work together" only links tabs of the same kind, so shared code never reads your own tabs.
  // Untrusted tabs link only with tabs from the same share link; a live tab links with nothing.
  const shareOf = (f) => (f && f.un && f.sid && !f.lv ? f.sid.split(":")[0] : "");
  const linked = (f) => {
    if (!settings.linkTabs) return [];
    if (!f || !f.un) return files.filter((x) => !x.un);
    const g = shareOf(f);
    return g ? files.filter((x) => shareOf(x) === g) : [f];
  };
  const safeNote = (id) => write(window.t("share.safe_mode", "Safe mode: shared code cannot read your saved data or your other tabs. It can still use the internet, so do not type passwords or secrets into it.") + "\n", "info", id);

  function workerSource(key) {
    const L = LANGS[key];
    return $("w-common").textContent + (L.extra ? L.extra() : "") + $(L.worker).textContent + (L.after ? L.after() : "");
  }

  function updateUI() {
    const k = curKey(), r = k && rt[k];
    const me = tid(), run = runs[me];
    const langOk = !!(k && pool[k] && pool[k].some((x) => x.state === "ready"));
    const nm = k ? LANGS[k].name : "Code";
    codeEl.setAttribute("aria-label", nm + " code (Ctrl+Enter to run)");
    inputEl.setAttribute("aria-label", (run ? LANGS[run.key].name : nm) + " input");
    langSel.value = k || "";
    langSel.disabled = !!run;
    const rem = k && LANGS[k].remote, noWorker = k && (LANGS[k].preview || LANGS[k].assets);
    stdinPanel.hidden = !!noWorker;
    $("stdinHint").textContent = rem ? window.t("stdin.remote", "sent to the code server when you press Run") : window.t("stdin.hint", "Run reads one line per input. Empty: type it while the program runs.");
    runBtn.disabled = !!run || (rem ? (!serverReady || (!serverLocal && !navigator.onLine)) : !k || noWorker ? false : !langOk);
    stopBtn.disabled = !run;
    let t;
    if (noWorker) t = LANGS[k].preview ? window.t("status.html", "HTML · opens in a preview window · works offline") : window.t("run.css_note", "CSS is used by HTML tabs. Open the .html tab and press Run there.");
    else if (rem && !serverReady) t = window.t("status.no_server", "{name} needs a code server, which is not connected.", { name: nm });
    else if (rem && serverLocal) t = window.t("status.local", "{name} · runs on this computer (local server)", { name: nm });
    else if (rem) t = navigator.onLine ? window.t("status.remote", "{name} · runs on the code server (needs internet)", { name: nm }) : window.t("run.needs_internet", "{name} needs internet. You are offline.", { name: nm });
    else if (run && !run.slot && !run.ctl) t = window.t("status.waiting", "{name} is waiting for a free run slot ({n} at once). Press Stop to cancel.", { name: nm, n: maxRun() });
    else if (run && run.slot && run.slot.state !== "ready") t = window.t("run.starting", "Starting a new {name} runner...", { name: nm });
    else if (!crossOriginIsolated) t = window.t("status.not_isolated", "This browser cannot run code here. Reload the page, or open it in Chrome, Edge, Firefox or Safari.");
    else if (!k) t = window.t("status.unknown_type", "Unknown file type. Rename it to {list}.", { list: EXT_LIST });
    else if (!r && BIG_FIRST[k]) t = bigText(k);
    else if (!r || r.state === "loading") t = window.t("status.loading_lang", "Loading {name}...", { name: nm });
    else if (r.state === "fail") {
      const why = String(r.error || "").split("\n")[0].replace(/^(Uncaught )?Error: /, "").slice(0, 150);
      t = window.t("status.load_failed", "Could not load {name}.", { name: nm }) + (why ? " (" + why + ")" : "") + " " + ((r.tries || 0) < 5 ? window.t("status.trying_again", "Trying again...") : window.t("status.press_try_again", "Press Try again."));
    }
    else t = r.label + (offline[k] ? " \u00b7 " + window.t("status.offline_ready", "offline ready") : "");
    statusEl.textContent = t;
    statusEl.dataset.src = (r && r.src) || "";
    const bigWait = !!(k && BIG_FIRST[k] && !r && crossOriginIsolated);
    retryBtn.hidden = !(bigWait || (r && r.state === "fail" && !noWorker && !rem));
    retryBtn.textContent = bigWait ? window.t("ui.download", "Download") : window.t("ui.try_again", "Try again");
    if (window.CronoffShare) window.CronoffShare.sync();   // Phase 7: read-only state and the shared-code notice
    if (window.CronoffDebug) window.CronoffDebug.refresh();   // Phase 11: the Debug button
    if (window.CronoffIde) window.CronoffIde.refresh();   // Phase 10: which smart-completion engine this tab uses
    if (window.CronoffFmt) window.CronoffFmt();   // 7e-3: was a 400 ms timer
    if (window.CronoffClock) window.CronoffClock();   // 7e-3: the time-limit timer runs only while a program does
  }

  if (window.CronoffI18n) window.CronoffI18n.onChange(() => updateUI());
  function startSlot(key, r) {
    if (!crossOriginIsolated && !r.dbgForce) { updateUI(); return; }   // Phase 11: the debugger's fallback mode may start a runner without shared memory
    if (r.worker) r.worker.terminate();
    let sab, dsab;
    if (typeof SharedArrayBuffer === "function" && crossOriginIsolated) {
      sab = new SharedArrayBuffer(8 + 65536);
      r.i32 = new Int32Array(sab);
      r.bytes = new Uint8Array(sab, 8);
      r.gsab = new SharedArrayBuffer(16 + 256);   // mouse + key state for the graphics window
      r.gi32 = new Int32Array(r.gsab, 0, 4);
      r.gkeys = new Uint8Array(r.gsab, 16, 256);
      dsab = new SharedArrayBuffer(16 + 65536);   // Phase 11: commands to the debugger
      r.dflag = new Int32Array(dsab, 0, 4);
      r.dbytes = new Uint8Array(dsab, 16);
    } else { r.i32 = r.bytes = r.gsab = r.gi32 = r.gkeys = r.dflag = r.dbytes = null; }
    const url = URL.createObjectURL(new Blob([(r.safe ? $("w-safe").textContent : "") + workerSource(key)], { type: "text/javascript" }));
    // Shared code runs in a worker loaded from safe-worker.js: its own Content-Security-Policy also limits import().
    r.worker = new Worker(r.safe ? "safe-worker.js" : url);
    r.worker.onmessage = (ev) => onMsg(key, ev, r);
    if (r.safe) {
      r.worker.onerror = () => { if (r.state === "loading") onMsg(key, { data: { type: "fail", text: "safe-worker.js could not be loaded" } }, r); };
      r.worker.postMessage({ cronoffBoot: url });
    }
    r.worker.postMessage({ type: "init", sab, gsab: r.gsab || undefined, dsab, dbgBase: VENDOR });
    r.state = "loading"; r.label = ""; r.owner = null;
  }
  retryBtn.addEventListener("click", () => {
    const k = curKey(), r = k && rt[k];
    if (k && BIG_FIRST[k] && !r) askBig(k);
    else if (r && r.state === "fail") { r.tries = 0; clearTimeout(r.retryT); startSlot(k, r); updateUI(); }
  });
  window.addEventListener("online", () => {          // the internet is back: try everything that failed right now
    for (const k in pool) for (const x of pool[k]) if (x.state === "fail" && pool[k][0] === x) { x.tries = 0; clearTimeout(x.retryT); startSlot(k, x); }
    updateUI();
  });
  function startRt(key) {              // (re)load the first worker of a language
    const p = pool[key] || (pool[key] = [{}]);
    rt[key] = p[0];
    startSlot(key, p[0]);
    updateUI();
  }
  // A worker that is not busy: a ready one first, then one that is still loading, else a new one while the pool may grow.
  function freeSlot(key) {
    const p = pool[key] || [];
    const idle = (x) => !x.owner && x.worker;
    const got = p.find((x) => idle(x) && x.state === "ready") || p.find((x) => idle(x) && x.state === "loading");
    if (got) return got;
    if (p.length && p.length < maxRun() && crossOriginIsolated) { const x = {}; p.push(x); startSlot(key, x); return x; }
    return null;
  }
  function dropFromQueue(id) { const i = queue.indexOf(id); if (i >= 0) queue.splice(i, 1); }
  // Hands free workers to waiting tabs (first come, first served), starts the ones whose worker is ready.
  function pump() {
    for (let i = 0; i < queue.length;) {
      const id = queue[i], run = runs[id];
      if (!run) { queue.splice(i, 1); continue; }
      if (!run.slot) {
        if (localCount() >= maxRun()) { i++; continue; }
        const x = freeSlot(run.key);
        if (!x) { i++; continue; }
        const swap = !!x.safe !== !!run.safe;   // 7d-4b: shared and own code never use the same runner
        if (x.used || swap) {
          x.used = false;
          if (swap || crossOriginIsolated || x.dbgForce) { x.safe = !!run.safe; startSlot(run.key, x); x.recycling = true; }
        }
        x.owner = id; run.slot = x;
      }
      if (run.slot.state === "ready") { queue.splice(i, 1); begin(id); } else i++;
    }
    updateUI(); markTabs();
  }
  function markTabs() { if (renaming) patchTabs(); else renderTabs(); }
  // Idle runners are freed to save memory: a spare after 1 minute, a language no open tab uses after 5 minutes. They load again when needed.
  setInterval(() => {
    const now = Date.now();
    for (const key in pool) {
      const p = pool[key], used = files.some((f) => langOf(f.name) === key);
      for (let i = p.length - 1; i >= 0; i--) {
        const x = p[i];
        if (x.owner || x.state === "loading" || (gfxWrap.style.display === "block" && gfxOwner && x.lastTab === gfxOwner)) { x.idle = 0; continue; }
        if (!x.idle) { x.idle = now; continue; }
        if (now - x.idle < (i ? 60000 : 300000) || (i === 0 && (used || p.length > 1))) continue;
        if (x.worker) x.worker.terminate();
        x.worker = null; clearTimeout(x.retryT);
        p.splice(i, 1);
      }
      if (!p.length) { delete pool[key]; delete rt[key]; }
    }
  }, 15000);

  // Load the runtime for the open file's language (once; retried if it failed).
  // L10: a big first download is declared and confirmed before it starts.
  const BIG_FIRST = { rb: 30 };   // MB; the same size as the note in sw.js
  const bigText = (k) => window.t("lang.big_download", "{name} needs a one-time download of about {mb} MB.", { name: LANGS[k].name, mb: BIG_FIRST[k] });
  let asking = false;
  async function askBig(k) {
    if (asking) return;
    asking = true;
    let ok = false;
    try { ok = localStorage.getItem("cronoff-big-" + k) === "1" || !!(await caches.match(RUBY_BASE + "ruby+stdlib.wasm")) || !!(await caches.match(LANGS[k].probe)); } catch {}
    if (!ok) ok = await uiConfirm(bigText(k), LANGS[k].name, window.t("ui.download", "Download"));
    asking = false;
    if (!ok) { updateUI(); return; }
    try { localStorage.setItem("cronoff-big-" + k, "1"); } catch {}
    if (!rt[k]) startRt(k);
  }
  function syncLang() {
    const k = curKey();
    if (k && BIG_FIRST[k] && !rt[k]) askBig(k);
    else if (k && !LANGS[k].remote && !LANGS[k].preview && !LANGS[k].assets && (!rt[k] || rt[k].state === "fail")) startRt(k);
    updateUI();
  }

  /* UX 6: a short Hebrew explanation under common Python and JavaScript errors, only when the interface is in Hebrew */
  const HE_LANGS = { py: 1, js: 1, ts: 1 };
  const HE_HINTS = [   // [python or js, pattern for "Name: text", explanation]; $1 is taken from the pattern; the first match wins
    ["py", /expected an indented block/, "אחרי שורה שמסתיימת בנקודתיים (if, for, def, else) השורה הבאה חייבת להיות מוזחת. לחצו Tab בתחילת השורה."],
    ["py", /unexpected indent/, "השורה מוזחת, אבל שום דבר מעליה לא דורש זאת. מחקו את הרווחים המיותרים בתחילתה."],
    ["py", /unindent does not match|inconsistent use of tabs/, "הרווחים בתחילת השורה לא מיושרים עם השורות שמעליה."],
    ["py", /unterminated (?:triple-quoted )?(?:f-)?string|unterminated triple/, "חסרה מירכאה סוגרת. בדקו שלכל \" או ' יש בן זוג."],
    ["py", /was never closed/, "נפתח סוגר ולא נסגר. חפשו ) ] או } חסר."],
    ["py", /unmatched '|closing parenthesis .* does not match/, "יש סוגר סוגר שלא מתאים לסוגר פותח. בדקו את הסוגריים בשורה."],
    ["py", /expected ':'/, "חסרות נקודתיים (:) בסוף השורה."],
    ["py", /Missing parentheses in call to 'print'/, "ב-Python 3 צריך סוגריים: print(...)."],
    ["py", /^(?:SyntaxError|IndentationError|TabError)/, "Python לא מצליח לקרוא את השורה. חפשו נקודתיים, מירכאה או סוגר חסרים בשורה הזו או בשורה שמעליה."],
    ["py", /^NameError: name '([^']+)'/, "Python לא מכיר את השם $1. בדקו את האיות (אות גדולה ואות קטנה שונות), או הגדירו אותו לפני השימוש."],
    ["py", /^UnboundLocalError/, "המשתנה בשימוש בתוך הפונקציה לפני שקיבל בה ערך."],
    ["py", /^ZeroDivisionError/, "חילקתם באפס."],
    ["py", /^IndexError/, "המיקום הזה לא קיים ברשימה. האיבר הראשון הוא מספר 0."],
    ["py", /^KeyError/, "המפתח הזה לא קיים במילון."],
    ["py", /^ValueError/, "הערך מהסוג הנכון אבל התוכן לא מתאים, למשל int(\"abc\")."],
    ["py", /^TypeError: .*not callable/, "ניסיתם להפעיל עם סוגריים משהו שאינו פונקציה."],
    ["py", /^TypeError: .*(?:missing \d+ required|positional argument)/, "מספר הערכים שנשלחו לפונקציה לא מתאים להגדרה שלה."],
    ["py", /^TypeError/, "ערך מסוג לא מתאים, למשל חיבור מספר לטקסט. המירו עם str() או int()."],
    ["py", /^AttributeError/, "לאובייקט הזה אין שם או פעולה כאלה. בדקו את האיות."],
    ["py", /^RecursionError/, "פונקציה קוראת לעצמה שוב ושוב ולא עוצרת."],
    ["py", /^ModuleNotFoundError: No module named '([^']+)'/, "המודול $1 לא נמצא. בדקו את האיות, או התקינו אותו דרך Packages (חבילות)."],
    ["py", /^ImportError/, "הייבוא נכשל. בדקו את השם שאחרי import."],
    ["py", /^FileNotFoundError/, "הקובץ לא קיים כאן. בדפדפן, קבצים לא נשמרים מהרצה להרצה."],
    ["py", /^EOFError/, "התוכנית ביקשה יותר קלט ממה שיש בתיבת הקלט. הוסיפו שורות והריצו שוב."],
    ["js", /^ReferenceError: Cannot access '([^']+)' before initialization/, "משתמשים ב-$1 לפני השורה שמגדירה אותו (let או const)."],
    ["js", /^ReferenceError: (\S+) is not defined/, "השם $1 לא הוגדר. בדקו את האיות (אות גדולה ואות קטנה שונות), או הגדירו אותו עם let או const."],
    ["js", /^TypeError: Assignment to constant/, "אי אפשר לשנות ערך של const. השתמשו ב-let."],
    ["js", /^TypeError: Cannot (?:read|set) propert(?:y|ies) .*\b(?:undefined|null)/, "ניסיתם לגשת למאפיין של undefined או null. בדקו שהמשתנה באמת קיבל ערך."],
    ["js", /^TypeError: (.+) is not a function/, "$1 אינו פונקציה. בדקו את האיות ושזה באמת משהו שאפשר להפעיל."],
    ["js", /^TypeError: .* is not iterable/, "אי אפשר לעבור על הערך הזה בלולאה. הוא לא מערך או מחרוזת."],
    ["js", /^TypeError/, "ערך מסוג לא מתאים לפעולה הזו."],
    ["js", /^SyntaxError: .*already been declared/, "השם כבר הוגדר. אל תכתבו let או const פעם שנייה."],
    ["js", /^SyntaxError: (?:Unexpected end of input|missing \) after)/, "חסר סוגר סוגר: ) ] או }."],
    ["js", /^SyntaxError: (?:Invalid or unexpected token|Unterminated)/, "תו לא צפוי, לרוב מירכאה שלא נסגרה."],
    ["js", /^SyntaxError/, "JavaScript לא מצליח לקרוא את הקוד. בדקו סוגריים, פסיקים ומירכאות ליד המקום הזה."],
    ["js", /^RangeError: Maximum call stack/, "פונקציה קוראת לעצמה שוב ושוב ולא עוצרת."],
    ["js", /^RangeError/, "מספר מחוץ לטווח המותר, למשל אורך מערך שלילי."],
  ];
  const heUI = (key) => !!(HE_LANGS[key] && window.CronoffI18n && window.CronoffI18n.lang === "he");
  function heHint(key, errText) {
    if (!heUI(key)) return "";
    const all = String(errText).match(/^(?:Uncaught )?(?:[A-Z]\w*(?:Error|Exception))\b.*$/gm);
    if (!all) return "";
    const last = all[all.length - 1].replace(/^Uncaught /, ""), side = key === "py" ? "py" : "js";
    for (const [k, re, text] of HE_HINTS) {
      const m = k === side && re.exec(last);
      // U+2067 ... U+2069: a right-to-left run inside the left-to-right console; U+2066 ... U+2069 keeps a code name in order
      if (m) return "\u2067רמז: " + text.replace("$1", () => "\u2066" + m[1] + "\u2069") + "\u2069";
    }
    return "";
  }
  const SAFE_MSGS = new Set(["ready", "fail", "check", "out", "input", "inputmore", "done", "clock", "gfx", "gfxshow", "snd", "errline", "dbg", "dbgack"]);
  // Messages a worker may send only for the run it is working on right now.
  const RUN_MSGS = new Set(["out", "input", "inputmore", "done", "clock", "gfx", "gfxshow", "snd", "errline", "dbg", "fsync"]);
  // Files to copy back to the folder: at most 100, 2 MB each, 16 MB in total.
  function fsChanges(list) {
    const out = []; let total = 0;
    for (const c of Array.isArray(list) ? list.slice(0, 100) : []) {
      if (!c || typeof c.name !== "string" || c.name.length > 300 || !(c.data instanceof Uint8Array)) continue;
      if (c.data.byteLength > 2097152 || total + c.data.byteLength > 16777216) continue;
      total += c.data.byteLength; out.push({ name: c.name, data: c.data });
    }
    return out;
  }
  // One egress rule for shared code (the same as PRIVATE in runners.js), used for pictures and sounds the page loads for it.
  function egressOk(url) {
    try {
      const u = new URL(String(url), location.href);
      if (u.protocol === "data:" || u.protocol === "blob:") return true;
      if (u.origin === location.origin) return /^\/vendor\//.test(u.pathname) && !/%(2e|2f|5c)/i.test(u.pathname);
      return u.protocol === "https:" && !u.username && !u.password && !/^\[|^[\d.]+$|^[^.]+\.?$|\.(localhost|local|localdomain|internal|lan|home|intranet|home\.arpa)\.?$|(^|\.)(nip\.io|sslip\.io|xip\.io|traefik\.me|localtest\.me|lvh\.me|vcap\.me|lacolhost\.com|localhost\.direct|local\.gd)\.?$/i.test(u.hostname);
    } catch { return false; }
  }
  function onMsg(key, ev, slot) {
    const m = ev.data;
    if (slot.safe) {   // 7d-4b: shared code can post anything, so nothing else gets through and it cannot name another tab
      if (!m || !SAFE_MSGS.has(m.type)) return;
      if (m.type !== "ready" && m.type !== "fail" && m.type !== "check") { if (!slot.owner) return; m.tabId = slot.owner; }
    }
    const id = m.tabId, run = id ? runs[id] : null;
    if (!m) return;
    if (RUN_MSGS.has(m.type) && !(run && run.slot === slot && slot.owner === id)) return;
    if (m.type === "dbgack" && !slot.owner) return;
    if (m.type === "npm" && (!slot.owner || typeof m.spec !== "string" || m.spec.length > 200)) return;
    if ((m.type === "pkgres" || m.type === "pkglog") && !(key === "py" && !slot.safe && slot.owner === "pkg")) return;
    if (m.type === "dbg" || m.type === "dbgack") { if (window.CronoffDebug) window.CronoffDebug.onWorker(m, slot, id); return; }   // Phase 11
    if (m.type === "done" && window.CronoffDebug) window.CronoffDebug.finished(id);
    if (m.type === "ide") { return; }   // Phase 10: answers from the smart-completion worker never come through here
    if (m.type === "pkgres" || m.type === "pkglog") {         // answers from the Packages window
      const w = pkgWait[m.id];
      if (w) { if (m.type === "pkglog") w.log(m.text); else { delete pkgWait[m.id]; w.done(m); } }
      return;
    }
    if (m.type === "npm") { npmSeen(m.spec, m.ok); return; }
    if (m.type === "fsync") {   // only your own Python run with a mounted folder, once per run
      if (key !== "py" || slot.safe || !(run.fs && run.fs.sync) || run.synced) return;
      run.synced = true;
      if (window.CronoffFS) window.CronoffFS.applySync(fsChanges(m.changes), id, m.skipped | 0);
      return;
    }   // Phase 6: files the Python program wrote
    if (m.type === "inputmore") { if (run && run.pending) giveChunk(run, slot); return; }
    if (m.type === "clock") { if (run) { run.loading = !m.on; if (window.CronoffSettle) window.CronoffSettle(); } return; }   // downloads do not count against the time limit
    if (m.type === "ready") {
      slot.recycling = false;
      slot.state = "ready"; slot.label = m.version; slot.src = m.src || ""; slot.tries = 0; clearTimeout(slot.retryT);
      pump();
      if (curKey() === key) askCheck(codeEl.value);
    } else if (m.type === "fail") {
      slot.state = "fail"; slot.error = m.text || "";
      if (curKey() === key && pool[key] && pool[key][0] === slot && (slot.tries || 0) === 0) write(t("status.load_failed_detail", "Could not load {name}:", { name: LANGS[key].name }) + "\n" + String(m.text || "").slice(0, 2500) + "\n", "err");   // the details, so the cause can be seen
      if (pool[key] && pool[key][0] === slot) {          // the first worker tries again by itself: 3 s, 6 s, 12 s, 24 s, 30 s
        slot.tries = (slot.tries || 0) + 1;
        clearTimeout(slot.retryT);
        if (slot.tries <= 5) slot.retryT = setTimeout(() => { if (slot.state === "fail") { startSlot(key, slot); updateUI(); } }, Math.min(30000, 3000 * 2 ** (slot.tries - 1)));
      }
      const fp = pool[key];
      if (fp && fp.indexOf(slot) > 0) { try { slot.worker.terminate(); } catch {} slot.worker = null; fp.splice(fp.indexOf(slot), 1); }
      const oid = slot.owner, orun = oid && runs[oid];
      slot.owner = null;
      if (orun) {
        delete runs[oid]; dropFromQueue(oid);
        write(t("status.failed_load", "Failed to load {name}. Check your connection and reload.", { name: LANGS[key].name }) + "\n", "err", oid);
        tabMark[oid] = "err";
      }
      pump();
    } else if (m.type === "gfx" || m.type === "gfxshow" || m.type === "snd") {
      if (m.beat) { if (run && gfxOwner === id) run.ran = 0; return; }   // only a run that has drawn already
      if (!run || !gfxAllowed(run, id)) return;
      run.ran = 0;   // a game or animation that keeps drawing runs until Stop; a silent busy loop does not
      if (m.type === "gfx") gfxApply(m.cmds, slot.safe);
      else if (m.type === "gfxshow") gfxShow();
      else sndApply(m.cmd, slot.safe);
    } else if (m.type === "errline") {
      if (run) { run.errLine = m.line | 0; run.errFile = m.file || ""; }
    } else if (m.type === "check") {
      if (!checkWant || m.seq !== checkWant.seq || m.tabId !== tid() || codeEl.value !== checkWant.code) return;
      const v = codeEl.value;
      synProblems = (m.problems || []).map((q) => { const sp = lineSpan(v, q.line); return sp && { s: sp.s, e: sp.e, line: sp.line, msg: q.msg }; }).filter(Boolean);
      renderMarks();
    } else if (m.type === "out") {
      if (!run) return;
      if (m.err) { run.err = true; if (run.errText.length < 4000) run.errText += m.text.slice(0, 4000); }
      if (run.cap) { const c = run.cap, room = 1000000 - c.n; if (room > 0) { (m.err ? c.err : c.out).push(m.text.slice(0, room)); c.n += Math.min(room, m.text.length); } if (m.text.length > room || m.cut) c.cut = true; return; }   // Phase 3: a test run keeps its output here, not in the console
      if (m.cut) write(cutNote(m.cut), "info", id);
      write(m.err && heUI(key) ? m.text.replace(/\n+Hint: .*(?=\n|$)/, "") : m.text, m.err ? "err" : "", id);   // UX 6: the Hebrew hint replaces the English one
    } else if (m.type === "input") {
      if (!run) return;
      if (run.stdinLines) { feedStdin(run, slot, id); return; }
      run.input = true;
      if (window.CronoffSettle) window.CronoffSettle();
      if (id === tid()) { syncInput(); inputEl.focus(); }
      markTabs();
    } else if (m.type === "done") {
      if (!run) return;
      // JavaScript, TypeScript and Scheme keep globals: this runner is replaced before its next run (not now, so the drawing stays)
      if (/^w-(js|ts|scheme)$/.test(LANGS[key].worker)) slot.used = true;
      if (run.cap) { run.cap.done = true; run.cap.ms = run.t0 ? Date.now() - run.t0 : 0; delete runs[id]; if (slot.owner === id) slot.owner = null; syncInput(); pump(); return; }   // Phase 3: a test run ends quietly
      write((run.startedAt ? window.t("run.finished_in", "--- finished in {s} s ---", { s: ((performance.now() - run.startedAt) / 1000).toFixed(2) }) : window.t("run.finished", "--- finished ---")) + "\n", "info", id);
      delete runs[id];
      if (slot.owner === id) slot.owner = null;
      tabMark[id] = run.err && id !== tid() ? "err" : "";
      if (run.err) { const he = heHint(key, run.errText); if (he) write(he + "\n", "err", id); }
      if (run.err && run.stdinShort) write(window.t("run.no_input", "[No more input: the program asked for more lines than the Input box has. Add lines to the Input box and press Run again.]") + "\n", "err", id);
      if (run.err) {                  // remember where it failed; shown as a red marker while the code stays the same
        const line = run.errLine || errLineFrom(run.key, run.errText);
        const other = run.errFile ? files.find((f) => f.name === run.errFile) : null;   // the error may be in another tab
        if (line && other) {
          write(window.t("run.error_in", "(The error is in {name}, line {line}.)", { name: other.name, line }) + "\n", "err", id);
          runErr[other.id] = { line, msg: errMsgFrom(run.errText), code: other.code };
          if (other.id !== tid()) tabMark[other.id] = "err";
          else renderMarks();
        } else if (line) { runErr[id] = { line, msg: errMsgFrom(run.errText), code: run.code }; if (id === tid()) renderMarks(); }
      }
      if (!run.err && window.CronoffSync) window.CronoffSync.snapshotRun(id);   // Phase 8: a Run that finished without errors is a version
      syncInput();
      pump();
    }
  }
  // One canvas: the first tab that draws owns it while it runs. Other tabs keep running, without a window.
  function gfxAllowed(run, id) {
    if (gfxOwner === id) return true;
    if (!gfxOwner || !runs[gfxOwner]) { gfxOwner = id; return true; }
    // Second graphics program: refuse it with a clear message (text-only programs are never blocked).
    write(t("run.gfx_busy", "This program draws in the graphics window, which another tab is using right now. Stop that tab first, then run this one again.") + "\n", "err", id);
    tabMark[id] = "err";
    stopRun(id, true);
    return false;
  }
  function canvasFree() { return !gfxOwner || !runs[gfxOwner]; }

  let mounting = false;
  function run(dbg) {
    if ((runBtn.disabled && !dbg) || mounting) return;
    if (window.CronoffStats && window.CronoffStats.tryOpen(files[active].name, codeEl.value)) return;   // the hidden stats terminal (stats.js)
    const F = window.CronoffFS;
    if (curKey() === "py" && F && F.mountable()) {      // Phase 6: read the opened folder first (async), then start
      mounting = true;
      F.snapshot().then((m) => { mounting = false; run0(m, dbg); }, (e) => { mounting = false; write(window.t("term.read_failed", "[Could not read the folder: {error}. Running with the open tabs only.]", { error: String((e && e.message) || e) }) + "\n", "info"); run0(null, dbg); });
      return;
    }
    run0(null, dbg);
  }
  function run0(mount, dbg) {
    const id = tid(), k = curKey();
    if (window.CronoffShare) window.CronoffShare.ran(id);   // Phase 7: the "check it before you run it" notice has done its job
    clearOut(id); tabMark[id] = "";
    delete runErr[id];
    if (id === tid()) queueMarks(codeEl.value);
    if (!k) { write(window.t("status.unknown_type", "Unknown file type. Rename it to {list}.", { list: EXT_LIST }) + "\n", "err", id); return; }
    if (LANGS[k].preview) { if (window.CronoffStats) window.CronoffStats.ran(k); runPreview(id); return; }
    if (LANGS[k].assets) { write(window.t("run.css_note", "CSS is used by HTML tabs. Open the .html tab and press Run there.") + "\n", "info", id); return; }
    if (window.CronoffStats) window.CronoffStats.ran(k);
    if (LANGS[k].remote) { runRemote(k, id); return; }
    runs[id] = { startedAt: performance.now(), dbg: dbg || null, key: k, input: false, ctl: null, slot: null, err: false, errText: "", errLine: 0, errFile: "", code: codeEl.value, stdinLines: stdinLinesOf(stdinBox.value), stdinPos: 0, stdinWarned: false,
                 safe: !!files[active].un, project: linked(files[active]).map((f) => ({ name: f.name, code: f.id === id ? codeEl.value : f.code })) };   // the code as it was when Run was pressed
    if (runs[id].safe) safeNote(id);
    if (mount && k === "py" && !runs[id].safe) {      // Phase 6: every file of the opened folder (open tabs win, so unsaved edits are used) is mounted next to the program
      const by = new Map(mount.files.map((m) => [m.name, { name: m.name, data: m.data }]));
      for (const f of files) if (f.src === "folder" && f.path) by.set(f.path, { name: f.path, code: f.id === id ? codeEl.value : f.code });
      for (const f of linked(files[active])) if (f.src !== "folder" && !by.has(f.name)) by.set(f.name, { name: f.name, code: f.id === id ? codeEl.value : f.code });
      runs[id].project = Array.from(by.values());
      const me = files.find((f) => f.id === id);
      runs[id].fs = { sync: true, dir: me && me.src === "folder" && me.path && me.path.includes("/") ? me.path.slice(0, me.path.lastIndexOf("/")) : "" };
      if (mount.skipped) write(window.t("term.not_mounted", "[Folder files not mounted for Python: {n} (limits: 2 MB each, 400 files, 24 MB in total).]", { n: mount.skipped }) + "\n", "info", id);
    }
    queue.push(id);
    pump();
    const run = runs[id];
    if (run && !run.slot) write(t("run.wait_slot", "Waiting for a free run slot ({n} programs at once)...", { n: maxRun() }) + "\n", "info", id);
    else if (run && run.slot.state !== "ready" && !run.slot.recycling) write(window.t("run.starting", "Starting a new {name} runner...", { name: LANGS[k].name }) + "\n", "info", id);
    syncInput(); updateUI();
  }
  // The worker is ready: start the program in it.
  function begin(id) {
    const run = runs[id], s = run.slot, k = run.key;
    let canvas = null;
    if (canvasFree()) {
      gfxReset(k === "js" || k === "ts");
      sndReset();
      gfxOwner = offc ? id : null;     // JavaScript takes the canvas now; other languages take it when they first draw
      canvas = offc;
    }
    sndInit();
    run.t0 = Date.now();
    if (window.CronoffSettle) window.CronoffSettle();
    s.lastTab = id; s.idle = 0;
    if (s.gkeys) s.gkeys.fill(0);
    if (canvas) s.worker.postMessage({ type: "run", tabId: id, code: run.code, project: run.project, fs: run.fs || null, stdinFixed: !!run.stdinLines, dbg: run.dbg || undefined, pkgs: k === "py" ? pyPkgs.slice() : [], canvas }, [canvas]);
    else s.worker.postMessage({ type: "run", tabId: id, code: run.code, project: run.project, fs: run.fs || null, stdinFixed: !!run.stdinLines, dbg: run.dbg || undefined, pkgs: k === "py" ? pyPkgs.slice() : [] });
  }

  function send() {
    const id = tid(), run = runs[id];
    if (!run || !run.input) return;
    const r = run.slot;
    if (!r) return;
    if (!r.i32) { write(inputEl.value + "\n", "info", id); run.input = false; r.worker.postMessage({ type: "dbgin", line: inputEl.value }); hideInput(); if (window.CronoffSettle) window.CronoffSettle(); return; }   // debugger fallback mode
    write(inputEl.value + "\n", "info", id);
    run.input = false;
    giveLine(run, r, inputEl.value);
    hideInput();
    if (window.CronoffSettle) window.CronoffSettle();
  }

  /* ---------- graphics window: programs draw here, keys and mouse go back to them ---------- */
  try { console.info("Cronoff - made by yehon106"); } catch (e) {}   // decorative, must never stop the page
  const gfxWrap = $("gfxWrap");
  let gfxEl = $("gfx"), gctx = gfxEl.getContext("2d"), offc = null;
  const G_METHODS = new Set("save restore scale rotate translate transform setTransform resetTransform beginPath closePath moveTo lineTo bezierCurveTo quadraticCurveTo arc arcTo ellipse rect roundRect fill stroke clip clearRect fillRect strokeRect fillText strokeText setLineDash".split(" "));
  const G_PROPS = new Set("fillStyle strokeStyle lineWidth font textAlign textBaseline globalAlpha lineCap lineJoin miterLimit lineDashOffset globalCompositeOperation shadowBlur shadowColor shadowOffsetX shadowOffsetY imageSmoothingEnabled".split(" "));
  const gImgs = new Map();
  let picQ = Promise.resolve(), picW = 0, picH = 0;
  // A fresh canvas for every run. JavaScript gets the real thing (OffscreenCanvas) when the browser has it.
  function gfxReset(forJs) {
    gfxWrap.style.display = "none";
    const c = document.createElement("canvas");
    c.id = "gfx"; c.width = 640; c.height = 480; c.tabIndex = 0;
    c.setAttribute("aria-label", t("ui.graphics_window", "Graphics window"));
    gfxWrap.replaceChildren(c);
    gfxEl = c; gctx = null; offc = null;
    picQ = Promise.resolve(); picW = 0; picH = 0;
    if (forJs && c.transferControlToOffscreen) offc = c.transferControlToOffscreen();
    else gctx = c.getContext("2d");
  }
  function gfxShow() {
    const wasHidden = gfxWrap.style.display !== "block";
    gfxWrap.style.display = "block";
    if (wasHidden) gfxEl.focus({ preventScroll: true });
  }
  function gfxApply(cmds, safe) {
    gfxShow();
    if (!gctx) return;
    for (const c of cmds) {
      try {
        if (c[0] === "size") {
          gfxEl.width = Math.min(4096, Math.max(1, c[1] | 0));
          gfxEl.height = Math.min(4096, Math.max(1, c[2] | 0));
        } else if (c[0] === "ctx") {
          if (G_METHODS.has(c[1])) gctx[c[1]](...c[2]);
        } else if (c[0] === "set") {
          if (G_PROPS.has(c[1])) gctx[c[1]] = c[2];
        } else if (c[0] === "grad") {
          const g = gctx.createLinearGradient(c[1], c[2], c[3], c[4]);
          g.addColorStop(0, c[5]); g.addColorStop(1, c[6]);
          gctx.fillStyle = g; gctx.strokeStyle = g;
        } else if (c[0] === "pic") {
          if (safe && !egressOk(c[1])) continue;
          const el = gfxEl, url = c[1];
          picQ = picQ.then(() => new Promise((res) => {
            const im = new Image();
            im.onerror = () => res();
            im.onload = () => {
              if (el === gfxEl && gctx) {
                const w = Math.max(picW, im.width), h = picH + im.height;
                let keep = null;
                if (picH) { keep = document.createElement("canvas"); keep.width = el.width; keep.height = picH; keep.getContext("2d").drawImage(el, 0, 0); }
                el.width = w; el.height = h;
                gctx.fillStyle = "#fff"; gctx.fillRect(0, 0, w, h);
                if (keep) gctx.drawImage(keep, 0, 0);
                gctx.drawImage(im, 0, picH);
                picW = w; picH = h;
              }
              res();
            };
            im.src = url;
          }));
        } else if (c[0] === "img") {
          if (safe && !egressOk(c[1])) continue;
          let im = gImgs.get(c[1]);
          if (!im) { im = new Image(); im.crossOrigin = "anonymous"; im.src = c[1]; gImgs.set(c[1], im); }
          if (im.complete && im.naturalWidth) {
            if (c[4]) gctx.drawImage(im, c[2], c[3], c[4], c[5] || c[4]);
            else gctx.drawImage(im, c[2], c[3]);
          }
        }
      } catch {}
    }
  }
  function sendEv(ev) { const r = gRt(); if (r) r.worker.postMessage({ type: "ev", ev }); }
  function gpos(e) {
    const b = gfxEl.getBoundingClientRect();
    return { x: Math.round((e.clientX - b.left) * gfxEl.width / (b.width || 1)), y: Math.round((e.clientY - b.top) * gfxEl.height / (b.height || 1)) };
  }
  ["mousemove", "mousedown", "mouseup", "click"].forEach((t) => gfxWrap.addEventListener(t, (e) => {
    if (!gRt() || e.target !== gfxEl) return;
    const p = gpos(e), r = gRt();
    if (r && r.gi32) { r.gi32[0] = p.x; r.gi32[1] = p.y; r.gi32[2] = e.buttons; }
    if (t === "mousedown") gfxEl.focus();
    sendEv({ type: t, x: p.x, y: p.y, offsetX: p.x, offsetY: p.y, clientX: p.x, clientY: p.y, button: e.button, buttons: e.buttons });
  }));
  gfxWrap.addEventListener("contextmenu", (e) => e.preventDefault());
  ["keydown", "keyup"].forEach((t) => gfxWrap.addEventListener(t, (e) => {
    if (!gRt() || e.key === "Tab" || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const r = gRt();
    if (r && r.gkeys) r.gkeys[e.keyCode & 255] = t === "keydown" ? 1 : 0;
    sendEv({ type: t, key: e.key, code: e.code, keyCode: e.keyCode, which: e.keyCode, repeat: e.repeat });
  }));
  gfxWrap.addEventListener("focusout", () => { const r = gRt(); if (r && r.gkeys) r.gkeys.fill(0); });

  /* ---------- sound: beeps and audio files, played by the page ---------- */
  let actx = null;
  const auds = new Map();
  function sndInit() {
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === "suspended") actx.resume();
    } catch {}
  }
  function sndReset() {
    for (const a of auds.values()) { try { a.pause(); } catch {} }
    auds.clear();
  }
  function sndApply(c, safe) {
    try {
      if (safe && (c[0] === "new" || c[0] === "src") && c[2] && !egressOk(c[2])) c = [c[0], c[1], ""];
      if (c[0] === "beep") {
        sndInit();
        if (!actx) return;
        const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
        const d = Math.min(5, Math.max(0.01, c[2] / 1000)), v = Math.min(1, Math.max(0, c[3]));
        o.type = ["sine", "square", "sawtooth", "triangle"].includes(c[4]) ? c[4] : "square";
        o.frequency.value = Math.min(20000, Math.max(20, c[1]));
        g.gain.setValueAtTime(v, t); g.gain.linearRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(actx.destination);
        o.start(t); o.stop(t + d);
      } else if (c[0] === "new") {
        const a = new Audio();
        a.crossOrigin = "anonymous";
        if (c[2]) a.src = c[2];
        auds.set(c[1], a);
      } else {
        const a = auds.get(c[1]);
        if (!a) return;
        if (c[0] === "src") a.src = c[2];
        else if (c[0] === "play") { sndInit(); const p = a.play(); if (p && p.catch) p.catch(() => {}); }
        else if (c[0] === "pause") a.pause();
        else if (c[0] === "set" && ["volume", "loop", "muted", "currentTime", "playbackRate"].includes(c[2])) a[c[2]] = c[3];
      }
    } catch {}
  }

  /* ---------- code server: only for languages that cannot run in the browser ---------- */
  /* ---------- HTML preview ---------- */
  const pvWrap = $("pvWrap"), previews = {};   // tabId -> its preview frame
  // Runs first inside the page: sends console.log and errors out to the Output below. No new lines, so line numbers stay yours.
  const PV_HOOK = '<script>(function(){var P=function(o){try{parent.postMessage(Object.assign({cronoff:1},o),"*")}catch(e){}};var f=function(a){return Array.prototype.map.call(a,function(x){if(typeof x==="string")return x;try{return typeof x==="object"&&x!==null?JSON.stringify(x):String(x)}catch(e){return String(x)}}).join(" ")};["log","info","debug","warn","error"].forEach(function(l){var o=console[l];console[l]=function(){P({type:"console",level:l,text:f(arguments)});try{o.apply(console,arguments)}catch(e){}}});window.addEventListener("error",function(e){P({type:"error",text:e.message||"Error",line:e.lineno||0})});window.addEventListener("unhandledrejection",function(e){P({type:"error",text:"Unhandled promise rejection: "+(e.reason&&e.reason.message||e.reason),line:0})})})();<\/script>';
  const codeOfTab = (f) => (f.id === tid() ? codeEl.value : f.code);
  // Tabs work together: <link href="style.css"> and <script src="app.js"> are filled in from the tabs with those names.
  function inlineTabs(html, from) {
    let n = 0;
    const get = (name) => linked(from).find((f) => f.name === String(name).replace(/^\.?\//, ""));
    html = html.replace(/<link\b[^>]*>/gi, (all) => {
      const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(all);
      const f = href && /\brel\s*=\s*["']?stylesheet/i.test(all) && get(href[1]);
      if (!f) return all;
      n++; return "<style>" + codeOfTab(f).replace(/<\/style/gi, "<\\/style") + "</style>";
    });
    html = html.replace(/<script\b([^>]*?)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (all, a, src, b) => {
      const f = get(src);
      if (!f) return all;
      n++;
      const attrs = (a + " " + b).replace(/\b(defer|async)\b/gi, "").replace(/\s+/g, " ").trimEnd();
      const code = codeOfTab(f).replace(/<\/script/gi, "<\\/script");
      const deferred = /\bdefer\b/i.test(a + b) && !/type\s*=\s*["']module/i.test(a + b);
      return "<script" + attrs + ">" + (deferred ? 'document.addEventListener("DOMContentLoaded",function(){' + code + "\n});" : code) + "<\/script>";
    });
    return { html, n };
  }
  // Shared pages run one frame deeper. The outer frame's "frame-src 'none'" stops the page from navigating itself
  // (location, links, forms, meta refresh) to another address. The outer frame only passes messages up.
  function shieldPreview(doc, csp) {
    return '<!doctype html>' + csp + '<style>html,body{margin:0;height:100%}iframe{display:block;border:0;width:100%;height:100%}</style>' +
      '<iframe sandbox="allow-scripts allow-forms"></iframe><script>var f=document.querySelector("iframe");' +
      'addEventListener("message",function(e){if(e.source===f.contentWindow)parent.postMessage(e.data,"*")});' +
      'f.srcdoc=' + JSON.stringify(doc).replace(/</g, "\\u003c") + ';<\/script>';
  }
  function runPreview(id) {
    const f = files.find((x) => x.id === id);
    const code = codeOfTab(f);
    if (!code.trim()) { write(window.t("run.nothing", "Nothing to run.") + "\n", "info", id); return; }
    const t = settings.linkTabs ? inlineTabs(code, f) : { html: code, n: 0 };
    const dt = /^\s*<!doctype[^>]*>/i.exec(t.html), cut = dt ? dt[0].length : 0;
    const fr = document.createElement("iframe");
    fr.setAttribute("sandbox", f.un ? "allow-scripts allow-forms" : "allow-scripts allow-modals allow-forms allow-popups allow-pointer-lock allow-downloads");   // 7d-4b
    if (f.un) safeNote(id);
    fr.title = window.t("run.preview_of", "Preview of {name}", { name: f.name });
    // Shared pages: the same egress rule as far as a CSP can say it (https only).
    const csp = f.un ? '<meta http-equiv="Content-Security-Policy" content="default-src https: data: blob: \'unsafe-inline\' \'unsafe-eval\'; connect-src https: wss: data: blob:; frame-src \'none\'; object-src \'none\'; form-action https:">' : "";
    const doc = t.html.slice(0, cut) + PV_HOOK + t.html.slice(cut);
    fr.srcdoc = f.un ? shieldPreview(doc, csp) : doc;
    fr.dataset.inlined = String(t.n);
    if (previews[id]) previews[id].remove();
    previews[id] = fr;
    pvWrap.appendChild(fr);
    showPreview();
    write(window.t("run.preview_opened", "Preview opened. console.log and errors from the page show here.") + "\n", "info", id);
    if (window.CronoffSync) window.CronoffSync.snapshotRun(id);
  }
  function showPreview() {
    const fr = previews[tid()];
    for (const c of pvWrap.children) c.style.display = c === fr ? "block" : "none";
    pvWrap.style.display = fr ? "block" : "none";
  }
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (!m || m.cronoff !== 1) return;
    const id = Object.keys(previews).find((k) => previews[k].contentWindow === e.source);   // trust the frame, not what it says
    if (!id) return;
    const text = String(m.text == null ? "" : m.text).slice(0, 4000);
    if (m.type === "console") write(text + "\n", m.level === "error" || m.level === "warn" ? "err" : "", id);
    else if (m.type === "error") {
      write(text + (m.line ? " (line " + m.line + ")" : "") + "\n", "err", id);
      if (id !== tid()) tabMark[id] = "err";
      const f = files.find((x) => x.id === id);
      if (m.line > 0 && previews[id].dataset.inlined === "0" && f) { runErr[id] = { line: m.line, msg: text.slice(0, 110), code: f.code }; if (id === tid()) renderMarks(); }
      markTabs();
    }
  });
  async function runRemote(k, id) {
    const L = LANGS[k], ctl = new AbortController();
    // Shared and live code has no safe mode outside the browser: on your own computer (or a server you typed in) it would run with your permissions.
    const f = files.find((x) => x.id === id);
    if (f && f.un && (serverLocal || serverBase())) {
      write(t("share.server_blocked", "Blocked: this is shared code, and {name} would run outside safe mode, with your permissions. Read the code, then press \"{trust}\" (in a live session, after it ends).", { name: L.name, trust: t("share.trust", "Trust this code") }) + "\n", "err", id);
      return;
    }
    runs[id] = { key: k, input: false, ctl, t0: Date.now() };
    if (canvasFree()) { gfxReset(false); sndReset(); gfxOwner = null; }
    syncInput(); updateUI(); markTabs();
    write((serverLocal ? t("run.running_local", "Running {name} on this computer...", { name: L.name }) : t("run.running_server", "Running {name} on the code server...", { name: L.name })) + "\n", "info", id);
    // The Run time limit setting applies; never below the time a build needs, and Off means no page-side cutoff.
    const set = window.CronoffLimit ? window.CronoffLimit() : 60;
    const limit = set ? Math.max(set, serverLocal ? 150 : 45) : 0;   // seconds (a local build may take 90)
    let late = false;
    const timer = limit ? setTimeout(() => { late = true; ctl.abort(); }, limit * 1000) : 0;
    try {
      const access = accessCode();
      const r = await fetch(serverBase() + "/api/run", {
        method: "POST", signal: ctl.signal,
        headers: Object.assign({ "Content-Type": "application/json" }, access ? { "x-access-code": access } : {}),
        body: JSON.stringify({ lang: L.remote, code: codeEl.value, stdin: stdinBox.value }),
      });
      const j = await r.json().catch(() => ({}));
      clearTimeout(timer);
      if (late) throw new DOMException("timeout", "AbortError");
      clearOut(id);
      if (r.status === 401) {
        const c = await uiPrompt(t("run.access_needs", "This code server needs an access code."), t("run.access_code", "Access code"), t("run.access_code", "Access code"));
        if (c) { sessionStorage.setItem("cronoff-access", c); localStorage.setItem("cronoff-access-for", serverBase()); write(t("run.saved_press_run", "Saved. Press Run again.") + "\n", "info", id); }
        else write(t("run.access_needed", "Access code needed.") + "\n", "err", id);
      } else if (!r.ok) {
        write((j.message || t("run.server_failed", "The code server could not run this ({status}).", { status: r.status })) + "\n", "err", id);
      } else {
        if (j.stdout) write(j.stdout.endsWith("\n") ? j.stdout : j.stdout + "\n", "", id);
        if (j.stderr) write(j.stderr.endsWith("\n") ? j.stderr : j.stderr + "\n", "err", id);
        if (j.note) write(j.note + "\n", "info", id);
        write((j.code ? window.t("run.finished_code", "--- finished (exit code {code}) ---", { code: j.code }) : window.t("run.finished", "--- finished ---")) + "\n", "info", id);
        if (!j.code && window.CronoffSync) window.CronoffSync.snapshotRun(id);
      }
    } catch (e) {
      if (late) { clearOut(id); write(window.t("run.time_limit", "[Stopped: time limit of {n} s exceeded]", { n: limit }) + "\n", "err", id); return; }
      if (e && e.name === "AbortError") return;
      clearOut(id);
      write(serverBase() ? t("run.no_server_at", "Could not reach the code server at {url}. Is the local server running (START-CRONOFF)?", { url: serverBase() }) + "\n" : navigator.onLine || serverLocal ? t("run.no_server", "Could not reach the code server.") + "\n" : t("run.needs_internet", "{name} needs internet. You are offline.", { name: L.name }) + "\n", "err", id);
    } finally {
      clearTimeout(timer);
      if (runs[id] && runs[id].ctl === ctl) { delete runs[id]; syncInput(); updateUI(); markTabs(); }
    }
  }
  window.addEventListener("online", () => updateUI());
  window.addEventListener("offline", () => updateUI());

  const langSel = $("lang");
  function buildLangOptions() {
    while (langSel.options.length > 1) langSel.remove(1);
    for (const k in LANGS) {
      const o = document.createElement("option");   // without a server they stay listed but disabled, so an old file still shows its language
      o.value = k; o.disabled = !usable(k);
      o.textContent = LANGS[k].name + (!LANGS[k].remote ? "" : " (" + (!serverReady ? window.t("lang.unavailable", "unavailable") : serverLocal ? window.t("lang.this_pc", "this PC") : window.t("lang.online", "online")) + ")");
      langSel.appendChild(o);
    }
    langSel.value = curKey() || "";
  }
  buildLangOptions();
  if (window.CronoffI18n) window.CronoffI18n.onChange(() => { buildLangOptions(); updateUI(); });
  // Starter programs for a language switch.
  const HELLO = {
    py: 'print("Hello, world!")\n',
    js: 'console.log("Hello, world!");\n',
    ts: 'const greeting: string = "Hello, world!";\nconsole.log(greeting);\n',
    sql: "SELECT 'Hello, world!' AS greeting;\n",
    lua: 'print("Hello, world!")\n',
    rb: 'puts "Hello, world!"\n',
    cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n  cout << "Hello, world!" << endl;\n  return 0;\n}\n',
    scm: '(display "Hello, world!")\n(newline)\n',
    pl: ":- initialization(main).\nmain :- write('Hello, world!'), nl.\n",
    java: 'public class Main {\n  public static void main(String[] args) {\n    System.out.println("Hello, world!");\n  }\n}\n',
    cs: 'using System;\n\nclass Program {\n  static void Main() {\n    Console.WriteLine("Hello, world!");\n  }\n}\n',
    go: 'package main\n\nimport "fmt"\n\nfunc main() {\n  fmt.Println("Hello, world!")\n}\n',
    rs: 'fn main() {\n    println!("Hello, world!");\n}\n',
    kt: 'fun main() {\n    println("Hello, world!")\n}\n',
    html: '<!doctype html>\n<h1>Hello, world!</h1>\n',
    css: 'body {\n  font-family: sans-serif;\n}\n',
  };
  // Picking a language never leaves old code under the new extension: an empty or untouched starter tab is reused, any other tab is kept and a new one opens.
  langSel.addEventListener("change", () => {
    const k = langSel.value, f = files[active];
    if (runs[tid()] || !k || f.ro || k === curKey()) { updateUI(); return; }
    const code = codeEl.value, starter = code !== "" && code === HELLO[curKey()], ext = "." + LANGS[k].exts[0];
    if (!f.src && (!code.trim() || starter)) {
      f.name = uniqueName(splitExt(f.name)[0] + ext, active);
      if (starter) { f.code = HELLO[k] || ""; codeEl.value = f.code; }
      saveFiles(); renderTabs(); refresh(); syncLang();
    } else {
      if (files.length >= MAX_TABS) { uiAlert(t("sync.no_room_text", "Close a tab first: {n} tabs are open.", { n: MAX_TABS }), t("sync.no_room", "No room for a new tab")); updateUI(); return; }
      files.push({ id: newFileId(), name: uniqueName("main" + ext, -1), code: HELLO[k] || "", stdin: "" });
      switchTo(files.length - 1);
    }
    codeEl.focus();
  });

  runBtn.addEventListener("click", () => run());   // Phase 11: run() takes debugger options, so it must not get the click event
  // Stops one tab's run. A language worker can only be stopped by restarting it; no other tab shares it yet.
  function stopRun(id, quiet) {
    const run = runs[id];
    if (!run) return;
    delete runs[id];
    if (window.CronoffDebug) window.CronoffDebug.aborted(id);   // Phase 11
    dropFromQueue(id);
    tabMark[id] = "";
    if (!quiet) write(window.t("run.stopped", "--- stopped ---") + "\n", "info", id);
    if (gfxOwner === id) sndReset();
    syncInput();
    if (LANGS[run.key].remote) { if (run.ctl) run.ctl.abort(); updateUI(); markTabs(); return; }
    const x = run.slot;
    if (x) {
      const p = pool[run.key];
      if (p.indexOf(x) > 0) { x.worker.terminate(); x.worker = null; p.splice(p.indexOf(x), 1); }   // spare workers are dropped
      else { x.safe = false; startSlot(run.key, x); }                                                  // the first one restarts
    }
    pump();
  }
  stopBtn.addEventListener("click", () => stopRun(tid()));
  $("send").addEventListener("click", send);
  inputEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } });
  $("clear").addEventListener("click", () => clearOut(tid()));
  $("copyOut").addEventListener("click", async () => {
    const btn = $("copyOut"), text = outEl.innerText.replace(/\n+$/, "");
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch (e) {
      const t = document.createElement("textarea");
      t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select();
      try { ok = document.execCommand("copy"); } catch (x) {}
      t.remove();
    }
    btn.textContent = ok ? t("out.copied", "Copied") : t("out.copy_failed", "Copy failed");
    setTimeout(() => { btn.textContent = window.t("ui.copy", "Copy"); }, 1200);
  });
  $("reset").addEventListener("click", async () => {
    const f = files[active];
    if (f.ro || !codeEl.value) return;   // Phase 7: a read-only shared tab cannot be emptied (Fork it first)
    if (!(await uiConfirm(t("reset.tab_text", 'All the code in "{name}" will be deleted.', { name: f.name }), t("reset.tab_title", "Reset this tab?"), t("ui.reset", "Reset"), true))) return;
    if (files[active] !== f || f.ro) return;
    codeEl.value = ""; refresh(); applyLayout();
    f.code = ""; saveFiles();
  });
  // Reset all: every tab, its output and its run are removed; one empty main.py is left (the same state as a first visit).
  $("resetAll").addEventListener("click", async () => {
    if (!(await uiConfirm(t("reset.text", "Every tab and its code will be deleted and replaced by one empty main.py. This cannot be undone."), t("reset.title", "Reset all?"), t("ui.reset_all", "Reset all"), true))) return;
    for (const f of files) {
      stopRun(f.id, true);
      delete bufs[f.id]; delete runErr[f.id]; delete tabMark[f.id];
      if (previews[f.id]) { previews[f.id].remove(); delete previews[f.id]; }
    }
    files = [{ id: newFileId(), name: "main.py", code: DEFAULT_CODE, stdin: "" }];
    ours = []; lastText = DEFAULT_CODE;
    switchTo(0);
    clearOut(files[0].id);
  });

  /* ---------- smart editing: wiring for the edit engine ---------- */
  const SKEY = "pyro-editset2";
  const IS_PHONE = (matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 700) || /Android.+Mobile|iPhone|iPod/.test(navigator.userAgent);   // Phase 10: Jedi is on by default on desktop, off on phones
  const settings = { autoClose: true, enterRemoves: false, autoIndent: true, markers: true, maxRuns: 2, linkTabs: true, serverUrl: "", suggest: true, snippets: true, autocorrect: true,
                     theme: "system", font: "jetbrains", fontSize: 0, ligatures: false, contrast: "",
                     keymap: "default", pySmart: !IS_PHONE, stopper: true };   // Phase 10: pySmart. Phase 5: "default", "vim" or "emacs" (phones and new browsers start with default)   // Phase 3: fontSize 0 = default size, contrast "" = follow the device
  try {
    const s = JSON.parse(localStorage.getItem(SKEY) || "null");
    if (s) for (const k in settings) if (typeof s[k] === typeof settings[k]) settings[k] = s[k];
  } catch {}
  // Part 7f: stored values outside what the panel offers fall back to safe ones.
  settings.maxRuns = Math.max(1, Math.min(4, Math.round(settings.maxRuns) || 2));
  settings.fontSize = settings.fontSize ? Math.max(10, Math.min(28, Math.round(settings.fontSize) || 0)) : 0;
  if (!["jetbrains", "fira", "cascadia", "system"].includes(settings.font)) settings.font = "jetbrains";
  if (!["default", "vim", "emacs"].includes(settings.keymap)) settings.keymap = "default";
  if (!["", "on", "off"].includes(settings.contrast)) settings.contrast = "";
  marksOn = settings.markers;
  let ours = [], lastText = codeEl.value, engineBusy = false;
  // Edits we did not make (mouse, paste, undo...): keep the list of our closers in step.
  // Phones: a soft keyboard (Gboard etc.) does not send real key presses, so smartKey never sees "(" and nothing closes it.
  // Such an edit still arrives here as an "input". If it is one typed ( [ { quote or closer that the key path did not handle,
  // run it through the same engine and swap the typed character for what a hardware keyboard would have produced.
  function softAutoClose(e, v) {
    if (!settings.autoClose || replaying || engineBusy || !e || e.inputType !== "insertText" || typeof e.data !== "string" || e.data.length !== 1) return false;
    const k = e.data;
    if (!"([{\"'`)]}".includes(k)) return false;
    if (codeEl.selectionStart !== codeEl.selectionEnd) return false;
    const p = codeEl.selectionStart;
    if (v.length !== lastText.length + 1 || v[p - 1] !== k || v.slice(0, p - 1) + v.slice(p) !== lastText) return false;   // not a plain one-character insert at the caret
    const lk = langOf(files[active].name), L = lk && LANGS[lk];
    const res = EDIT.handle(lastText, [p - 1, p - 1], { key: k, shift: false }, settings, ours, L ? { key: lk, token: L.token } : null);
    if (!res) return false;
    const ins = res.edit ? res.edit.ins : "";
    if (res.edit && (res.edit.from !== p - 1 || res.edit.to !== p - 1)) return false;
    if (lastText.slice(0, p - 1) + ins + lastText.slice(p - 1) !== res.text) return false;
    engineBusy = true;
    try { codeEl.edit(p - 1, p, ins); } finally { engineBusy = false; }
    codeEl.setSelectionRange(res.selection[0], res.selection[1]);
    ours = res.ours;
    lastText = codeEl.value;
    if (ins && window.CronoffIde) window.CronoffIde.onInput({ inputType: "insertText", data: ins });
    return true;
  }
  codeEl.addEventListener("input", (e) => {
    const v = codeEl.value;
    if (!engineBusy && v !== lastText) {
      let done = false;
      try { done = softAutoClose(e, v); } catch (err) { console.error(err); }
      if (done) return;
      ours = EDIT.shiftOursByDiff(lastText, v, ours, codeEl.selectionStart);
    }
    lastText = v;
  });
  function applyEdit(res) {
    if (res.edit) {
      const { from, to, ins } = res.edit;
      engineBusy = true;
      try { codeEl.edit(from, to, ins); } finally { engineBusy = false; }
    }
    codeEl.setSelectionRange(res.selection[0], res.selection[1]);
    ours = res.ours;
    lastText = codeEl.value;
    if (res.edit && res.edit.ins && window.CronoffIde) window.CronoffIde.onInput({ inputType: "insertText", data: res.edit.ins });   // Phase 10: typing ( through the smart editor (auto-close) still opens signature help
  }
  // true = the engine handled the key
  function smartKey(e) {
    if (e.isComposing) return false;
    const altGr = !!(e.getModifierState && e.getModifierState("AltGraph"));
    if (e.metaKey || (!altGr && (e.ctrlKey || e.altKey))) return false;
    const k = e.key;
    if (!(k.length === 1 || k === "Enter" || k === "Backspace" || k === "Tab")) return false;
    if (k === "Tab" && !settings.autoIndent) return false;   // old Tab behaviour below
    if (codeEl.value !== lastText) { ours = []; lastText = codeEl.value; }   // file switched or text replaced by code
    const lk = langOf(files[active].name), L = lk && LANGS[lk];
    const res = EDIT.handle(codeEl.value, [codeEl.selectionStart, codeEl.selectionEnd], { key: k, shift: e.shiftKey }, settings, ours, L ? { key: lk, token: L.token } : null);
    if (!res) return false;
    // never push a line past the right edge (Enter and Backspace never grow a line)
    if (res.edit && (k.length === 1 || k === "Tab") && res.text.length > codeEl.value.length) {
      const { from, ins } = res.edit;
      let a = res.text.lastIndexOf("\n", from - 1) + 1, worst = 0;
      const stop = from + ins.length;
      while (a <= stop) {
        let b = res.text.indexOf("\n", a);
        if (b < 0) b = res.text.length;
        worst = Math.max(worst, b - a);
        a = b + 1;
      }
      if (worst > maxCols()) { if (k.length === 1) return false; e.preventDefault(); return true; }
    }
    e.preventDefault();
    applyEdit(res);
    return true;
  }

  /* ---------- autocomplete: what we know about each language ---------- */
  // Each line:  name(arguments)|short explanation   (a name without "(" is a plain value, not something you call)
  const D = (s) => s.trim().split("\n").map((l) => { const [sig, doc] = l.split("|"); const m = /^[\w$.]+/.exec(sig); return { label: m[0], sig: sig.trim(), doc: (doc || "").trim() }; });
  const AC_DOC = {
    py: D(`
print(*values, sep=' ', end='\\n')|Show values on the screen
input(prompt)|Ask the person to type a line (gives a str)
len(obj)|How many items
range(stop)|Numbers 0 up to stop-1 (also range(start, stop, step))
int(x)|Turn x into a whole number
float(x)|Turn x into a decimal number
str(x)|Turn x into text
bool(x)|True or False
list(items)|A new list
dict(**pairs)|A new dictionary
set(items)|A new set (no duplicates)
tuple(items)|A new tuple
sum(items)|Add up the numbers
min(a, b)|Smallest value
max(a, b)|Largest value
abs(x)|Without the minus sign
round(x, digits)|Round a number
sorted(items, key=None, reverse=False)|A new sorted list
reversed(seq)|Go through backwards
enumerate(items, start=0)|Pairs of (index, item)
zip(a, b)|Go through lists side by side
map(func, items)|Apply func to every item
filter(func, items)|Keep items where func is true
any(items)|True if any item is true
all(items)|True if every item is true
open(path, mode='r')|Open a file
type(x)|The type of x
isinstance(x, cls)|Is x of this type?
chr(i)|Character for a number
ord(c)|Number for a character
divmod(a, b)|(a // b, a % b)
pow(a, b)|a to the power b
hex(x)|Number as hex text
bin(x)|Number as binary text
repr(x)|Text that shows x exactly
id(x)|Unique id of an object
dir(x)|Names inside x
getattr(obj, name)|Read an attribute by name
setattr(obj, name, value)|Set an attribute by name
hasattr(obj, name)|Has this attribute?
callable(x)|Can x be called?
iter(x)|Make an iterator
next(it)|Next item of an iterator
super()|The parent class
object|The base of all classes
Exception|Base error class
ValueError|Wrong kind of value
TypeError|Wrong type
KeyError|Missing dictionary key
IndexError|List index out of range
ZeroDivisionError|Dividing by zero
FileNotFoundError|File does not exist
NameError|Unknown name
StopIteration|No more items
`),
    pystr: D(`
upper()|ALL CAPS copy
lower()|all lowercase copy
title()|Capitalise Each Word
capitalize()|Capitalise the first letter
strip()|Remove spaces at both ends
lstrip()|Remove spaces at the start
rstrip()|Remove spaces at the end
split(sep)|Cut into a list of strings
join(items)|Glue strings together with this string between
replace(old, new)|Copy with old swapped for new
find(sub)|Position of sub, or -1
index(sub)|Position of sub, error if missing
count(sub)|How many times sub appears
startswith(prefix)|Begins with prefix?
endswith(suffix)|Ends with suffix?
isdigit()|Only digits?
isalpha()|Only letters?
isalnum()|Only letters and digits?
isspace()|Only spaces?
format(*args)|Fill in {} places
center(width)|Centre in a line of this width
zfill(width)|Pad with zeros on the left
splitlines()|Cut at line breaks
encode()|Turn into bytes
`),
    pylist: D(`
append(item)|Add to the end
extend(items)|Add many items to the end
insert(i, item)|Add at position i
remove(item)|Delete the first match
pop(i)|Remove and give back item i (last by default)
clear()|Remove everything
sort(key=None, reverse=False)|Sort this list in place
reverse()|Reverse this list in place
index(item)|Position of item
count(item)|How many times item appears
copy()|A copy of the list
`),
    pydict: D(`
keys()|All keys
values()|All values
items()|All (key, value) pairs
get(key, default)|Value for key, or default if missing
pop(key)|Remove key and give back its value
update(other)|Add the pairs of another dictionary
setdefault(key, default)|Value for key, adding default if missing
clear()|Remove everything
copy()|A copy of the dictionary
popitem()|Remove the last pair
`),
    pyset: D(`
add(item)|Add an item
remove(item)|Remove (error if missing)
discard(item)|Remove if present
union(other)|Everything in either set
intersection(other)|Only what is in both
difference(other)|In this set but not the other
issubset(other)|All inside the other set?
clear()|Remove everything
pop()|Remove an item
`),
    pyfile: D(`
read()|The whole file as text
readline()|One line
readlines()|All lines as a list
write(text)|Write text
close()|Close the file
`),
    // modules: importing them and what is inside
    "py:math": D(`
sqrt(x)|Square root
pow(x, y)|x to the power y
floor(x)|Round down
ceil(x)|Round up
fabs(x)|Absolute value
sin(x)|Sine (radians)
cos(x)|Cosine (radians)
tan(x)|Tangent (radians)
atan2(y, x)|Angle of a point
log(x, base)|Logarithm
log10(x)|Base 10 logarithm
exp(x)|e to the power x
factorial(n)|n!
gcd(a, b)|Greatest common divisor
hypot(a, b)|Length of the hypotenuse
radians(deg)|Degrees to radians
degrees(rad)|Radians to degrees
pi|3.14159...
e|2.71828...
inf|Infinity
`),
    "py:random": D(`
random()|Decimal from 0 up to 1
randint(a, b)|Whole number from a to b (both included)
choice(items)|One random item
choices(items, k=1)|k random items (can repeat)
sample(items, k)|k different random items
shuffle(items)|Shuffle a list in place
uniform(a, b)|Random decimal between a and b
seed(n)|Make random numbers repeatable
randrange(stop)|Random number like range()
`),
    "py:time": D(`
sleep(seconds)|Wait
time()|Seconds since 1970
perf_counter()|Precise timer
strftime(format)|Format the time as text
localtime()|Current local time
monotonic()|Clock that never goes back
`),
    "py:os": D(`
getcwd()|Current folder
listdir(path)|Names inside a folder
path|File name helpers
remove(path)|Delete a file
mkdir(path)|Make a folder
environ|Environment variables
`),
    "py:sys": D(`
argv|Command line arguments
exit(code)|Stop the program
stdout|Standard output
stdin|Standard input
version|Python version
path|Where imports are searched
`),
    "py:json": D(`
dumps(obj)|Turn data into JSON text
loads(text)|Turn JSON text into data
dump(obj, file)|Write JSON to a file
load(file)|Read JSON from a file
`),
    "py:re": D(`
match(pattern, text)|Match at the start
search(pattern, text)|Find the first match anywhere
findall(pattern, text)|All matches as a list
sub(pattern, repl, text)|Replace matches
split(pattern, text)|Split at matches
compile(pattern)|Prepare a pattern
IGNORECASE|Ignore upper/lower case
`),
    "py:datetime": D(`
datetime|Date and time
date|Just a date
timedelta|A length of time
now()|Current date and time
today()|Today
`),
    "py:string": D(`
ascii_letters|a-z and A-Z
ascii_lowercase|a-z
ascii_uppercase|A-Z
digits|0123456789
punctuation|!"#$%...
`),
    "py:collections": D(`
Counter(items)|Count how often things appear
defaultdict(factory)|Dictionary with default values
deque(items)|Fast queue
namedtuple(name, fields)|Tuple with named fields
OrderedDict()|Dictionary that remembers order
`),
    "py:itertools": D(`
permutations(items)|All orderings
combinations(items, r)|All groups of r
product(a, b)|Every pair
chain(a, b)|Go through several lists in a row
count(start)|Count up forever
cycle(items)|Repeat items forever
groupby(items)|Group neighbours
`),
    "py:statistics": D(`
mean(items)|Average
median(items)|Middle value
mode(items)|Most common value
stdev(items)|Standard deviation
`),
    "py:turtle": D(`
Turtle()|A drawing turtle
forward(n)|Move forward
backward(n)|Move back
left(deg)|Turn left
right(deg)|Turn right
penup()|Stop drawing
pendown()|Start drawing
color(name)|Pen colour
goto(x, y)|Jump to a point
circle(r)|Draw a circle
`),
    "py:pygame": D(`
init()|Start pygame
display|Window functions
event|Keyboard and mouse events
draw|Draw shapes
time|Clock helpers
Rect(x, y, w, h)|A rectangle
quit()|Close pygame
`),
    js: D(`
console|Print to the Output
Math|Maths helpers
JSON|Read and write JSON
Object|Object helpers
Array|Array helpers
String|Text helpers
Number|Number helpers
Date|Dates and times
Promise|Values that arrive later
Map|Key to value
Set|Unique values
Symbol|Unique keys
Error|An error
RegExp|Patterns
parseInt(text, base)|Text to a whole number
parseFloat(text)|Text to a decimal number
isNaN(x)|Is it Not-a-Number?
input(prompt)|Ask the person to type a line
prompt(message)|Same as input
alert(message)|Show a message
setTimeout(fn, ms)|Run fn once after ms milliseconds
setInterval(fn, ms)|Run fn again and again
clearTimeout(id)|Cancel a timeout
clearInterval(id)|Stop an interval
requestAnimationFrame(fn)|Run fn before the next screen draw
fetch(url)|Download something (needs internet)
document|The web page (HTML tabs)
window|The window
canvas|The drawing area
ctx|The 2D drawing tools
beep(freq, ms, volume, wave)|Play a sound
require(path)|Load another tab
module|This tab's exports
exports|This tab's exports
`),
    jsstr: D(`
length|Number of characters
toUpperCase()|ALL CAPS copy
toLowerCase()|all lowercase copy
trim()|Remove spaces at both ends
split(sep)|Cut into an array
slice(start, end)|A piece of the text
substring(start, end)|A piece of the text
indexOf(sub)|Position of sub, or -1
includes(sub)|Contains sub?
startsWith(prefix)|Begins with prefix?
endsWith(suffix)|Ends with suffix?
replace(old, new)|Copy with first old swapped for new
replaceAll(old, new)|Copy with all old swapped for new
repeat(n)|Repeat n times
padStart(len, fill)|Pad on the left
padEnd(len, fill)|Pad on the right
charAt(i)|Character at position i
at(i)|Character at i (negative counts from the end)
match(re)|Find matches
concat(text)|Join text
`),
    jsarr: D(`
length|Number of items
push(item)|Add to the end
pop()|Remove from the end
shift()|Remove from the start
unshift(item)|Add to the start
slice(start, end)|A piece of the array
splice(start, count)|Remove or insert in place
concat(other)|Join arrays
join(sep)|Glue items into text
indexOf(item)|Position of item
includes(item)|Contains item?
find(fn)|First item where fn is true
findIndex(fn)|Position of that item
filter(fn)|Items where fn is true
map(fn)|New array with fn applied
forEach(fn)|Run fn on each item
reduce(fn, start)|Combine all items into one value
some(fn)|True if fn is true for any
every(fn)|True if fn is true for all
sort(fn)|Sort in place
reverse()|Reverse in place
flat()|Flatten nested arrays
fill(value)|Fill with a value
at(i)|Item at i (negative counts from the end)
keys()|Positions
entries()|[position, item] pairs
`),
    jsmap: D(`
get(key)|Value for key
set(key, value)|Store a value
has(key)|Is key there?
delete(key)|Remove key
clear()|Remove everything
size|Number of entries
keys()|All keys
values()|All values
entries()|All [key, value] pairs
forEach(fn)|Run fn on each entry
add(value)|Add a value (Set)
`),
    jsnum: D(`
toFixed(digits)|Text with this many decimals
toString(base)|As text
toLocaleString()|As text with separators
`),
    "js:console": D(`
log(...values)|Print to the Output
error(...values)|Print in red
warn(...values)|Print a warning
info(...values)|Print information
table(data)|Print as a table
clear()|Clear the Output
`),
    "js:Math": D(`
floor(x)|Round down
ceil(x)|Round up
round(x)|Round to nearest
random()|Decimal from 0 up to 1
max(a, b)|Largest value
min(a, b)|Smallest value
abs(x)|Without the minus sign
sqrt(x)|Square root
pow(x, y)|x to the power y
sin(x)|Sine (radians)
cos(x)|Cosine (radians)
atan2(y, x)|Angle of a point
trunc(x)|Cut off the decimals
sign(x)|-1, 0 or 1
PI|3.14159...
E|2.71828...
`),
    "js:JSON": D(`
stringify(value)|Turn data into JSON text
parse(text)|Turn JSON text into data
`),
    "js:Object": D(`
keys(obj)|Names of the properties
values(obj)|Values of the properties
entries(obj)|[name, value] pairs
assign(target, source)|Copy properties
freeze(obj)|Make unchangeable
fromEntries(pairs)|Make an object from pairs
`),
    "js:Array": D(`
isArray(x)|Is x an array?
from(items)|Make an array from something iterable
of(a, b)|Make an array from these values
`),
    "js:Number": D(`
isInteger(x)|Whole number?
parseFloat(text)|Text to decimal
MAX_SAFE_INTEGER|Largest safe whole number
`),
    "js:Promise": D(`
all(promises)|Wait for all
race(promises)|First one to finish
resolve(value)|A finished promise
reject(error)|A failed promise
`),
    "js:Date": D(`
now()|Milliseconds since 1970
`),
    "js:document": D(`
getElementById(id)|Find an element by id
querySelector(css)|Find the first matching element
querySelectorAll(css)|Find all matching elements
createElement(tag)|Make a new element
body|The page body
addEventListener(type, fn)|Run fn when something happens
`),
    "js:window": D(`
addEventListener(type, fn)|Run fn when something happens
innerWidth|Window width
innerHeight|Window height
`),
    "js:ctx": D(`
fillRect(x, y, w, h)|Filled rectangle
strokeRect(x, y, w, h)|Rectangle outline
clearRect(x, y, w, h)|Erase a rectangle
fillStyle|Fill colour
strokeStyle|Line colour
lineWidth|Line thickness
beginPath()|Start a new shape
arc(x, y, r, start, end)|Circle or arc
moveTo(x, y)|Move the pen
lineTo(x, y)|Draw a line
fill()|Fill the shape
stroke()|Outline the shape
fillText(text, x, y)|Draw text
font|Text font
save()|Remember drawing settings
restore()|Go back to saved settings
translate(x, y)|Move the origin
rotate(angle)|Rotate drawing
`),
    lua: D(`
print(...)|Show values
io.read(format)|Read input
string.format(fmt, ...)|Fill in %d %s places
table.insert(t, v)|Add to a table
table.remove(t, i)|Remove from a table
table.concat(t, sep)|Join into text
math.floor(x)|Round down
math.random(a, b)|Random number
tostring(x)|To text
tonumber(x)|To number
type(x)|The type of x
pairs(t)|Go through all pairs
ipairs(t)|Go through a list
require(name)|Load another tab
`),
    html: [],
  };
  const HTML_TAGS = D(`
div|A box
span|Inline text
p|A paragraph
h1|Biggest heading
h2|Heading
h3|Smaller heading
a|A link
img|A picture
button|A button
input|A field to type in
form|A form
label|Text for a field
select|A drop-down list
option|One choice in a list
textarea|A big text field
ul|A bullet list
ol|A numbered list
li|A list item
table|A table
tr|A table row
td|A table cell
th|A table heading cell
thead|Table head
tbody|Table body
header|Top part of a page
footer|Bottom part of a page
nav|Navigation links
main|Main content
section|A section
article|An article
aside|Side content
canvas|A drawing area
video|A video
audio|A sound
script|JavaScript
style|CSS
link|Link a file (like CSS)
meta|Page information
title|Page title
head|Page information area
body|The page itself
html|The whole page
br|A line break
hr|A line across
strong|Bold, important
em|Italic, emphasis
code|Computer code
pre|Keep spaces and line breaks
iframe|A page inside a page
`);
  const HTML_VOID = new Set("br hr img input link meta source track wbr area base col embed param".split(" "));
  const HTML_ATTRS = D(`
class|CSS class names
id|Unique name
style|Inline CSS
href|Link address
src|File address
alt|Text for a picture
title|Tooltip text
type|Kind
name|Name
value|Value
placeholder|Hint text
width|Width
height|Height
target|Where to open a link
rel|Relationship (stylesheet...)
charset|Text encoding
content|Meta content
onclick|Run JavaScript when clicked
oninput|Run JavaScript when typed
defer|Run after the page loads
disabled|Switch off
checked|Ticked
required|Must be filled in
hidden|Hide it
lang|Language
`);
  const CSS_PROPS_DOC = D(`
color|Text colour
background|Background
background-color|Background colour
border|Border
border-radius|Round corners
margin|Space outside
padding|Space inside
width|Width
height|Height
max-width|Largest width
min-height|Smallest height
display|How it is laid out
flex|Flexible sizing
flex-direction|Row or column
justify-content|Space along the main line
align-items|Space across the line
gap|Space between children
grid-template-columns|Grid columns
position|How it is placed
top|From the top
left|From the left
right|From the right
bottom|From the bottom
z-index|Stacking order
font-size|Text size
font-family|Font
font-weight|Bold or not
line-height|Line spacing
text-align|Align text
text-decoration|Underline etc.
opacity|See-through amount
overflow|What if it is too big
cursor|Mouse pointer
transition|Smooth change
transform|Move, scale, rotate
box-shadow|Shadow
`);
  const CSS_VALUES = { display: "none block inline inline-block flex grid", position: "static relative absolute fixed sticky", "text-align": "left center right justify", "flex-direction": "row column row-reverse column-reverse", "justify-content": "flex-start center flex-end space-between space-around space-evenly", "align-items": "stretch flex-start center flex-end baseline", overflow: "visible hidden scroll auto", cursor: "pointer default text move not-allowed", "font-weight": "normal bold 100 400 700", "text-decoration": "none underline line-through", "box-sizing": "border-box content-box" };
  // Small ready-made patterns (type the word, press Tab). $1 $2 are places to fill in; $0 is where the cursor ends.
  const SNIPPETS = {
    py: [["for", "for ${1:item} in ${2:items}:\n    $0", "for loop"], ["while", "while ${1:condition}:\n    $0", "while loop"], ["if", "if ${1:condition}:\n    $0", "if"], ["ifelse", "if ${1:condition}:\n    ${2:pass}\nelse:\n    $0", "if / else"], ["def", "def ${1:name}(${2:args}):\n    $0", "function"], ["class", "class ${1:Name}:\n    def __init__(self${2:}):\n        $0", "class"], ["try", "try:\n    $1\nexcept ${2:Exception} as e:\n    $0", "try / except"], ["with", "with open(${1:path}) as ${2:f}:\n    $0", "with open"], ["main", "if __name__ == \"__main__\":\n    $0", "main guard"]],
    js: [["for", "for (let ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n  $0\n}", "for loop"], ["forof", "for (const ${1:item} of ${2:items}) {\n  $0\n}", "for...of"], ["if", "if (${1:condition}) {\n  $0\n}", "if"], ["ifelse", "if (${1:condition}) {\n  $1\n} else {\n  $0\n}", "if / else"], ["function", "function ${1:name}(${2:args}) {\n  $0\n}", "function"], ["arrow", "const ${1:name} = (${2:args}) => {\n  $0\n};", "arrow function"], ["class", "class ${1:Name} {\n  constructor(${2:args}) {\n    $0\n  }\n}", "class"], ["try", "try {\n  $1\n} catch (e) {\n  $0\n}", "try / catch"], ["while", "while (${1:condition}) {\n  $0\n}", "while loop"]],
    lua: [["for", "for ${1:i} = 1, ${2:n} do\n  $0\nend", "for loop"], ["if", "if ${1:condition} then\n  $0\nend", "if"], ["function", "function ${1:name}(${2:args})\n  $0\nend", "function"]],
    html: [["html5", "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n  <meta charset=\"UTF-8\">\n  <title>${1:Title}</title>\n</head>\n<body>\n  $0\n</body>\n</html>", "page skeleton"]],
  };
  SNIPPETS.ts = SNIPPETS.js;

  /* ---------- autocomplete: the engine ---------- */
  const acEl = document.createElement("div");
  acEl.id = "ac"; acEl.hidden = true; acEl.setAttribute("role", "listbox"); const acName = () => acEl.setAttribute("aria-label", window.t("ed.suggestions", "Suggestions")); acName();
  if (window.CronoffI18n) window.CronoffI18n.onChange(acName);
  acEl.innerHTML = '<ul></ul><div class="acdoc"></div>';
  document.body.appendChild(acEl);
  const acList = acEl.querySelector("ul"), acDocEl = acEl.querySelector(".acdoc");
  codeEl.setAttribute("aria-autocomplete", "list"); codeEl.setAttribute("aria-controls", "ac");
  let ac = null, snip = null;                      // ac: the open list. snip: an expanded snippet with places to fill in
  let acFreq = {};                                 // what you picked before, so your favourites come first
  try { acFreq = JSON.parse(localStorage.getItem("cronoff-ac-freq") || "{}") || {}; } catch {}
  const KIND = { k: "keyword", f: "function", m: "method", v: "variable", c: "class", s: "snippet", t: "tag", a: "attribute", p: "property", M: "module", x: "name" };

  // ---- matching: prefix, then word initials (gcs -> get_current_state), then inside the word, then letters in order ----
  function fuzzy(q, label) {
    if (!q) return { score: 50, idx: [] };
    const ql = q.toLowerCase(), ll = label.toLowerCase();
    if (ll.startsWith(ql)) return { score: 100 + (label.startsWith(q) ? 8 : 0) - Math.min(label.length - q.length, 30) * 0.3, idx: Array.from(q, (_, i) => i) };
    const parts = [];
    label.replace(/[A-Z]?[a-z\d]+|[A-Z]+(?![a-z])|\d+/g, (m, o) => { parts.push([m.toLowerCase(), o]); return m; });
    let qi = 0, idx = [], skipped = 0;
    for (const [w, o] of parts) {
      if (qi < ql.length && w[0] === ql[qi]) {
        let j = 0;
        while (j < w.length && qi < ql.length && w[j] === ql[qi]) { idx.push(o + j); j++; qi++; }
      } else skipped++;
    }
    if (qi === ql.length && ql.length >= 2) return { score: 78 - skipped, idx };
    const at = ll.indexOf(ql);
    if (at >= 0) return { score: 58 - Math.min(at, 20) * 0.5, idx: Array.from(q, (_, i) => at + i) };
    if (ql.length >= 4) {                                   // letters in order: only for longer words, or it is just noise
      let p = 0; idx = [];
      for (let i = 0; i < ll.length && p < ql.length; i++) if (ll[i] === ql[p]) { idx.push(i); p++; }
      if (p === ql.length) return { score: 32 - (idx[idx.length - 1] - idx[0] - ql.length) * 0.4, idx };
    }
    return null;
  }

  // ---- what the file, and the other tabs, define ----
  const wordCache = {};
  function scanWords(text, lk) {
    const L = LANGS[lk], out = new Map();
    if (!L || !L.token || text.length > 200000) return out;
    const re = new RegExp(L.token.source, L.token.flags.includes("g") ? L.token.flags : L.token.flags + "g");
    let t;
    while ((t = re.exec(text))) {
      if (t[0].length === 0) { re.lastIndex++; continue; }
      const w = t[4];
      if (w && w.length > 1 && !(L.kw && L.kw.has(w))) { const e = out.get(w); if (e) e.count++; else out.set(w, { kind: "v", count: 1 }); }
    }
    const set = (re2, kind, g = 1) => { let m; re2.lastIndex = 0; while ((m = re2.exec(text))) { const e = out.get(m[g]); if (e) e.kind = kind; else out.set(m[g], { kind, count: 1 }); } };
    if (lk === "py") { set(/\bdef\s+([A-Za-z_]\w*)/g, "f"); set(/\bclass\s+([A-Za-z_]\w*)/g, "c"); }
    else if (lk === "js" || lk === "ts") {
      set(/\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)/g, "f"); set(/\bclass\s+([A-Za-z_$][\w$]*)/g, "c");
      set(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/g, "f");
    } else if (lk === "lua") set(/\bfunction\s+([A-Za-z_][\w.:]*)/g, "f");
    return out;
  }
  function wordsOf(f) {
    const lk = langOf(f.name), text = f.id === tid() ? codeEl.value : f.code, c = wordCache[f.id];
    if (c && c.text === text && c.lk === lk) return c.map;
    const map = lk ? scanWords(text, lk) : new Map();
    wordCache[f.id] = { text, lk, map };
    return map;
  }
  // The names another tab offers to the ones that import it.
  function exportsOf(f) {
    const lk = langOf(f.name), text = f.id === tid() ? codeEl.value : f.code, out = [];
    const add = (name, kind) => { if (name && !out.some((o) => o.name === name)) out.push({ name, kind }); };
    let m;
    if (lk === "py") {
      for (const r of [[/^def\s+([A-Za-z]\w*)/gm, "f"], [/^class\s+([A-Za-z]\w*)/gm, "c"], [/^([A-Za-z]\w*)\s*=(?!=)/gm, "v"]]) { r[0].lastIndex = 0; while ((m = r[0].exec(text))) add(m[1], r[1]); }
    } else if (lk === "js" || lk === "ts") {
      const e1 = /\bexport\s+(?:default\s+)?(?:async\s+)?(function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
      while ((m = e1.exec(text))) add(m[2], m[1].startsWith("function") ? "f" : m[1] === "class" ? "c" : "v");
      const e2 = /\bexport\s*\{([^}]*)\}/g;
      while ((m = e2.exec(text))) m[1].split(",").forEach((p) => { const n = p.trim().split(/\s+as\s+/).pop(); if (/^[A-Za-z_$][\w$]*$/.test(n)) add(n, "v"); });
      const e3 = /\b(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g;
      while ((m = e3.exec(text))) add(m[1], "v");
      const e4 = /\bmodule\.exports\s*=\s*\{([^}]*)\}/g;
      while ((m = e4.exec(text))) m[1].split(",").forEach((p) => { const n = p.trim().split(/[:(\s]/)[0]; if (/^[A-Za-z_$][\w$]*$/.test(n)) add(n, "v"); });
    } else if (lk === "lua") { const l = /^function\s+([A-Za-z_]\w*)/gm; while ((m = l.exec(text))) add(m[1], "f"); }
    return out;
  }
  const otherTabs = () => (settings.linkTabs ? files.filter((f) => f.id !== tid()) : []);
  const tabFor = (name, exts) => otherTabs().find((f) => exts.some((x) => f.name.toLowerCase() === (name + "." + x).toLowerCase() || f.name === name));
  const toItem = (e, src) => ({ label: e.name, kind: e.kind, doc: src ? "from " + src : "", call: e.kind === "f" || e.kind === "c", sig: "" });
  const docItems = (list, kind) => list.map((d) => ({ label: d.label, sig: d.sig, doc: d.doc, kind: /\(/.test(d.sig) ? kind : kind === "m" ? "p" : "v", call: /\(/.test(d.sig), empty: /\(\s*\)/.test(d.sig) }));

  // Text from the editor goes into a RegExp only through this.
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  // A guess at what a name holds, from where it was given a value.
  function inferType(v, name, lk) {
    const e = reEsc(name);
    let last = null, m;
    const re = lk === "py" ? new RegExp("^\\s*" + e + "\\s*=(?!=)\\s*(.+)$", "gm") : new RegExp("\\b(?:const|let|var)\\s+" + e + "\\s*=\\s*(.+)$|^\\s*" + e + "\\s*=(?!=)\\s*(.+)$", "gm");
    while ((m = re.exec(v))) last = (m[1] || m[2] || "").trim();
    if (last === null) return null;
    if (/^[rbfRBF]{0,2}(["'`])/.test(last) || /^(input|str)\(/.test(last)) return "str";
    if (/^\[/.test(last) || /^(list|sorted)\(/.test(last) || /^new Array|^Array\./.test(last)) return "list";
    if (/^\{.*:/.test(last) || /^dict\(/.test(last)) return lk === "py" ? "dict" : "obj";
    if (/^\{/.test(last) || /^set\(/.test(last)) return "set";
    if (/^new Map\(/.test(last)) return "map";
    if (/^new Set\(/.test(last)) return "set";
    if (/^open\(/.test(last)) return "file";
    if (/^-?\d/.test(last) || /^(int|float|Number|parseInt|parseFloat)\(/.test(last)) return "num";
    return null;
  }
  const TYPE_DOC = { py: { str: "pystr", list: "pylist", dict: "pydict", set: "pyset", file: "pyfile" }, js: { str: "jsstr", list: "jsarr", map: "jsmap", set: "jsmap", num: "jsnum" } };

  function inStringOrComment(lb, lk) {
    const line = lk === "lua" || lk === "sql" ? "--" : lk === "py" || lk === "rb" ? "#" : lk === "scm" ? ";" : lk === "pl" ? "%" : "//";
    let q = null;
    for (let i = 0; i < lb.length; i++) {
      const c = lb[i];
      if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || (c === "`" && lk !== "py")) q = c;
      else if (lb.startsWith(line, i)) return true;
    }
    return !!q;
  }
  // Which part of an HTML file is the cursor in: the page, a <script> or a <style>?
  function htmlContext(v, pos) {
    const before = v.slice(0, pos).toLowerCase();
    for (const [name, res] of [["script", "js"], ["style", "css"]]) {
      const o = before.lastIndexOf("<" + name), c = before.lastIndexOf("</" + name);
      if (o > c && o >= 0) { const gt = before.indexOf(">", o); if (gt >= 0) return res; }
    }
    return "html";
  }
  function openTags(v, pos) {            // tags opened but not yet closed before pos (nearest last)
    const st = [], re = /<(\/?)([A-Za-z][\w-]*)[^<>]*?(\/?)>/g, s = v.slice(0, pos);
    let m;
    while ((m = re.exec(s))) {
      const name = m[2].toLowerCase();
      if (m[1]) { const i = st.lastIndexOf(name); if (i >= 0) st.length = i; }
      else if (!m[3] && !HTML_VOID.has(name)) st.push(name);
    }
    return st;
  }

  // ---- what to suggest here? ----
  function acContext(force) {
    const v = codeEl.value, pos = codeEl.selectionStart;
    if (codeEl.selectionEnd !== pos || v.length > 400000) return null;
    const lk = langOf(files[active].name);
    if (!lk) return null;
    const ls = v.lastIndexOf("\n", pos - 1) + 1, lb = v.slice(ls, pos);
    let k = lk;
    if (lk === "html") {
      k = htmlContext(v, pos);
      if (k === "html") {
        const seg = v.slice(Math.max(0, v.lastIndexOf("<", pos - 1)), pos);
        let m;
        if ((m = /^<\/([\w-]*)$/.exec(seg))) return { mode: "closetag", k, prefix: m[1], from: pos - m[1].length, v, pos };
        if ((m = /^<([A-Za-z][\w-]*)?$/.exec(seg)) && v[pos - seg.length] === "<") return { mode: "tag", k, prefix: m[1] || "", from: pos - (m[1] || "").length, v, pos };
        if (seg.startsWith("<") && !seg.includes(">") && /^<[A-Za-z]/.test(seg)) {
          const tag = /^<([A-Za-z][\w-]*)/.exec(seg)[1].toLowerCase();
          const quotes = (seg.match(/"/g) || []).length % 2;
          if (quotes) { const mv = /([\w:-]+)\s*=\s*"([^"]*)$/.exec(seg); return mv ? { mode: "attrvalue", k, tag, attr: mv[1].toLowerCase(), prefix: mv[2], from: pos - mv[2].length, v, pos } : null; }
          const pm = /(^|\s)([\w:-]*)$/.exec(seg);
          if (pm && /\s/.test(seg)) return { mode: "attr", k, tag, prefix: pm[2], from: pos - pm[2].length, v, pos };
        }
        return force ? { mode: "word", k: "html", prefix: (/([\w-]*)$/.exec(lb) || [""])[0], from: pos - ((/([\w-]*)$/.exec(lb) || [""])[0].length), v, pos } : null;
      }
    }
    if (k === "css") {
      const vm = /([\w-]+)\s*:\s*([\w-]*)$/.exec(lb);
      if (vm) return { mode: "cssvalue", k, prop: vm[1], prefix: vm[2], from: pos - vm[2].length, v, pos };
      const pm = /(?:^|[{;])\s*([\w-]*)$/.exec(lb);
      if (pm && (pm[1].length >= 1 || force)) return { mode: "cssprop", k, prefix: pm[1], from: pos - pm[1].length, v, pos };
      return null;
    }
    let m;
    if ((k === "js" || k === "ts") && (m = /(?:\bfrom\s+|\brequire\(\s*|\bimport\s+)(["'])\.{0,2}\/?([\w.\/-]*)$/.exec(lb))) return { mode: "path", k, prefix: m[2], from: pos - m[2].length, v, pos };
    if (inStringOrComment(lb, k)) return null;
    if (k === "py") {
      if ((m = /^\s*from\s+([\w.]+)\s+import\s+(?:[\w\s,]*,\s*)?(\w*)$/.exec(lb))) return { mode: "fromimport", k, mod: m[1], prefix: m[2], from: pos - m[2].length, v, pos };
      if ((m = /^\s*(?:from|import)\s+(?:[\w.\s]*,\s*)?(\w*)$/.exec(lb)) && !/^\s*from\s+\S+\s+/.test(lb)) return { mode: "import", k, prefix: m[1], from: pos - m[1].length, v, pos };
    }
    if (/\b(def|class|function|let|const|var|fn|func|struct|enum|interface|type|trait|impl|local|as)\s+[\w$]*$/.test(lb) && !force) return null;
    if ((m = /((?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)|["'`\])])\.([A-Za-z_$][\w$]*)?$/.exec(lb)) && !/\d$/.test(lb.slice(0, lb.length - (m[2] || "").length - 1))) {
      const recv = m[1].trim(), prefix = m[2] || "";
      return { mode: "member", k, recv, prefix, from: pos - prefix.length, v, pos };
    }
    m = /([A-Za-z_$][\w$]*)$/.exec(lb);
    const prefix = m ? m[1] : "";
    if (prefix.length < 2 && !force) return null;
    return { mode: "word", k, prefix, from: pos - prefix.length, v, pos };
  }

  function acBuild(ctx, smart) {
    const { mode, k, v } = ctx;
    let items = [];
    const L = LANGS[k] || {};
    if (mode === "tag") items = HTML_TAGS.map((d) => ({ label: d.label, sig: "<" + d.label + ">", doc: d.doc, kind: "t" }));
    else if (mode === "closetag") items = openTags(v, ctx.from - 2).reverse().filter((t, i, a) => a.indexOf(t) === i).map((t, i) => ({ label: t, insert: t + ">", sig: "</" + t + ">", doc: "close <" + t + ">", kind: "t", weight: 40 - i }));
    else if (mode === "attr") {
      const extra = { a: "href target rel", img: "src alt width height", input: "type name value placeholder required disabled checked", link: "rel href", script: "src type defer", meta: "charset name content", form: "action method", button: "type disabled onclick", label: "for", select: "name", textarea: "name rows cols placeholder", canvas: "width height", iframe: "src width height", td: "colspan rowspan", th: "colspan rowspan", video: "src controls width height", audio: "src controls" }[ctx.tag] || "";
      const bool = new Set("defer disabled checked required hidden controls".split(" "));
      items = HTML_ATTRS.map((d) => ({ label: d.label, insert: bool.has(d.label) ? d.label : d.label + '=""', back: bool.has(d.label) ? 0 : 1, sig: d.label, doc: d.doc, kind: "a", weight: extra.split(" ").includes(d.label) ? 14 - extra.split(" ").indexOf(d.label) * 0.7 : 0 }));
      extra.split(" ").forEach((n, xi) => { if (n && !items.some((i) => i.label === n)) items.push({ label: n, insert: bool.has(n) ? n : n + '=""', back: bool.has(n) ? 0 : 1, sig: n, doc: "", kind: "a", weight: 14 - xi * 0.7 }); });
    } else if (mode === "attrvalue") {
      const vals = { type: ctx.tag === "input" ? "text number password email checkbox radio button submit range color date file" : ctx.tag === "script" ? "module text/javascript" : "button submit reset", rel: "stylesheet icon preload", target: "_blank _self", lang: "en" }[ctx.attr];
      items = (vals || "").split(" ").filter(Boolean).map((x) => ({ label: x, sig: ctx.attr + '="' + x + '"', doc: "", kind: "v" }));
    } else if (mode === "cssprop") items = CSS_PROPS_DOC.map((d) => ({ label: d.label, insert: d.label + ": ", sig: d.label + ": ;", doc: d.doc, kind: "p" }));
    else if (mode === "cssvalue") items = (CSS_VALUES[ctx.prop] || "").split(" ").filter(Boolean).map((x) => ({ label: x, sig: ctx.prop + ": " + x, doc: "", kind: "v" }));
    else if (mode === "path") items = otherTabs().filter((f) => /\.(js|mjs|ts|json)$/i.test(f.name)).map((f) => ({ label: f.name, sig: "./" + f.name, doc: "another tab", kind: "M" }));
    else if (mode === "import") {
      const std = Object.keys(AC_DOC).filter((x) => x.startsWith("py:")).map((x) => x.slice(3));
      items = ["os", "sys", "math", "random", "time", "json", "re", "datetime", "string", "collections", "itertools", "statistics", "turtle", "pygame"].concat(std).filter((x, i, a) => a.indexOf(x) === i).map((x) => ({ label: x, sig: "import " + x, doc: "module", kind: "M" }));
      for (const f of otherTabs()) if (/\.py$/i.test(f.name)) items.push({ label: f.name.replace(/\.py$/i, ""), sig: "import " + f.name.replace(/\.py$/i, ""), doc: "another tab", kind: "M", weight: 20 });
    } else if (mode === "fromimport") {
      const f = tabFor(ctx.mod, ["py"]);
      if (f) items = exportsOf(f).map((e) => ({ label: e.name, sig: "", doc: "from " + f.name, kind: e.kind, weight: 20 }));
      else if (AC_DOC["py:" + ctx.mod]) items = docItems(AC_DOC["py:" + ctx.mod], "f").map((i) => Object.assign(i, { call: false }));
    } else if (mode === "member") {
      items = memberItems(ctx);
    } else {                                   // plain words
      const seen = new Set();
      const push = (it) => { if (!seen.has(it.label)) { seen.add(it.label); items.push(it); } };
      const here = wordsOf(files[active]);
      if (settings.snippets) for (const [trig, body, doc] of SNIPPETS[k] || []) push({ label: trig, snippet: body, sig: doc, doc: "pattern: type it, press Tab", kind: "s", weight: 6 });
      for (const [label, e] of here) if (e.kind !== "v" || e.count > 1 || label !== ctx.prefix) push({ label, kind: e.kind, doc: "in this file", sig: "", call: e.kind === "f" || e.kind === "c", weight: 8 + Math.min(e.count, 6) });
      for (const d of AC_DOC[k] || []) push(docItems([d], "f")[0] && Object.assign(docItems([d], "f")[0], { weight: 3 }));
      if (L.kw) for (const w of L.kw) push({ label: w, kind: "k", sig: "", doc: "keyword", weight: 1 });
      if (L.bi) for (const w of L.bi) if (w) push({ label: w, kind: "f", sig: "", doc: "built in", weight: 3, call: false });
      for (const f of otherTabs()) {
        if (langOf(f.name) !== k) continue;
        for (const e of exportsOf(f)) push({ label: e.name, kind: e.kind, doc: "from " + f.name, sig: "", call: e.kind === "f" || e.kind === "c", weight: 5 });
      }
    }
    if (smart) {                               // Phase 10: the engine's answer; the basic list only adds snippets and names from other tabs
      if (mode === "member") items = smart;
      else { const seen = new Set(smart.map((i) => i.label)); items = smart.concat(items.filter((i) => i && !seen.has(i.label) && (i.kind === "s" || /^from /.test(i.doc || "") || i.doc === "another tab"))); }
    }
    // score (ties keep the order of the lists above, which is the useful order)
    const out = [];
    items.forEach((it, i) => { if (it) it.ord = i; });
    for (const it of items) {
      if (!it || !it.label) continue;
      const m = fuzzy(ctx.prefix, it.label);
      if (!m) continue;
      const fq = acFreq[it.label] || 0;
      it.match = m.idx;
      it.score = m.score + (it.weight || 0) + Math.min(fq, 6) * 1.5;
      out.push(it);
    }
    out.sort((a, b) => b.score - a.score || a.ord - b.ord);
    return out.slice(0, 60);
  }
  function memberItems(ctx) {
    const { k, recv, v } = ctx;
    const first = recv.split(".")[0], firstRe = reEsc(first);
    // modules and objects we know by name (math. console. Math. ...)
    let table = AC_DOC[k + ":" + recv];
    if (!table && k === "py") {                                  // import math as m / a tab imported as a name
      const al = new RegExp("^\\s*import\\s+([\\w.]+)\\s+as\\s+" + firstRe + "\\s*$", "m").exec(v);
      if (al) table = AC_DOC["py:" + al[1]];
    }
    if (table) return docItems(table, "m");
    // another tab imported as a name
    if (settings.linkTabs) {
      if (k === "py") {
        const al = new RegExp("^\\s*import\\s+([\\w.]+)(?:\\s+as\\s+" + firstRe + ")?\\s*$", "m");
        const asm = new RegExp("^\\s*import\\s+(\\w+)\\s+as\\s+" + firstRe + "\\s*$", "m").exec(v);
        const mod = asm ? asm[1] : al.test(v) && new RegExp("^\\s*import\\s+" + firstRe + "\\b", "m").test(v) ? first : null;
        const f = mod && tabFor(mod, ["py"]);
        if (f) return exportsOf(f).map((e) => toItem(e, f.name));
      } else if (k === "js" || k === "ts") {
        const im = new RegExp("\\bimport\\s*\\*\\s*as\\s+" + firstRe + "\\s+from\\s*[\"']\\.{0,2}/?([^\"']+)[\"']|\\b(?:const|let|var)\\s+" + firstRe + "\\s*=\\s*require\\(\\s*[\"']\\.{0,2}/?([^\"']+)[\"']\\s*\\)").exec(v);
        const name = im && (im[1] || im[2]);
        const f = name && otherTabs().find((t) => t.name === name || t.name === name + ".js" || t.name === name + ".ts");
        if (f) return exportsOf(f).map((e) => toItem(e, f.name));
      }
    }
    // self.attr: what the file's classes give themselves
    if (k === "py" && recv === "self") {
      const out = new Map(); let m;
      const a = /\bself\.([A-Za-z_]\w*)\s*=(?!=)/g, d = /\bdef\s+([A-Za-z_]\w*)\s*\(\s*self/g;
      while ((m = a.exec(v))) out.set(m[1], { label: m[1], kind: "v", doc: "attribute", sig: "", weight: 10 });
      while ((m = d.exec(v))) if (!m[1].startsWith("__")) out.set(m[1], { label: m[1], kind: "m", doc: "method", sig: m[1] + "()", call: true, weight: 10 });
      return [...out.values()];
    }
    if (k === "js" && recv === "this") {
      const out = new Map(); let m; const a = /\bthis\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
      while ((m = a.exec(v))) out.set(m[1], { label: m[1], kind: "v", doc: "property", sig: "", weight: 10 });
      return [...out.values()];
    }
    // what is this name? string, list, ...
    let type = null;
    if (/^["'`]$/.test(recv.slice(-1)) || /^["'`]/.test(recv)) type = "str"; else if (recv === "]") type = "list";
    else if (/^[A-Za-z_$][\w$]*$/.test(recv)) type = inferType(v, recv, k);
    const tbl = type && TYPE_DOC[k] && AC_DOC[TYPE_DOC[k][type]];
    if (tbl) return docItems(tbl, "m");
    // unknown: the common methods and every .name this file already uses
    const out = [];
    if (k === "py") for (const t of ["pystr", "pylist", "pydict"]) out.push(...docItems(AC_DOC[t], "m").map((i) => Object.assign(i, { weight: -2 })));
    else if (k === "js" || k === "ts") for (const t of ["jsstr", "jsarr", "jsmap"]) out.push(...docItems(AC_DOC[t], "m").map((i) => Object.assign(i, { weight: -2 })));
    const seen = new Set(out.map((o) => o.label)); let m; const re = /\.([A-Za-z_$][\w$]*)/g;
    while ((m = re.exec(v))) if (!seen.has(m[1]) && m[1] !== ctx.prefix) { seen.add(m[1]); out.push({ label: m[1], kind: "v", doc: "used in this file", sig: "", weight: 2 }); }
    return out;
  }


  /* ---------- Phase 10: smart completion, signature help and hover docs ----------
     Python: Jedi, inside the Python worker (loaded on the first Python edit, never at start-up).
     JavaScript / TypeScript: the TypeScript language service in its own worker (vendor/typescript/, loaded on the first edit).
     Everything else: the basic suggestions below (keywords, snippets, words from your tabs). Hover shows nothing there instead of a guess.
     Requests never block typing: one at a time per engine, the newest replaces an older one that is still waiting, and answers for text that has changed since are dropped. */
  const IDE = (() => {
    const JEDI_BASE = location.origin + "/vendor/jedi/", TS_BASE = location.origin + "/vendor/typescript/";
    const st = { jedi: "idle", jediWhy: "", ts: "idle", tsWhy: "" };   // idle | loading | ready | failed
    let nextId = 1, tsWorker = null, jediTouched = false;
    const waits = new Map();
    const mkQueue = (run) => {
      const q = { busy: false, next: {} }, ORDER = ["load", "complete", "sig", "hover", "detail", "diag"];
      const pump = () => {
        if (q.busy) return;
        const op = ORDER.find((o) => q.next[o]);
        if (!op) return;
        const r = q.next[op]; q.next[op] = null; q.busy = true;
        run(r).then((v) => r.res(v), () => r.res(null)).then(() => { q.busy = false; pump(); });
      };
      return { add(r) { return new Promise((res) => { r.res = res; if (q.next[r.op]) q.next[r.op].res(null); q.next[r.op] = r; pump(); }); } };   // an older waiting request of the same kind is cancelled (answers null)
    };
    // ---- Python: Jedi lives in its OWN background Python (same worker code as the runner, a separate instance that is never given a program).
    // Measured: Jedi sharing the runner's worker delayed a Run pressed in the first ~4 s after the first edit by ~4.4 s. A separate instance never touches Run,
    // and answers even while a program is running. It costs memory (one more Pyodide) only while "Python smart completion" is on, and is stopped when it is turned off.
    let ide = null;
    function pyIdeStart() {
      if (ide) return ide;
      if (!crossOriginIsolated) { st.jedi = "failed"; st.jediWhy = "this page is not cross-origin isolated"; refresh(); return null; }
      const sab = new SharedArrayBuffer(8 + 65536), gsab = new SharedArrayBuffer(16 + 256);
      const o = { state: "loading", worker: null, ready: null };
      o.ready = new Promise((res) => { o.up = res; });
      o.worker = new Worker(URL.createObjectURL(new Blob([workerSource("py")], { type: "text/javascript" })));
      o.worker.onmessage = (ev) => {
        const m = ev.data;
        if (m.type === "ready") { o.state = "ready"; o.up(true); }
        else if (m.type === "fail") { o.state = "fail"; o.why = String(m.text || "Python did not start").split("\n")[0].slice(0, 160); o.up(false); }
        else if (m.type === "ide") onWorker(m);
      };
      o.worker.onerror = (ev) => { o.state = "fail"; o.why = String((ev && ev.message) || "worker error"); o.up(false); };
      o.worker.postMessage({ type: "init", sab, gsab });
      ide = o;
      return o;
    }
    const pyQ = mkQueue((r) => new Promise((res) => {
      const o = pyIdeStart();
      if (!o) { res(null); return; }
      if (st.jedi === "idle") { st.jedi = "loading"; refresh(); }
      let iv = 0, to = 0, id = 0;
      const done = (m) => { clearInterval(iv); clearTimeout(to); if (id) waits.delete(id); res(m); };
      to = setTimeout(() => done(null), r.op === "load" ? 120000 : 10000);       // the clock includes starting the background Python the first time
      iv = setInterval(() => { if (ide !== o) done(null); }, 300);                 // switched off meanwhile
      o.ready.then((ok) => {
        if (ide !== o) { done(null); return; }
        if (!ok) { st.jedi = "failed"; st.jediWhy = o.why || "Python did not start"; refresh(); done(null); return; }
        id = nextId++;
        waits.set(id, { res: done });
        o.worker.postMessage({ type: "ide", id, op: r.op, code: r.code, line: r.line, col: r.col, word: r.word || "", base: JEDI_BASE });
      });
    }).then((m) => {
      if (!m) return null;
      if (m.error) { st.jedi = "failed"; st.jediWhy = m.error; refresh(); return null; }
      if (st.jedi !== "ready") { st.jedi = "ready"; st.jediWhy = ""; refresh(); }
      return m;
    }));
    function onWorker(m) {
      const e = waits.get(m.id);
      if (e) e.res(m);
    }
    function pyStop() { if (ide) { try { ide.worker.terminate(); } catch (e) {} ide = null; } }
    // ---- TypeScript: its own worker
    function tsStart() {
      if (tsWorker) return tsWorker;
      try { tsWorker = new Worker(URL.createObjectURL(new Blob([$("w-tsls").textContent], { type: "text/javascript" }))); }
      catch (e) { st.ts = "failed"; st.tsWhy = String((e && e.message) || e); refresh(); return null; }
      tsWorker.onmessage = (ev) => { const m = ev.data, e = waits.get(m.id); if (e) { waits.delete(m.id); e.res(m); } };
      tsWorker.onerror = (ev) => { st.ts = "failed"; st.tsWhy = String((ev && ev.message) || "worker error"); refresh(); };
      return tsWorker;
    }
    const tsQ = mkQueue((r) => new Promise((res) => {
      const w = tsStart();
      if (!w) { res(null); return; }
      if (st.ts === "idle") { st.ts = "loading"; refresh(); }
      const id = nextId++;
      const to = setTimeout(() => { waits.delete(id); res(null); }, r.msg.op === "load" ? 60000 : 10000);
      waits.set(id, { res: (m) => { clearTimeout(to); res(m); } });
      w.postMessage(Object.assign({ id, base: TS_BASE }, r.msg));
    }).then((m) => {
      if (!m) return null;
      if (m.error) { if (st.ts !== "ready") { st.ts = "failed"; st.tsWhy = m.error; refresh(); } return null; }   // a failed request after loading is only that request
      if (st.ts !== "ready") { st.ts = "ready"; st.tsWhy = ""; refresh(); }
      return m;
    }));
    const tsReq = (op, k, extra) => tsQ.add({ op, msg: Object.assign({ op, ext: k, code: codeEl.value }, extra) });

    // ---- which engine for this tab?
    function engine(k) {
      if (k === "py") return settings.pySmart && st.jedi !== "failed" ? "jedi" : "basic";
      if (k === "js" || k === "ts") return st.ts !== "failed" ? "typescript" : "basic";
      return "basic";
    }
    const ready = (k) => (k === "py" ? st.jedi === "ready" : st.ts === "ready");
    function refresh() {
      const el = $("smartEl");
      if (!el || !files[active]) return;
      const k = curKey(), e = engine(k);
      el.textContent = e === "jedi" ? t("complete.jedi", "Smart completion: Jedi") : e === "typescript" ? t("complete.ts", "Smart completion: TypeScript") : t("ui.smart_completion_basic", "Smart completion: basic");
      let why;
      if (k === "py") why = !settings.pySmart ? "Python smart completion is off (Settings). Basic suggestions: keywords, snippets and words from your tabs. Hover docs are off."
        : st.jedi === "failed" ? "Jedi could not load (" + st.jediWhy + "). Basic suggestions. Turn the setting off and on to try again."
        : st.jedi === "ready" ? "Jedi, in its own background Python: running programs are never slowed down by it."
        : "Jedi loads when you first edit Python (about 5 MB, saved for offline use) in its own background Python. Basic suggestions until it is ready.";
      else if (k === "js" || k === "ts") why = st.ts === "failed" ? "The TypeScript service could not load (" + st.tsWhy + "). Basic suggestions."
        : st.ts === "ready" ? "TypeScript language service (suggestions, hover types, signature help" + (k === "ts" ? ", error underlines)." : ", and underlines for a few sure mistakes).")
        : "The TypeScript service loads when you first edit JavaScript or TypeScript, and is then saved for offline use. Basic suggestions until it is ready.";
      else why = "No smart engine for this language: keywords, snippets and words from your tabs. Hover docs are off here.";
      el.title = why;
    }
    const lc = (v, pos) => { const b = v.slice(0, pos); return { line: b.split("\n").length, col: pos - (b.lastIndexOf("\n") + 1) }; };
    const JK = { module: "M", class: "c", function: "f", property: "p", variable: "v", keyword: "k", file: "M" };
    const TCALL = new Set(["function", "local function", "method", "construct"]);
    const eligible = (ctx) => {
      if (ctx.k !== curKey()) return false;
      const e = engine(ctx.k);
      if (e === "jedi") return ctx.mode === "word" || ctx.mode === "member" || ctx.mode === "import" || ctx.mode === "fromimport";
      if (e === "typescript") return ctx.mode === "word" || ctx.mode === "member";
      return false;
    };
    function complete(ctx, force) {
      const e = engine(ctx.k);
      if (e === "jedi") {
        const { line, col } = lc(ctx.v, ctx.pos);
        return pyQ.add({ op: "complete", code: ctx.v, line, col }).then((m) => m && m.data ? m.data.map((d) => ({ label: d[0], kind: JK[d[1]] || "v", sig: d[2] || "", doc: d[1] === "keyword" ? "keyword" : "", call: d[1] === "function" || d[1] === "class", smart: true, weight: 30 })) : null);
      }
      if (e === "typescript") {
        return tsQ.add({ op: "complete", msg: { op: "complete", ext: ctx.k, code: ctx.v, pos: ctx.pos, prefix: ctx.prefix, force: !!force } }).then((m) => m && m.items ? m.items.map((d) => ({ label: d.n, kind: d.k, sig: "", doc: d.kind, call: TCALL.has(d.kind), ts: true, rawKind: d.kind, smart: true, weight: Math.max(0, 20 - (parseInt(d.s, 10) || 20)) + 20 })) : null);
      }
      return Promise.resolve(null);
    }
    function detail(it, a) {                    // the type and docs of a TypeScript item, asked when it is highlighted
      return tsQ.add({ op: "detail", msg: { op: "detail", ext: a.k, code: a.v, pos: a.pos, item: it.label } }).then((m) => (m && !m.error ? m : null));
    }
    function diag(v, k) { return tsQ.add({ op: "diag", msg: { op: "diag", ext: k, code: v } }).then((m) => (m && m.problems ? m.problems : null)); }
    // The first Python edit loads Jedi in the background (nothing is downloaded before that, and not at all when the setting is off).
    function touch() {
      if (curKey() === "py" && settings.pySmart && st.jedi === "idle" && !jediTouched) { jediTouched = true; pyQ.add({ op: "load" }).then(() => { if (st.jedi === "idle") jediTouched = false; }); }
      else if ((curKey() === "js" || curKey() === "ts") && st.ts === "idle") tsQ.add({ op: "load", msg: { op: "load" } });
    }
    function pyToggle(on) {
      if (!on) { try { caches.delete("cronoff-jedi-v1"); } catch (e) {} pyStop(); st.jedi = "idle"; st.jediWhy = ""; jediTouched = false; hideAll(); }
      else if (st.jedi === "failed") { st.jedi = "idle"; st.jediWhy = ""; jediTouched = false; }
      refresh();
    }
    // ---- one request for hover or signature help
    function ask(op, k, v, pos, word) {
      const e = engine(k);
      if (e === "jedi") {
        if (st.jedi !== "ready" && op === "hover") return Promise.resolve(null);
        const { line, col } = lc(v, pos);
        return pyQ.add({ op, code: v, line, col, word }).then((m) => (m && m.data ? m.data : null));
      }
      if (e === "typescript") return tsQ.add({ op, msg: { op, ext: k, code: v, pos } }).then((m) => (m && !m.none && !m.error ? m : null));
      return Promise.resolve(null);
    }

    // ---- the two tooltips: signature help (above the line) and hover docs (under the word)
    const mkTip = (id, role) => { const d = document.createElement("div"); d.className = "ideTip"; d.id = id; d.hidden = true; d.setAttribute("role", role); d.innerHTML = '<div class="ideHead"></div><div class="ideDoc" hidden></div>'; document.body.appendChild(d); return d; };
    const sigTip = mkTip("ideSig", "status"), hovTip = mkTip("ideHover", "tooltip");
    const fill = (tip, head, doc, hi) => {
      const h = tip.querySelector(".ideHead"), d = tip.querySelector(".ideDoc");
      h.textContent = "";
      if (hi && hi.at >= 0) { h.append(head.slice(0, hi.at)); const b = document.createElement("b"); b.textContent = head.slice(hi.at, hi.at + hi.len); h.append(b, head.slice(hi.at + hi.len)); }
      else h.textContent = head;
      d.textContent = doc || ""; d.hidden = !doc;
    };
    const place = (tip, x, y, above) => {
      tip.hidden = false; tip.style.left = "0px"; tip.style.top = "0px";
      const w = tip.offsetWidth, h = tip.offsetHeight;
      let px = Math.max(6, Math.min(x, window.innerWidth - w - 6)), py = above ? y - h - 4 : y + 4;
      if (py < 6) py = above ? y + 28 : 6;
      if (py + h > window.innerHeight - 6) py = Math.max(6, y - h - 24);
      tip.style.left = Math.round(px) + "px"; tip.style.top = Math.round(py) + "px";
    };
    const hideSig = () => { sigTip.hidden = true; sigSeq++; };
    const hideHover = () => { hovTip.hidden = true; hov = null; hovSeq++; clearTimeout(hovT); };
    const hideAll = () => { hideSig(); hideHover(); };
    let sigSeq = 0, hovSeq = 0, hov = null, hovT = 0, sigT = 0;

    // signature help: after ( and , and while the call is open
    function sigNow() {
      const k = curKey(), my = ++sigSeq;
      if (engine(k) === "basic" || (k === "py" && st.jedi !== "ready") || (k !== "py" && st.ts !== "ready")) { sigTip.hidden = true; return; }
      const v = codeEl.value, pos = codeEl.selectionStart;
      if (codeEl.selectionEnd !== pos) { sigTip.hidden = true; return; }
      ask("sig", k, v, pos).then((r) => {
        if (my !== sigSeq || v !== codeEl.value || pos !== codeEl.selectionStart) return;      // text changed since: stale
        if (!r || !r.label) { sigTip.hidden = true; return; }
        let at = -1, len = 0;
        if (r.params && r.index >= 0 && r.index < r.params.length) { let from = 0; for (let i = 0; i < r.index; i++) { const j = r.label.indexOf(r.params[i], from); if (j >= 0) from = j + r.params[i].length; } at = r.label.indexOf(r.params[r.index], from); len = r.params[r.index].length; }
        fill(sigTip, r.label, r.doc ? r.doc.split("\n\n")[0].slice(0, 300) : "", { at, len });
        const c = codeEl.coordsAtCaret();
        place(sigTip, c.left, c.top, true);
      });
    }
    function onInput(e) {
      if (e && e.inputType && e.inputType.startsWith("insert")) touch();
      hideHover();
      const open = !sigTip.hidden, ch = (e && e.data) || "";
      if (ch.indexOf("(") >= 0 || ch.indexOf(",") >= 0 || open) { clearTimeout(sigT); sigT = setTimeout(sigNow, 30); }
    }

    // hover: 400 ms after the pointer rests on a word; on a phone a long press
    const WORD = /[A-Za-z_$][\w$]*/g;
    function wordAt(v, pos) {
      let m; WORD.lastIndex = 0;
      const ls = v.lastIndexOf("\n", pos - 1) + 1, le = v.indexOf("\n", pos), line = v.slice(ls, le < 0 ? v.length : le);
      while ((m = WORD.exec(line))) { const a = ls + m.index, b = a + m[0].length; if (pos >= a && pos <= b && pos < b + 0) return { from: a, to: b, text: m[0] }; if (m.index > pos - ls) break; }
      return null;
    }
    function hoverAt(x, y, instant) {
      const k = curKey(), e = engine(k);
      if (e === "basic" || !codeEl.dom || (k === "py" && st.jedi !== "ready") || (k !== "py" && st.ts !== "ready")) { hideHover(); return; }
      const pos = codeEl.posAt(x, y);
      if (pos < 0) { hideHover(); return; }
      const v = codeEl.value, w = wordAt(v, pos);
      if (!w) { hideHover(); return; }
      const a = codeEl.coordsOf(w.from), b = codeEl.coordsOf(w.to);                       // the pointer must really be on the word, not in the empty space after it
      if (!a || !b || x < a.left - 2 || x > b.left + 2 || y < a.top - 2 || y > a.bottom + 2) { hideHover(); return; }
      if (hov && hov.from === w.from && hov.to === w.to && !hovTip.hidden) return;        // already showing it
      const my = ++hovSeq;
      hov = { from: w.from, to: w.to };
      const go = () => {
        ask("hover", k, v, Math.min(w.to, w.from + Math.max(0, Math.floor(w.text.length / 2))), w.text).then((r) => {
          if (my !== hovSeq || v !== codeEl.value) return;
          if (!r || !(r.sig || r.doc)) { hovTip.hidden = true; return; }
          fill(hovTip, r.sig || w.text, r.doc || "");
          place(hovTip, a.left, a.bottom, false);
        });
      };
      clearTimeout(hovT);
      if (instant) go(); else hovT = setTimeout(go, 400);
    }
    function wire() {
      const d = codeEl.dom;
      if (!d) return;
      let lastX = -1, lastY = -1, touchAt = 0;                                      // touchAt: the browser sends pretend mouse events after a touch; they must not close a long-press tooltip
      d.addEventListener("mousemove", (e) => {
        if (e.buttons || e.pointerType === "touch" || Date.now() - touchAt < 1000) return;
        if (Math.abs(e.clientX - lastX) < 2 && Math.abs(e.clientY - lastY) < 2) return;
        lastX = e.clientX; lastY = e.clientY;
        if (!hovTip.hidden && hov) { const a = codeEl.coordsOf(hov.from), b = codeEl.coordsOf(hov.to); if (a && b && e.clientX >= a.left - 2 && e.clientX <= b.left + 2 && e.clientY >= a.top - 2 && e.clientY <= a.bottom + 2) return; }
        hideHover(); hoverAt(e.clientX, e.clientY, false);
      });
      d.addEventListener("mouseleave", () => { lastX = lastY = -1; clearTimeout(hovT); hovT = setTimeout(() => { if (!hovTip.matches(":hover")) hideHover(); }, 250); });
      hovTip.addEventListener("mouseleave", () => hideHover());
      d.addEventListener("scroll", hideHover, true);
      d.addEventListener("mousedown", () => { if (Date.now() - touchAt >= 1000) hideHover(); });
      // phone: long press
      let lp = 0, sx = 0, sy = 0;
      d.addEventListener("touchstart", (e) => {
        if (e.touches.length !== 1) { clearTimeout(lp); return; }
        touchAt = Date.now(); sx = e.touches[0].clientX; sy = e.touches[0].clientY; hideHover();
        clearTimeout(lp); lp = setTimeout(() => hoverAt(sx, sy, true), 500);
      }, { passive: true });
      d.addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t && (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10)) clearTimeout(lp); }, { passive: true });
      for (const n of ["touchend", "touchcancel"]) d.addEventListener(n, () => { touchAt = Date.now(); clearTimeout(lp); }, { passive: true });
      document.addEventListener("touchstart", (e) => { if (!hovTip.hidden && !hovTip.contains(e.target) && !d.contains(e.target)) hideHover(); }, { passive: true });
    }
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!sigTip.hidden) hideSig(); if (!hovTip.hidden) hideHover(); } else if (!hovTip.hidden && !e.ctrlKey && !e.metaKey && e.key.length === 1) hideHover(); }, true);
    document.addEventListener("selectionchange", () => { if (!sigTip.hidden && codeEl.hasFocus) { clearTimeout(sigT); sigT = setTimeout(sigNow, 120); } });
    codeEl.addEventListener("blur", hideAll);
    window.addEventListener("resize", hideAll);
    wire();
    const api = { st, engine, ready, refresh, eligible, complete, detail, diag, touch, pyToggle, onInput, onWorker, hideAll, hoverAt };
    window.CronoffIde = api;
    return api;
  })();
  IDE.refresh();

  // ---- the popup ----
  function caretPoint() {
    const c = codeEl.coordsAtCaret(), lh = parseFloat(getComputedStyle(codeEl.el).lineHeight) || 23;
    return { x: c.left, y: c.top, h: c.bottom - c.top || lh };
  }
  function acPlace() {
    if (!ac) return;
    const p = caretPoint(), w = acEl.offsetWidth, h = acEl.offsetHeight;
    let x = p.x - (ac.prefix ? 0 : 0), y = p.y + p.h + 2;
    x = Math.max(6, Math.min(x, window.innerWidth - w - 6));
    if (y + h > window.innerHeight - 6) y = Math.max(6, p.y - h - 2);
    acEl.style.left = Math.round(x) + "px"; acEl.style.top = Math.round(y) + "px";
  }
  function acPaint() {
    acList.textContent = "";
    ac.items.forEach((it, i) => {
      const li = document.createElement("li");
      li.id = "ac-" + i; li.setAttribute("role", "option"); li.setAttribute("aria-selected", String(i === ac.sel));
      if (i === ac.sel) li.className = "sel";
      const ic = document.createElement("span"); ic.className = "ic k-" + it.kind; ic.textContent = it.kind === "M" ? "M" : it.kind === "s" ? "\u2026" : it.kind; ic.title = KIND[it.kind] || "";
      const lab = document.createElement("span"); lab.className = "lab";
      const m = new Set(it.match || []);
      for (let j = 0; j < it.label.length; j++) { if (m.has(j)) { const b = document.createElement("b"); b.textContent = it.label[j]; lab.appendChild(b); } else lab.appendChild(document.createTextNode(it.label[j])); }
      li.append(ic, lab);
      if (it.call && !it.snippet) { const d = document.createElement("span"); d.className = "det"; d.textContent = it.empty ? "()" : "(\u2026)"; li.appendChild(d); }
      li.addEventListener("mousedown", (e) => { e.preventDefault(); ac.sel = i; acAccept(it); });
      li.addEventListener("mousemove", () => { if (ac.sel !== i) { ac.sel = i; acMark(); } });
      acList.appendChild(li);
    });
    acMark();
  }
  function acMark() {
    const lis = acList.children;
    for (let i = 0; i < lis.length; i++) { const on = i === ac.sel; lis[i].className = on ? "sel" : ""; lis[i].setAttribute("aria-selected", String(on)); }
    const it = ac.items[ac.sel], li = lis[ac.sel];
    if (li) li.scrollIntoView({ block: "nearest" });
    codeEl.setAttribute("aria-activedescendant", "ac-" + ac.sel);
    paintDoc(it);
    if (it && it.ts && !it.detailed && ac) {      // Phase 10: TypeScript gives the type and docs of the highlighted item
      it.detailed = true;
      const a = ac;
      IDE.detail(it, a).then((d) => { if (d && ac === a && a.items[a.sel] === it) { it.sig = d.sig; it.doc = d.doc; paintDoc(it); } });
    }
  }
  function paintDoc(it) {
    acDocEl.textContent = it ? (it.sig ? it.sig + (it.doc ? "  \u2014  " + it.doc : "") : it.doc || KIND[it.kind] || "") : "";
    acDocEl.style.display = acDocEl.textContent ? "block" : "none";
  }
  let acTok = 0;                                   // Phase 10: an answer from the smart engine only counts while this is the newest request
  function acHide() {
    if (!ac) return;
    ac = null; acEl.hidden = true; acList.textContent = "";
    codeEl.removeAttribute("aria-activedescendant"); codeEl.setAttribute("aria-expanded", "false");
  }
  function acClose() { acTok++; acHide(); }       // closing also cancels a smart answer that is still on its way
  function acOpen(force) {
    if (!force && !settings.suggest) { acClose(); return; }
    const ctx = acContext(force);
    if (!ctx) { acClose(); return; }
    const tok = ++acTok;
    if (IDE.eligible(ctx)) {
      const wait = ctx.mode === "member" && IDE.ready(ctx.k);       // engine is warm: the answer takes about 50 ms, so no flash of guesses first
      IDE.complete(ctx, force).then((sm) => {
        if (tok !== acTok || codeEl.value !== ctx.v || codeEl.selectionStart !== ctx.pos) return;   // typed on or closed meanwhile: stale
        if (sm) acShow(ctx, acBuild(ctx, sm), force);
        else if (wait) acShow(ctx, acBuild(ctx), force);          // engine busy or unavailable: the basic list
      });
      if (wait) return;
    }
    acShow(ctx, acBuild(ctx), force);
  }
  function acShow(ctx, items, force) {
    if (!items.length || (!force && items.length === 1 && items[0].label === ctx.prefix && ctx.mode === "word" && !items[0].snippet)) { acHide(); return; }
    const keep = ac && ac.items[ac.sel] ? ac.items[ac.sel].label : null;
    ac = { ...ctx, items, sel: 0, touched: ac ? ac.touched : false, caret: ctx.pos };
    if (ac.touched && keep) { const i = items.findIndex((x) => x.label === keep); if (i >= 0) ac.sel = i; }
    acEl.hidden = false; codeEl.setAttribute("aria-expanded", "true");
    acPaint(); acPlace();
  }

  // ---- putting a choice into the text ----
  function put(from, to, ins, caret) {
    const v = codeEl.value, text = v.slice(0, from) + ins + v.slice(to), c = caret == null ? from + ins.length : caret;
    applyEdit({ edit: { from, to, ins }, text, selection: [c, c], ours: EDIT.shiftOursByDiff(v, text, ours, from + ins.length) });
  }
  function typeKey(ch) {          // type a character the way the keyboard would (auto-closes brackets)
    const lk = langOf(files[active].name), L = lk && LANGS[lk];
    const res = EDIT.handle(codeEl.value, [codeEl.selectionStart, codeEl.selectionEnd], { key: ch, shift: false }, settings, ours, L ? { key: lk, token: L.token } : null);
    if (res) { applyEdit(res); return true; }
    return false;
  }
  function acAccept(it) {
    const a = ac; acClose();
    if (!a || !it) return;
    acFreq[it.label] = (acFreq[it.label] || 0) + 1;
    const keys = Object.keys(acFreq);
    if (keys.length > 300) for (const kk of keys.sort((x, y) => acFreq[x] - acFreq[y]).slice(0, 100)) delete acFreq[kk];
    try { localStorage.setItem("cronoff-ac-freq", JSON.stringify(acFreq)); } catch {}
    const caret = codeEl.selectionStart;
    if (it.snippet) { snipInsert(a.from, caret, it.snippet); return; }
    const ins = it.insert || it.label;
    if (lineLenAfter(ins.length - (caret - a.from)) > maxCols()) return;
    put(a.from, caret, ins, a.from + ins.length - (it.back || 0));
    if (a.mode === "closetag") dropExtraClose(ins.replace(/>$/, ""));
    if (it.call && a.mode !== "import" && a.mode !== "fromimport") {
      const next = codeEl.value[codeEl.selectionStart];
      if (next !== "(") {
        if (!typeKey("(")) put(codeEl.selectionStart, codeEl.selectionStart, "()", codeEl.selectionStart + 1);
        if (it.empty) { if (!typeKey(")")) codeEl.setSelectionRange(codeEl.selectionStart + 1, codeEl.selectionStart + 1); }
      }
    }
    if (a.mode === "closetag") codeEl.focus();
  }

  // ---- snippets: fill in a place, Tab for the next one ----
  function snipInsert(from, to, tpl) {
    const v = codeEl.value, ls = v.lastIndexOf("\n", from - 1) + 1, indent = /^[ \t]*/.exec(v.slice(ls, from))[0];
    let text = "", stops = [], i = 0;
    while (i < tpl.length) {
      const m = /^\$(?:\{(\d+)(?::([^}]*))?\}|(\d))/.exec(tpl.slice(i));
      if (m) {
        const n = +(m[1] != null ? m[1] : m[3]), def = m[2] || "";
        stops.push({ n, s: text.length, e: text.length + def.length }); text += def; i += m[0].length;
      } else { const c = tpl[i++]; text += c === "\n" ? "\n" + indent : c; }
    }
    stops.sort((a, b) => (a.n === 0 ? 99 : a.n) - (b.n === 0 ? 99 : b.n));
    if (!stops.length || stops[stops.length - 1].n !== 0) stops.push({ n: 0, s: text.length, e: text.length });
    put(from, to, text, from + stops[0].s);
    snip = { id: tid(), stops: stops.map((s) => ({ n: s.n, s: from + s.s, e: from + s.e })), i: 0, len: codeEl.value.length };
    codeEl.setSelectionRange(snip.stops[0].s, snip.stops[0].e);
    if (snip.stops.length === 1) snip = null;
  }
  function snipMove(dir) {
    if (!snip || snip.id !== tid()) { snip = null; return; }
    const j = snip.i + dir;
    if (j < 0) return;
    if (j >= snip.stops.length) { snip = null; return; }
    snip.i = j;
    const s = snip.stops[j];
    codeEl.setSelectionRange(s.s, s.e);
    if (j === snip.stops.length - 1) snip = null;      // the last one is where the cursor ends up
  }
  function snipInput() {
    if (!snip) return;
    if (snip.id !== tid()) { snip = null; return; }
    const delta = codeEl.value.length - snip.len, cur = snip.stops[snip.i], caret = codeEl.selectionStart;
    if (caret < cur.s || caret > cur.e + delta) { snip = null; return; }
    const oldEnd = cur.e;
    cur.e += delta;
    for (let j = 0; j < snip.stops.length; j++) if (j !== snip.i && snip.stops[j].s >= oldEnd) { snip.stops[j].s += delta; snip.stops[j].e += delta; }
    snip.len = codeEl.value.length;
  }

  // ---- keys and typing ----
  // "</name>" was just typed or completed in front of the same closing tag that auto-close added: keep only one.
  function dropExtraClose(name) {
    const v = codeEl.value, pos = codeEl.selectionStart, close = "</" + name + ">";
    if (!settings.autoClose || !v.startsWith(close, pos)) return;
    const opens = (v.match(new RegExp("<" + name + "(?=[\\s/>])[^<>]*(?<!/)>", "gi")) || []).length;
    const closes = (v.match(new RegExp("</" + name + "\\s*>", "gi")) || []).length;
    if (closes > opens) put(pos, pos + close.length, "", pos);
  }
  const htmlHere = () => langOf(files[active].name) === "html" && htmlContext(codeEl.value, codeEl.selectionStart) === "html";
  codeEl.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    const mod = e.ctrlKey || e.metaKey;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if ((e.ctrlKey && e.key === " ") || (e.altKey && e.key === "/")) { eat(); acOpen(true); return; }
    // HTML: typing > after an opening tag adds the closing tag; Enter between them opens a block
    if (!mod && !e.altKey && htmlHere() && codeEl.selectionStart === codeEl.selectionEnd) {
      const pos = codeEl.selectionStart, v = codeEl.value;
      if (e.key === ">") {
        const seg = v.slice(Math.max(0, v.lastIndexOf("<", pos - 1)), pos), m = /^<([A-Za-z][\w-]*)(?:\s[^<>]*)?$/.exec(seg);
        if (m && (seg.match(/"/g) || []).length % 2 === 0 && !seg.endsWith("/") && !HTML_VOID.has(m[1].toLowerCase()) && settings.autoClose) {
          eat(); acClose();
          if (!v.slice(pos).startsWith("</" + m[1] + ">")) put(pos, pos, "></" + m[1] + ">", pos + 1); else put(pos, pos, ">", pos + 1);
          return;
        }
        const end = /^<\/([A-Za-z][\w-]*)$/.exec(seg);
        if (end && settings.autoClose && v.startsWith("</" + end[1] + ">", pos)) {
          eat(); acClose();
          put(pos, pos, ">", pos + 1); dropExtraClose(end[1]);
          return;
        }
      } else if (e.key === "Enter" && settings.autoIndent && !ac) {
        const before = v.slice(0, pos), m = /<([A-Za-z][\w-]*)[^<>]*>$/.exec(before);
        if (m && v.slice(pos).startsWith("</" + m[1] + ">")) {
          eat();
          const indent = /^[ \t]*/.exec(v.slice(v.lastIndexOf("\n", pos - 1) + 1, pos))[0];
          put(pos, pos, "\n" + indent + "    \n" + indent, pos + 1 + indent.length + 4);
          return;
        }
      }
    }
    if (snip && !ac) {
      if (e.key === "Tab") { eat(); snipMove(e.shiftKey ? -1 : 1); return; }
      if (e.key === "Escape") { snip = null; return; }
    }
    if (!ac) return;
    const n = ac.items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { eat(); ac.sel = (ac.sel + (e.key === "ArrowDown" ? 1 : -1) + n) % n; ac.touched = true; acMark(); }
    else if (e.key === "PageDown" || e.key === "PageUp") { eat(); ac.sel = Math.max(0, Math.min(n - 1, ac.sel + (e.key === "PageDown" ? 6 : -6))); ac.touched = true; acMark(); }
    else if (e.key === "Tab" && !e.shiftKey && !mod) { eat(); acAccept(ac.items[ac.sel]); }
    else if (e.key === "Enter" && !mod && !e.shiftKey) { if (ac.touched) { eat(); acAccept(ac.items[ac.sel]); } else acClose(); }
    else if (e.key === "Escape") { eat(); acClose(); }
    else if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) acClose();
  }, true);
  codeEl.addEventListener("input", (e) => {
    if (engineBusy) return;
    if (snip) snipInput();
    const t = e.inputType || "";
    if (t === "insertText" && e.data) acOpen(false);
    else if (t.startsWith("delete") && ac) acOpen(false);
    else acClose();
    IDE.onInput(e);   // Phase 10: loads the engine on the first edit, signature help after ( and ,
  });
  codeEl.addEventListener("blur", () => { acClose(); });
  codeEl.addEventListener("scroll", () => { if (ac) acPlace(); });
  window.addEventListener("resize", () => acClose());
  document.addEventListener("selectionchange", () => { if (ac && codeEl.hasFocus && (codeEl.selectionStart !== ac.caret || codeEl.selectionEnd !== ac.caret)) acClose(); });

  /* ---------- auto-correct: typos in code words and in plain words ---------- */
  // When you finish a word (space, Enter, a bracket, a comma ...) and it is a typo we are SURE about, it is fixed on the spot.
  // Code words (print, return, function, import ...) are fixed in code; ordinary words (teh -> the) in comments, strings and HTML text.
  // Never touched: your own names (a word that appears anywhere else in your tabs), short words, anything we are unsure about.
  // Backspace straight after a correction puts back what you typed (and that word is left alone from then on). Ctrl+Z works too.
  const ENGLISH = Object.create(null), CONTRACT = Object.create(null);
  `teh the|adn and|taht that|thier their|theyre they're|recieve receive|recieved received|reciever receiver|seperate separate|seperated separated|definately definitely|definitly definitely|defintely definitely|occured occurred|occuring occurring|occurence occurrence|untill until|wich which|becuase because|becasue because|beacuse because|beleive believe|belive believe|freind friend|freinds friends|wierd weird|acheive achieve|accomodate accommodate|adress address|adresses addresses|begining beginning|calender calendar|comming coming|concious conscious|enviroment environment|existance existence|foriegn foreign|goverment government|grammer grammar|happend happened|immediatly immediately|independant independent|knowlege knowledge|maintainance maintenance|neccessary necessary|necesary necessary|noticable noticeable|occassion occasion|persistant persistent|posession possession|prefered preferred|publically publicly|realy really|refering referring|relevent relevant|succesful successful|succesfully successfully|sucess success|suprise surprise|tommorow tomorrow|tommorrow tomorrow|tounge tongue|truely truly|wether whether|wiht with|woudl would|shoudl should|coudl could|alot a lot|aswell as well|abotu about|agian again|alway always|amoung among|anwser answer|arguement argument|arguements arguments|beggining beginning|bianry binary|calcualte calculate|calcuate calculate|catagory category|charcter character|charcters characters|colum column|comit commit|compatable compatible|compleat complete|completly completely|conection connection|convinient convenient|curent current|currenty currently|dependancy dependency|dependancies dependencies|diffrent different|differnt different|doesnt doesn't|elemnt element|elemnts elements|embeded embedded|equal2 equal|exampel example|exmaple example|excpetion exception|exeption exception|fucntion function|fucntions functions|funtion function|funciton function|fuction function|inital initial|intial initial|initalize initialize|intialize initialize|insted instead|instance2 instance|libary library|libraray library|lenght length|loction location|mesage message|mesages messages|mispell misspell|numbr number|nubmer number|numeber number|occurance occurrence|paramter parameter|paramters parameters|parametr parameter|perfomance performance|peformance performance|posible possible|possable possible|proccess process|proces process|programing programming|programm program|recomend recommend|reccomend recommend|refrence reference|refernce reference|reponse response|reqest request|requried required|retrun return|retrive retrieve|retreive retrieve|runing running|sentance sentence|sepcific specific|specifc specific|stirng string|strign string|syntax2 syntax|teh the|thsi this|tihs this|tpye type|tyep type|ususally usually|usefull useful|useable usable|varable variable|varible variable|vairable variable|wirte write|writen written|yeild yield`.split("|").forEach((p) => { const [a, b] = [p.slice(0, p.indexOf(" ")), p.slice(p.indexOf(" ") + 1)]; if (a && b && !a.endsWith("2")) ENGLISH[a] = b; });
  `dont don't|didnt didn't|isnt isn't|wasnt wasn't|couldnt couldn't|shouldnt shouldn't|wouldnt wouldn't|havent haven't|hasnt hasn't|arent aren't|werent weren't|cannot2 cannot`.split("|").forEach((p) => { const i = p.indexOf(" "); if (!p.slice(0, i).endsWith("2")) CONTRACT[p.slice(0, i)] = p.slice(i + 1); });
  delete ENGLISH.doesnt; CONTRACT.doesnt = "doesn't"; CONTRACT.theyre = "they're";    // contractions only in comments and HTML text (an apostrophe would break a string)
  delete ENGLISH.theyre;

  // Typos we can be sure of, made from the words of the language itself: two neighbouring letters swapped (pritn), a doubled letter (printt),
  // a missing letter in long words, or a letter hit by the key next to it (priny, prunt). Any made-up typo that is a REAL English word is thrown away
  // (strong is one key from string, sorter from sorted): REAL_WORDS lists those, found by checking every typo against a full dictionary.
  const REAL_WORDS = new Set("aleft apert apter arise arrah begun birder bream canvass capitalise carte centre cerate charta checker clads claes claws cleat cloze cointer collage collection colog combination commot concert condole consol consols constrain constrictor counted couter covert crare crows cwtch dasher dashes debugged decare deffer degree degreed delegatee deter dimps docile encore endure entires enviro evert extend filtre fixer fixes flood flota foxed fromenties froward groupy hodden hudden implement include included incudes infernal initialisation inned inter interrace later loafs loser lowed march martin medina mesian moduli numbed odder opacify outed outlie outre overrife overrode overrude paire parae pares parial paris patrial permutation pointe pointed positon potion praams prase promisee protecter prunt punctation quite radian randing randon ransom rawest redline redlines reeject reference referenced refract refry relace reminder require requirer requires requite requited resole retore retuning revere revered reverences reveres revers reverse reverser reverses satisfied scand scanned scant sealer setoff shirt shott sighed signee signer singed slide slive sloid snift snort snuffle softed soldi sorter sortes sotted spice spilt sprint spuer stein stings stirp stocky strict strigs strike strong strooke strop strout strung suing supper swaled synchronised synchronize synchronizer synchronizes theow theows throe throes throwe tittle toady trigged tulle ubique undefied under unform unrefined upped uprate valued veery versin visile whole writs wrote".split(" "));
  const KEY_NEAR = { q: "wa", w: "qeasd", e: "wrsdf", r: "etdfg", t: "ryfgh", y: "tughj", u: "yihjk", i: "uojkl", o: "ipkl", p: "ol", a: "qwsz", s: "awedxz", d: "serfcx", f: "drtgvc", g: "ftyhbv", h: "gyujnb", j: "huikmn", k: "jiolm", l: "kop", z: "asx", x: "zsdc", c: "xdfv", v: "cfgb", b: "vghn", n: "bhjm", m: "njk" };
  const fixCache = {};
  function makeFixes(words, shortOnes) {
    const known = new Set(), targets = new Set(), map = new Map(), bad = new Set();
    for (const w of words) if (/^[A-Za-z]+$/.test(w)) { known.add(w.toLowerCase()); if (w.length >= 5) targets.add(w); }
    const add = (typo, w) => { if (typo === w.toLowerCase() || known.has(typo) || REAL_WORDS.has(typo)) return; if (map.has(typo) && map.get(typo) !== w) bad.add(typo); else map.set(typo, w); };
    for (const w of targets) {
      const l = w.toLowerCase();
      for (let i = 0; i < l.length - 1; i++) if (l[i] !== l[i + 1]) add(l.slice(0, i) + l[i + 1] + l[i] + l.slice(i + 2), w);   // pritn
      for (let i = 0; i < l.length; i++) add(l.slice(0, i + 1) + l.slice(i), w);                                                  // printt
      if (l.length >= 7) for (let i = 1; i < l.length; i++) add(l.slice(0, i) + l.slice(i + 1), w);                               // fucntion -> functon
      for (let i = 1; i < l.length; i++) for (const c of KEY_NEAR[l[i]] || "") add(l.slice(0, i) + c + l.slice(i + 1), w);          // priny: the neighbouring key
    }
    for (const t of bad) map.delete(t);
    for (const [t, w] of shortOnes || []) if (known.has(w.toLowerCase()) || [...known].some((x) => x === w)) map.set(t, w);
    return map;
  }
  const SHORT = [["esle", "else"], ["slef", "self"], ["ture", "true"], ["flase", "false"], ["fasle", "false"], ["retun", "return"], ["retrn", "return"], ["reutrn", "return"], ["lenth", "length"], ["lengh", "length"], ["pirnt", "print"], ["prnit", "print"], ["imoprt", "import"], ["improt", "import"]];
  function codeFixes(k) {
    if (fixCache[k]) return fixCache[k];
    const L = LANGS[k] || {}, w = [];
    if (L.kw) w.push(...L.kw);
    if (L.bi) w.push(...L.bi);
    for (const d of AC_DOC[k] || []) w.push(d.label.split(".").pop());
    return (fixCache[k] = makeFixes(w, SHORT));
  }
  function memberFixes(k) {            // after a dot: the methods we know (lenght -> length, appned -> append)
    const key = "m:" + k;
    if (fixCache[key]) return fixCache[key];
    const names = k === "py" ? ["pystr", "pylist", "pydict", "pyset", "pyfile"] : k === "js" || k === "ts" ? ["jsstr", "jsarr", "jsmap", "jsnum"] : [];
    const w = [];
    for (const n of names) for (const d of AC_DOC[n] || []) w.push(d.label);
    for (const id of Object.keys(AC_DOC)) if (id.startsWith(k + ":")) for (const d of AC_DOC[id]) w.push(d.label);
    return (fixCache[key] = makeFixes(w, [["lenght", "length"], ["lenth", "length"]]));
  }
  // Where is the end of this line: in code, in a string, or in a comment?
  function lineState(lb, lk) {
    const line = lk === "lua" || lk === "sql" ? "--" : lk === "py" || lk === "rb" ? "#" : lk === "scm" ? ";" : lk === "pl" ? "%" : "//";
    let q = null;
    for (let i = 0; i < lb.length; i++) {
      const c = lb[i];
      if (q) { if (c === "\\") i++; else if (c === q) q = null; continue; }
      if (c === '"' || c === "'" || (c === "`" && lk !== "py")) q = c;
      else if (lb.startsWith(line, i)) return "comment";
    }
    return q ? "string" : "code";
  }
  const fixNote = document.createElement("span");
  fixNote.id = "fixNote"; fixNote.setAttribute("aria-live", "polite");
  statusEl.insertAdjacentElement("afterend", fixNote);
  let fixNoteTimer = 0, lastFix = null;
  const noFix = new Set();               // words you put back yourself: left alone from then on
  function say2(msg) { fixNote.textContent = msg; clearTimeout(fixNoteTimer); fixNoteTimer = setTimeout(() => { fixNote.textContent = ""; }, 4000); }
  const usedElsewhere = (word, start, v) => {
    const w = reEsc(word);
    const re = new RegExp("(^|[^A-Za-z0-9_$])" + w + "(?![A-Za-z0-9_$])", "gi");
    let m; while ((m = re.exec(v))) if (m.index + m[1].length !== start) return true;
    for (const f of otherTabs()) if (new RegExp("(^|[^A-Za-z0-9_$])" + w + "(?![A-Za-z0-9_$])", "i").test(f.code)) return true;
    return false;
  };
  function matchCase(typed, target) {
    if (typed.length > 1 && typed === typed.toUpperCase() && target === target.toLowerCase()) return target.toUpperCase();
    if (typed[0] === typed[0].toUpperCase() && typed[0] !== typed[0].toLowerCase() && target[0] === target[0].toLowerCase()) return target[0].toUpperCase() + target.slice(1);
    return target;
  }
  function tryFix(key) {
    const v = codeEl.value, pos = codeEl.selectionStart;
    if (pos !== codeEl.selectionEnd) return false;
    const lk = langOf(files[active].name);
    if (!lk) return false;
    const ls = v.lastIndexOf("\n", pos - 1) + 1, lb = v.slice(ls, pos), m = /([A-Za-z]+)$/.exec(lb);
    if (!m || m[1].length < 3) return false;
    const word = m[1], start = pos - word.length, before = v[start - 1] || "", wl = word.toLowerCase();
    if (/[\w$@#\\]/.test(before) || noFix.has(wl)) return false;       // part of a longer name
    let k = lk, mode;
    if (lk === "html") {
      const hc = htmlContext(v, pos);
      if (hc === "css") return false;
      if (hc === "js") { k = "js"; mode = lineState(lb, "js"); }
      else { if (v.lastIndexOf("<", pos - 1) > v.lastIndexOf(">", pos - 1)) return false; mode = "text"; }   // inside a tag: no
    } else mode = lineState(lb, lk);
    let target = null;
    if (mode === "code" && word.length < 4) return false;              // short code words are never touched
    if (mode === "code") target = (before === "." ? memberFixes(k) : codeFixes(k)).get(wl);
    else target = ENGLISH[wl] || (mode !== "string" ? CONTRACT[wl] : null);
    if (!target) return false;
    if (usedElsewhere(word, start, v)) return false;                  // it is one of YOUR names
    const fixed = mode === "code" ? matchCase(word, target) : (word === word.toUpperCase() ? target.toUpperCase() : /^[A-Z]/.test(word) ? target[0].toUpperCase() + target.slice(1) : target);
    if (fixed === word || lineLenAfter(fixed.length - word.length) > maxCols()) return false;
    acClose();
    put(start, pos, fixed, start + fixed.length);
    lastFix = key.length === 1 ? { from: start, orig: word, fixed, after: start + fixed.length + 1, tab: tid() } : null;
    say2("Corrected \"" + word + "\" to \"" + fixed + "\"" + (lastFix ? " (Backspace puts it back)" : " (Ctrl+Z undoes it)"));
    return true;
  }
  const FIX_KEYS = new Set([" ", "Enter", "(", ")", "[", "]", "{", "}", ",", ".", ";", ":", "=", "+", "-", "*", "/", "<", ">", "!", "?", "\"", "'", "&", "|", "%"]);
  codeEl.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Backspace" && lastFix && !e.ctrlKey && !e.metaKey && !e.altKey) {         // straight after a correction: put back what was typed
      const lf = lastFix; lastFix = null;
      if (lf.tab === tid() && codeEl.selectionStart === lf.after && codeEl.selectionEnd === lf.after && codeEl.value.slice(lf.from, lf.from + lf.fixed.length) === lf.fixed) {
        e.preventDefault(); e.stopImmediatePropagation();
        put(lf.from, lf.from + lf.fixed.length, lf.orig, lf.after + lf.orig.length - lf.fixed.length);
        noFix.add(lf.orig.toLowerCase());
        say2("Put back \"" + lf.orig + "\". It will not be corrected again.");
        return;
      }
    }
    if (e.key !== "Shift") lastFix = null;
    if (!settings.autocorrect || e.ctrlKey || e.metaKey || e.altKey || !FIX_KEYS.has(e.key)) return;
    tryFix(e.key);
  }, true);
  codeEl.addEventListener("blur", () => { lastFix = null; });

  /* ---------- settings gear ---------- */
  const gearBtn = $("gear"), setPanel = $("setPanel");
  setPanel.querySelectorAll("input[data-set]").forEach((cb) => {
    cb.checked = !!settings[cb.dataset.set];
    cb.addEventListener("change", () => {
      settings[cb.dataset.set] = cb.checked;
      if (cb.dataset.set === "markers") { marksOn = cb.checked; queueMarks(codeEl.value); }
      if (cb.dataset.set === "pySmart" && window.CronoffIde) window.CronoffIde.pyToggle(cb.checked);
      try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {}
      if (window.CronoffLook) window.CronoffLook.apply();
    });
  });
  // The example game: several tabs that import each other (needs "Tabs work together").
  $("gameBtn").addEventListener("click", () => {
    const parts = [...document.querySelectorAll("script[data-game]")];
    const clash = parts.map((el) => el.dataset.game).filter((n) => files.some((f) => f.name.toLowerCase() === n.toLowerCase()));
    if (clash.length) { uiAlert(t("game.clash", "These tabs already exist: {names}. Rename or close them first, because the game files import each other by name.", { names: clash.join(", ") }), t("game.cannot_add", "Cannot add the game")); return; }
    if (files.length + parts.length > MAX_TABS) { uiAlert(t("game.no_room", "The example game needs {need} tabs and there is room for {room}. Close some tabs first.", { need: parts.length, room: MAX_TABS - files.length }), t("game.not_enough", "Not enough tabs")); return; }
    for (const el of parts) files.push({ id: newFileId(), name: el.dataset.game, code: el.textContent.replace(/^\n/, ""), stdin: "" });
    settings.linkTabs = true;
    setPanel.querySelectorAll("input[data-set]").forEach((cb) => { cb.checked = !!settings[cb.dataset.set]; });
    try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {}
    setPanelOpen(false);
    switchTo(files.findIndex((f) => f.name === "game.js"));
  });
  const maxSel = $("maxRuns");
  maxSel.value = String(Math.max(1, Math.min(4, settings.maxRuns | 0 || 2)));
  maxSel.addEventListener("change", () => {
    settings.maxRuns = +maxSel.value;
    try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {}
    pump();
  });
  function setPanelOpen(open) {
    setPanel.hidden = !open;
    gearBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      const r = (gearBtn.offsetParent ? gearBtn : $("moreBtn")).getBoundingClientRect();   // the button waits in the More menu
      setPanel.style.top = Math.round(r.bottom + 6) + "px";
      setPanel.style.left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - setPanel.offsetWidth - 8)) + "px";
    }
  }
  gearBtn.addEventListener("click", (e) => { e.stopPropagation(); setPanelOpen(setPanel.hidden); });
  $("setClose").addEventListener("click", () => { setPanelOpen(false); gearBtn.focus(); });
  // Tap or click anywhere outside the panel (not on the gear, not inside a dialog) closes it. pointerdown covers mouse, touch and pen.
  document.addEventListener("pointerdown", (e) => {
    if (setPanel.hidden) return;
    const t = e.target;
    if (setPanel.contains(t) || gearBtn.contains(t) || (t.closest && t.closest("dialog"))) return;
    setPanelOpen(false);
  }, true);
  // Esc closes it, unless Esc was already used for something else (a dialog, the suggestion list).
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || setPanel.hidden || e.defaultPrevented) return;
    if (document.querySelector("dialog[open]")) return;
    const ac = $("ac");
    if (ac && !ac.hidden) return;
    e.preventDefault();
    setPanelOpen(false);
    gearBtn.focus();
  });
  window.addEventListener("resize", () => { if (!setPanel.hidden) setPanelOpen(true); });
  // Part 7f: Escape also closes the history panel and the Files sidebar when the focus is inside them.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
    for (const [panel, btn] of [["histDlg", "histClose"], ["fsSide", "fsHide"]]) {
      const el = $(panel);
      if (el && el.offsetParent && el.contains(document.activeElement)) { e.preventDefault(); $(btn).click(); return; }
    }
  });
  // The More menu.
  (() => {
    const row = document.querySelector(".hbtns");
    // More button: every other header button. A tap on a button, a tap outside or Escape closes it.
    const more = $("moreBtn");
    const setOpen = (on) => { row.classList.toggle("open", on); more.setAttribute("aria-expanded", String(on)); };
    const isOpen = () => row.classList.contains("open");
    more.addEventListener("click", () => setOpen(!isOpen()));
    // Capture: close first, so a panel that a button opens is placed under the closed header.
    row.addEventListener("click", (e) => {
      const b = isOpen() && e.target.closest("button");
      if (!b) return;
      setOpen(false);
      if (!b.offsetParent) more.focus();   // the button is hidden again: a dialog it opens gives the focus back to More
    }, true);
    document.addEventListener("pointerdown", (e) => { if (isOpen() && !row.contains(e.target) && !more.contains(e.target)) setOpen(false); });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !isOpen() || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      e.preventDefault(); setOpen(false); more.focus();
    });
  })();

  /* ---------- Phase 3: look (theme, font, size, ligatures, high contrast) ---------- */
  // The colours are CSS (search "Phase 3"); window.CronoffLook is defined in <head> so the page never flashes the wrong theme.
  (() => {
    const L = window.CronoffLook;
    if (!L) return;
    L.use(settings);
    const save = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {} };
    const grid = $("themeGrid"), cards = [];
    const SAMPLE = '<span class="tk">def</span> <span class="tb">hi</span>(<span class="tn">7</span>) <span class="ts">"a"</span>';
    const sync = () => cards.forEach((c) => { const on = c.dataset.id === L.themeId(); c.setAttribute("aria-checked", String(on)); c.tabIndex = on ? 0 : -1; });
    const choose = (id) => { settings.theme = id; save(); L.preview(null); sync(); };
    L.themes.forEach((t) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "thCard"; b.dataset.id = t.id;
      b.setAttribute("role", "radio");
      if (t.id === "system") { b.title = window.t("theme.system_hint", "Follow the light or dark setting of your device"); b.innerHTML = '<span class="thCode thSplit" aria-hidden="true"><span class="thHalf" data-th="dark">' + SAMPLE + '</span><span class="thHalf" data-th="light">' + SAMPLE + '</span></span>'; }
      else { b.dataset.th = t.id; b.innerHTML = '<span class="thCode" aria-hidden="true">' + SAMPLE + '</span>'; }
      const nm = document.createElement("span"); nm.className = "thName";
      const ck = document.createElement("span"); ck.className = "thCheck"; ck.setAttribute("aria-hidden", "true");
      nm.append(ck, t.id === "system" ? window.t("theme.system", "System") : t.id === "dark" ? window.t("theme.dark", "Dark") : t.id === "light" ? window.t("theme.light", "Light") : t.name); b.append(nm);
      b.addEventListener("click", () => choose(t.id));
      b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { L.preview(t.id); } });   // live preview while the mouse is over a card
      grid.appendChild(b); cards.push(b);
    });
    grid.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") L.preview(null); });
    grid.addEventListener("keydown", (e) => {                                                           // arrow keys pick and show a theme at once
      let i = cards.indexOf(document.activeElement);
      if (i < 0) return;
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (step) i = (i + step + cards.length) % cards.length; else if (e.key === "Home") i = 0; else if (e.key === "End") i = cards.length - 1; else return;
      e.preventDefault(); cards[i].focus(); choose(cards[i].dataset.id);
    });
    const fontSel = $("fontSel"), fsRange = $("fsRange"), fsOut = $("fsOut"), hcOn = $("hcOn"), hcHint = $("hcHint");
    fontSel.addEventListener("change", () => { settings.font = fontSel.value; save(); L.apply(); });
    fsRange.addEventListener("input", () => { settings.fontSize = +fsRange.value; save(); L.apply(); });
    $("fsReset").addEventListener("click", () => { settings.fontSize = 0; save(); L.apply(); });
    hcOn.addEventListener("change", () => { settings.contrast = hcOn.checked ? "on" : "off"; save(); L.apply(); });
    const syncUI = () => {
      const st = L.state();
      fontSel.value = st.font; fsRange.value = String(st.size); fsOut.textContent = st.size + " px";
      hcOn.checked = st.high;
      hcHint.hidden = !!settings.contrast;
      setPanel.querySelectorAll("input[data-set]").forEach((cb) => { cb.checked = !!settings[cb.dataset.set]; });
      sync();
    };
    // The editor measures its letters: tell it when the font, the size or the ligatures change, and again when a font file finishes loading.
    const remeasure = () => { if (codeEl.view) codeEl.view.requestMeasure(); };
    window.addEventListener("cronoff-look", () => { syncUI(); remeasure(); const f = L.state().fontCss; if (document.fonts && document.fonts.load && f) document.fonts.load("400 16px " + f, "Ag->").then(remeasure, () => {}); });
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", remeasure);
    L.apply();
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => cards.forEach((b) => {
      const id = b.dataset.id;
      if (id === "system") b.title = window.t("theme.system_hint", "Follow the light or dark setting of your device");
      if (id === "system" || id === "dark" || id === "light") b.querySelector(".thName").lastChild.textContent = id === "system" ? window.t("theme.system", "System") : id === "dark" ? window.t("theme.dark", "Dark") : window.t("theme.light", "Light");
    }));
  })();

  codeEl.addEventListener("keydown", (e) => {
    if (smartKey(e)) return;
    if (e.key === "Tab") {
      e.preventDefault();
      if (settings.stopper && lineLenAfter(4) > maxCols()) return;
      codeEl.setRangeText("    ", codeEl.selectionStart, codeEl.selectionEnd, "end");
      codeEl.dispatchEvent(new Event("input"));
    }
  });

  /* ---------- phones: viewport fit, soft-keyboard typing, quick keys, touch in game windows ---------- */
  const coarse = window.matchMedia("(pointer: coarse)");
  // 1. Keep the page exactly as big as the visible area (the on-screen keyboard shrinks it).
  if (window.visualViewport) {
    let vvT = 0;
    const fit = () => {
      cancelAnimationFrame(vvT);
      vvT = requestAnimationFrame(() => {
        const v = window.visualViewport, root = document.documentElement.style;
        root.setProperty("--vvh", Math.round(v.height) + "px");
        root.setProperty("--vvt", Math.round(v.offsetTop) + "px");
        if (coarse.matches) { window.scrollTo(0, 0); window.dispatchEvent(new Event("resize")); }
      });
    };
    window.visualViewport.addEventListener("resize", fit);
    window.visualViewport.addEventListener("scroll", fit);
    fit();
  }
  // 2. Soft keyboards send characters as "Unidentified" key presses, so auto-close, auto-indent and autocorrect never saw them.
  //    Replay such input as real keys; if the editor handles the key, the keyboard's own edit is cancelled.
  let lastKd = { t: 0, real: false, used: true }, replaying = false;
  codeEl.addEventListener("keydown", (e) => {
    if (!e.isTrusted) return;
    const k = lastKd = { t: performance.now(), real: e.key !== "Unidentified" && e.keyCode !== 229, used: false };
    setTimeout(() => { if (e.defaultPrevented) k.used = true; }, 0);       // the editor took this key itself: no edit follows
  }, true);
  function replay(key, init) {
    const ev = new KeyboardEvent("keydown", Object.assign({ key, bubbles: true, cancelable: true }, init || {}));
    replaying = true;
    try { codeEl.dispatchEvent(ev); } finally { replaying = false; }
    return ev.defaultPrevented;
  }
  codeEl.addEventListener("beforeinput", (e) => {
    if (engineBusy || replaying || e.isComposing || !e.cancelable) return;
    if (lastKd.real && !lastKd.used && performance.now() - lastKd.t < 100) { lastKd.used = true; return; }   // a real key: the keydown handlers already ran
    let key = null;
    if (e.inputType === "insertText" && e.data && e.data.length === 1) key = e.data;
    else if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") key = "Enter";
    else if (e.inputType === "deleteContentBackward" && codeEl.selectionStart === codeEl.selectionEnd) key = "Backspace";
    if (key && replay(key)) e.preventDefault();
  });
  // 3. Quick keys above the keyboard: phones have no Tab key and symbols are two taps away.
  function typeSym(s) {
    codeEl.focus();
    if (replay(s)) return;
    replaying = true;
    try { codeEl.insertText(s); } finally { replaying = false; }
  }
  const moveCaret = (d) => { const p = Math.max(0, Math.min(codeEl.value.length, codeEl.selectionStart + d)); codeEl.focus(); codeEl.setSelectionRange(p, p); };
  const QUICK = [
    ["Tab", () => window.t("ed.indent", "Indent"), () => { codeEl.focus(); replay("Tab"); }],
    ["\u21E4", () => window.t("ed.unindent", "Unindent"), () => { codeEl.focus(); replay("Tab", { shiftKey: true }); }],
    ["\u25C0", () => window.t("ed.left", "Cursor left"), () => moveCaret(-1)],
    ["\u25B6", () => window.t("ed.right", "Cursor right"), () => moveCaret(1)],
    ["\u21B6", () => window.t("ed.undo", "Undo"), () => { codeEl.focus(); codeEl.undo(); }],
    ["\u21B7", () => window.t("ed.redo", "Redo"), () => { codeEl.focus(); codeEl.redo(); }],
  ].concat("( ) [ ] { } \" ' : = # _ ; , . + - * / < > & | ! ? \\ @ $ % ^ ~".split(" ").map((c) => [c, c, () => typeSym(c)]))
   .concat([["\u2304", () => window.t("ed.hide_kb", "Hide keyboard"), () => codeEl.blur()]]);
  for (const [label, title, fn] of QUICK) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label;
    const name = () => { const n = typeof title === "function" ? title() : title; b.title = n; b.setAttribute("aria-label", n); };
    name();
    if (window.CronoffI18n) window.CronoffI18n.onChange(name);
    b.addEventListener("mousedown", (e) => e.preventDefault());       // keep the keyboard open
    b.addEventListener("pointerdown", (e) => e.preventDefault());
    b.addEventListener("click", fn);
    $("keybar").appendChild(b);
  }
  codeEl.addEventListener("focus", () => { if (coarse.matches) document.body.classList.add("kb-open"); });
  codeEl.addEventListener("blur", () => document.body.classList.remove("kb-open"));
  // 4. Game windows: a finger drag acts like a mouse drag, and an arrow pad stands in for the keyboard.
  const PADKEYS = [["\u25C0", "ArrowLeft", "ArrowLeft", 37], ["\u25B2", "ArrowUp", "ArrowUp", 38], ["\u25BC", "ArrowDown", "ArrowDown", 40], ["\u25B6", "ArrowRight", "ArrowRight", 39], ["Space", " ", "Space", 32], ["Enter", "Enter", "Enter", 13]];
  const padEl = document.createElement("div");
  padEl.id = "pad"; padEl.setAttribute("aria-label", "Game keys");
  gfxWrap.after(padEl);
  function padKey(type, k) {
    const ev = new KeyboardEvent(type, { key: k[1], code: k[2], keyCode: k[3], which: k[3], bubbles: true, cancelable: true });
    if (ev.keyCode !== k[3]) { try { Object.defineProperty(ev, "keyCode", { value: k[3] }); Object.defineProperty(ev, "which", { value: k[3] }); } catch {} }
    gfxWrap.dispatchEvent(ev);
  }
  for (const k of PADKEYS) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = k[0]; b.setAttribute("aria-label", k[1] === " " ? "Space" : k[1]);
    const up = () => { if (b.classList.contains("on")) { b.classList.remove("on"); padKey("keyup", k); } };
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); gfxEl.focus({ preventScroll: true }); b.setPointerCapture(e.pointerId); if (!b.classList.contains("on")) { b.classList.add("on"); padKey("keydown", k); } });
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    padEl.appendChild(b);
  }
  const padSync = () => { padEl.style.display = coarse.matches && gfxWrap.style.display === "block" ? "flex" : "none"; };
  new MutationObserver(padSync).observe(gfxWrap, { attributes: true, attributeFilter: ["style"] });
  if (coarse.addEventListener) coarse.addEventListener("change", padSync);
  padSync();
  { const map = { pointerdown: "mousedown", pointermove: "mousemove", pointerup: "mouseup" };
    for (const pt of Object.keys(map)) gfxWrap.addEventListener(pt, (e) => {
      if (e.pointerType === "mouse" || !gRt() || e.target !== gfxEl) return;
      if (pt === "pointermove" && !e.buttons) return;
      if (pt === "pointerdown") { e.preventDefault(); gfxEl.focus({ preventScroll: true }); }
      const p = gpos(e), r = gRt(), btns = pt === "pointerup" ? 0 : 1;
      if (r && r.gi32) { r.gi32[0] = p.x; r.gi32[1] = p.y; r.gi32[2] = btns; }
      sendEv({ type: map[pt], x: p.x, y: p.y, offsetX: p.x, offsetY: p.y, clientX: p.x, clientY: p.y, button: 0, buttons: btns });
    });
  }

  syncLang();
  function checkServer() {
    const base = serverBase(), code = accessCode();
    return fetch(base + "/api/run", { headers: code && base ? { "x-access-code": code } : {} }).then((x) => (x.ok ? x.json() : null)).then((j) => {
      serverReady = !!(j && j.ready); serverLocal = !!(j && j.local); buildLangOptions(); updateUI();
    }).catch(() => { serverReady = false; serverLocal = false; buildLangOptions(); updateUI(); });
  }
  checkServer();
  const serverInput = $("serverUrl");
  serverInput.value = settings.serverUrl || "";
  serverInput.addEventListener("change", () => {
    let v = serverInput.value.trim().replace(/\/+$/, "");
    if (v && !/^https?:\/\/[^\s\/]+(:\d+)?$/.test(v)) { serverInput.value = ""; v = ""; uiAlert(t("server.wrong_address_text", "Type the address like this: http://localhost:3000"), t("server.wrong_address", "Wrong address")); }
    settings.serverUrl = v;
    try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {}
    checkServer();
  });

  /* ---------- am I running as an installed app? ---------- */
  const isApp = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isDesktopApp = /Electron\//.test(navigator.userAgent) || !!window.cronoffDesktop;   // inside the Cronoff desktop app
  const isAndroidApp = /CronoffAndroid\//.test(navigator.userAgent) || !!window.cronoffAndroid;   // inside the Cronoff Android app

  /* ---------- get the app ---------- */
  // The real apps (Windows, Mac, Linux, Android) are built by .github/workflows/cronoff.yml and published as a GitHub Release. Change the name if you move the repository.
  const DESKTOP_REPO = "yehon106/cronoff";
  const instBtn = $("installBtn"), instDlg = $("instDlg");
  let installEvent = null;
  if (isApp || isDesktopApp || isAndroidApp) instBtn.hidden = true;      // already running as an app
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; if (instDlg.open) $("instBrowser").hidden = false; });
  window.addEventListener("appinstalled", () => { installEvent = null; instBtn.hidden = true; if (instDlg.open) instDlg.close(); });
  function installHelp() {
    const ua = navigator.userAgent;
    if (/Android/.test(ua)) return t("install.android", 'Android: press "Download for Android", open the file, and allow installing from this browser if Android asks. Or, for only a shortcut: browser menu, "Install app".');
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return t("install.ios", 'On this iPhone or iPad: tap the Share button, then "Add to Home Screen".');
    if (/Firefox/.test(ua)) return t("install.firefox", "Firefox on a computer cannot add web apps to the computer. Use the download above, or open Cronoff in Chrome or Edge.");
    if (/Safari/.test(ua) && !/Chrome|Chromium|Edg/.test(ua)) return t("install.safari", 'To add only a shortcut in Safari on a Mac: File menu, then "Add to Dock".');
    return "";
  }
  if (window.CronoffI18n) window.CronoffI18n.onChange(() => { if ($("instDlg").open) $("instText").textContent = installHelp(); });
  function showAppDialog() {
    const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua);
    const base = "https://github.com/" + DESKTOP_REPO + "/releases/latest";
    const items = [["Android", "Cronoff-Android.apk", android], ["Windows", "Cronoff-Setup.exe", /Windows/.test(ua)], ["Mac", "Cronoff-Mac.dmg", /Macintosh/.test(ua) && !ios], ["Linux", "Cronoff-Linux.AppImage", /Linux/.test(ua) && !android]];
    items.sort((a, b) => b[2] - a[2]);
    const row = $("dlRow");
    row.textContent = "";
    for (const [name, file, mine] of items) {
      const a = document.createElement("a");
      a.className = "btn" + (mine ? " primary" : ""); a.href = base + "/download/" + file; a.rel = "noopener";
      a.textContent = t("install.download_for", "Download for {name}", { name: name }); row.appendChild(a);
    }
    row.hidden = $("dlNote").hidden = ios;
    $("dlAll").href = base;
    $("instText").textContent = installHelp();
    $("instBrowser").hidden = !installEvent;
    instDlg.showModal();
  }
  instBtn.addEventListener("click", showAppDialog);
  $("instBrowser").addEventListener("click", async () => {
    const ev = installEvent; installEvent = null;
    if (!ev) return;
    instDlg.close(); ev.prompt();
    try { await ev.userChoice; } catch {}
  });
  $("instClose").addEventListener("click", () => instDlg.close());

  /* ---------- optional account: save your tabs online ---------- */
  const acctBtn = $("acctBtn"), acctDlg = $("acct"), acctMsg = $("acctMsg");
  let me = null, acctMode = "login";
  const say = (t, ok) => { acctMsg.textContent = t || ""; acctMsg.className = ok ? "ok" : ""; };
  async function api(path, method, body) {
    const r = await fetch(path, { method, credentials: "same-origin", headers: { "Content-Type": "application/json", "x-cronoff": "1" }, body: body ? JSON.stringify(body) : undefined });
    return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) };
  }
  function acctView() {
    acctBtn.textContent = me || t("ui.log_in", "Log in");
    $("acctOut").hidden = !!me; $("acctIn").hidden = !me;
    $("acctUser").textContent = me || "";
    const reg = acctMode === "new";
    $("modeLogin").setAttribute("aria-pressed", String(!reg)); $("modeNew").setAttribute("aria-pressed", String(reg));
    $("acctGo").textContent = reg ? t("ui.create_account", "Create account") : t("ui.log_in", "Log in");
    $("acctPass").autocomplete = reg ? "new-password" : "current-password";
  }
  async function loadMe() {
    try {
      const r = await fetch("/api/auth", { credentials: "same-origin" });
      const j = r.ok ? await r.json() : null;
      acctBtn.hidden = !(j && j.ready);           // the button only shows when the site owner has set accounts up
      me = j && j.user ? j.user : null;
      $("gRow").hidden = $("gOr").hidden = !(j && j.google);   // Google only shows when the site owner has added the Google keys
    } catch { acctBtn.hidden = true; }
    acctView();
    if (window.CronoffSync) window.CronoffSync.userChanged();
  }
  $("acctGoogle").addEventListener("click", () => { location.href = "/api/google"; });   // tabs are already saved in this browser, so leaving the page loses nothing
  // Coming back from Google: ?login=google (worked) or ?login=failed / off
  const loginParam = new URLSearchParams(location.search).get("login");
  if (loginParam) {
    history.replaceState(null, "", location.pathname);
    if (loginParam !== "google") setTimeout(() => { say(loginParam === "off" ? t("acct.google_off", "Google sign-in is not set up on this site.") : t("acct.google_fail", "Google sign-in did not work. Try again."), false); acctDlg.showModal(); }, 600);
  }
  acctBtn.addEventListener("click", () => { say(""); acctView(); acctDlg.showModal(); });
  acctDlg.querySelectorAll(".acctClose").forEach((b) => b.addEventListener("click", () => acctDlg.close()));
  $("modeLogin").addEventListener("click", () => { acctMode = "login"; say(""); acctView(); });
  $("modeNew").addEventListener("click", () => { acctMode = "new"; say(""); acctView(); });
  async function submitAcct() {
    const name = $("acctName").value.trim(), password = $("acctPass").value;
    if (!name || !password) { say(t("acct.need_both", "Type a name and a password.")); return; }
    say(t("acct.wait", "Please wait..."), true);
    const r = await api("/api/auth", "POST", { action: acctMode === "new" ? "register" : "login", username: name, password }).catch(() => null);
    if (!r || !r.ok) { say((r && r.j.error) || t("acct.unreachable", "Could not reach the account service.")); return; }
    me = r.j.user; $("acctPass").value = ""; say(""); acctView();
    say(acctMode === "new" ? t("acct.created", "Account created. You are logged in.") : t("acct.logged_in", "Logged in."), true);
    if (window.CronoffSync) window.CronoffSync.userChanged();
  }
  $("acctGo").addEventListener("click", submitAcct);
  $("acctPass").addEventListener("keydown", (e) => { if (e.key === "Enter") submitAcct(); });
  $("acctLogout").addEventListener("click", async () => { await api("/api/auth", "POST", { action: "logout" }).catch(() => {}); me = null; say(""); acctView(); if (window.CronoffSync) window.CronoffSync.userChanged(); });
  $("acctSave").addEventListener("click", async () => {     // Phase 8: the same sync that runs by itself
    say(window.t("sync.saving", "Saving..."), true);
    const r = await window.CronoffSync.syncNow({ consent: true });
    say(r.ok ? t("acct.saved_tabs", "Saved tabs: {n}.", { n: files.length }) : r.msg || t("acct.save_failed", "Could not save."), !!r.ok);
  });
  $("acctLoad").addEventListener("click", async () => {
    say(window.t("acct.loading", "Loading..."), true);
    const r = await api("/api/files", "GET").catch(() => null);
    if (!r || !r.ok) { say((r && r.j.error) || t("acct.load_failed", "Could not load."));  return; }
    const got = (r.j.files || []).slice(0, MAX_TABS);
    if (!got.length) { say(t("acct.none_saved", "You have not saved any tabs yet.")); return; }
    if (!(await uiConfirm(t("acct.replace_text", "Your open tabs ({open}) will be replaced by the saved tabs ({saved}).", { open: files.length, saved: got.length }), t("acct.replace_title", "Replace your tabs?"), t("acct.replace_ok", "Replace"), true))) { say(""); return; }
    for (const id of Object.keys(runs)) stopRun(id, true);
    files = got.map((f) => ({ id: newFileId(), cid: f.cid, name: String(f.name), code: String(f.code), stdin: String(f.stdin || "") }));
    active = 0;
    codeEl.value = files[0].code;
    switchTo(0);
    window.CronoffSync.afterReplace(got);
    say(t("acct.opened_tabs", "Opened tabs: {n}.", { n: files.length }), true);
  });
  loadMe();

  /* ---------- Phase 8: autosave, cloud sync and version history ---------- */
  // Local first: every tab is saved to IndexedDB 1.5 s after the last keystroke. When logged in, the same changes are queued and
  // sent through /api/files (each tab has a stable id "cid" and a revision "rev"; a stale save is answered with a conflict, never overwritten).
  // Versions (snapshots) are kept per tab: every 5 minutes of editing, every successful Run, and on "Save version".
  window.CronoffSync = (() => {
    const AUTO_MS = 1500, CLOUD_MS = 6000, SNAP_MS = 300000, MAX_VER = 50, MAX_VBYTES = 500000, MAX_VTOTAL = 3000000, HOUR = 3600000, DAY = 86400000;
    const stat = $("saveStat");
    const S = Object.create(null);      // cid -> { cid, name, code, stdin, t, rev, base, cf }   rev/base = what the cloud had when we last synced; cf = open conflict { cloud }
    const V = Object.create(null);      // cid -> versions, oldest first: { id, cid, t, kind, label, name, code, s }   s = already in the cloud
    let meta = { k: "meta", user: "", pend: {}, vdel: {} };   // pend: closed tabs the cloud still has { cid: rev }; vdel: deleted version ids to tell the cloud { cid: [ids] }
    const seen = Object.create(null);   // cid -> { name, code, stdin } as of the last local save
    const startT = Object.create(null);
    let known = new Set(), idsSig = "", ready = false, early = false, db = null;
    let timer = 0, cloudTimer = 0, pollTimer = 0, busy = false, again = false, offlineFlag = false, lastErr = "", lastSync = 0, user = null;

    /* ----- IndexedDB (never required: without it the tabs still live in localStorage as before) ----- */
    const openDb = () => new Promise((ok) => {
      try {
        const r = indexedDB.open("cronoff-sync", 1);
        r.onupgradeneeded = () => { const d = r.result; d.createObjectStore("files", { keyPath: "cid" }); d.createObjectStore("versions", { keyPath: "id" }).createIndex("cid", "cid"); d.createObjectStore("meta", { keyPath: "k" }); };
        const no = () => { dbBad.add("open"); ok(null); };
        r.onsuccess = () => ok(r.result); r.onerror = no; r.onblocked = no;
      } catch { dbBad.add("open"); ok(null); }
    });
    const dbBad = new Set();   // B11: writes IndexedDB did not take; while there is one, the chip does not say "Saved"
    function dbMark(tag, bad) {
      const had = dbBad.size;
      if (bad) dbBad.add(tag); else dbBad.delete(tag);
      if (!had !== !dbBad.size && ready) setState();
    }
    const idb = (name, mode, fn, key) => new Promise((ok) => {
      const tag = name + ":" + (key || mode);
      const fail = () => { dbMark(tag, true); ok(undefined); };
      if (!db) return ok(undefined);
      try { const t = db.transaction(name, mode); const rq = fn(t.objectStore(name)); t.oncomplete = () => { dbMark(tag, false); ok(rq ? rq.result : undefined); }; t.onerror = t.onabort = fail; } catch { fail(); }
    });
    const put = (n, o) => idb(n, "readwrite", (s) => s.put(JSON.parse(JSON.stringify(o))), o.cid && n === "files" ? o.cid : o.id || o.k);
    const del = (n, k) => idb(n, "readwrite", (s) => s.delete(k), k);
    const saveMeta = () => put("meta", meta);

    /* ----- small helpers ----- */
    const newCid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const vid = () => "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const cur = (f) => ({ name: f.name, code: f.code, stdin: f.stdin || "" });
    const same = (a, b) => !!a && !!b && a.name === b.name && a.code === b.code && (a.stdin || "") === (b.stdin || "");
    const fileByCid = (cid) => files.find((f) => f.cid === cid);
    const pad = (n) => String(n).padStart(2, "0");
    function fmt(t) {
      const d = new Date(t), n = new Date(), y = new Date(n); y.setDate(n.getDate() - 1);
      const hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
      return d.toDateString() === n.toDateString() ? window.t("time.today", "Today {time}", { time: hm }) : d.toDateString() === y.toDateString() ? window.t("time.yesterday", "Yesterday {time}", { time: hm }) : d.toLocaleDateString(window.CronoffI18n ? window.CronoffI18n.lang : undefined, { month: "short", day: "numeric" }) + " " + hm;
    }
    const toastEl = $("toast"); let toastT = 0;
    function toast(text) {
      toastEl.textContent = text; toastEl.classList.add("show");
      clearTimeout(toastT);
      toastT = setTimeout(() => { toastEl.classList.remove("show"); toastT = setTimeout(() => { toastEl.textContent = ""; }, 300); }, 2600);
    }
    const accountsOn = () => !acctBtn.hidden;
    const pristine = (f) => f.code === "" && !f.stdin && !(S[f.cid] && S[f.cid].rev);
    const conflictCids = () => Object.keys(S).filter((c) => S[c].cf && fileByCid(c));

    /* ----- the status chip ----- */
    function hasCloudWork() {
      if (!user) return false;
      if (Object.keys(meta.pend).length) return true;
      for (const f of files) {
        if (f.ro || f.un || f.ns || !f.cid) continue;
        const st = S[f.cid];
        if (st && st.cf) continue;
        if (!pristine(f) && (!st || !st.base || !same(cur(f), st.base))) return true;
        if (st && st.rev && (V[f.cid] || []).some((v) => !v.s)) return true;
        if (st && st.rev && (meta.vdel[f.cid] || []).length) return true;
      }
      return false;
    }
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => { setState(); });
    function setState() {
      const nc = conflictCids().length;
      let s = "saved";
      if (nc) s = "conflict";
      else if (saveFailed || dbBad.size) s = "error";
      else if (timer || busy) s = "saving";
      else if (hasCloudWork() && (offlineFlag || !navigator.onLine)) s = "offline";
      stat.hidden = false;
      stat.className = "saveStat " + (s === "error" ? "conflict error" : s);
      stat.textContent = s === "error" ? t("acct.save_failed", "Could not save.") : s === "saving" ? t("sync.saving", "Saving...") : s === "offline" ? t("sync.offline", "Offline, will sync") : s === "conflict" ? t("ui.conflict", "Conflict") + (nc > 1 ? " (" + nc + ")" : "") : t("ui.saved", "Saved");
      stat.title = s === "error" ? t("backup.failed", "Could not save: browser storage is full or blocked. Download your code now.") : s === "conflict" ? t("sync.title_conflict", "A tab changed on another device while it had unsynced edits here. Click to choose.")
        : s === "offline" ? (lastErr ? lastErr + " " : "") + t("sync.title_offline", "Saved on this device. It will sync when the connection returns. Click for version history.")
        : !user ? (accountsOn() ? t("sync.title_local_signin", "Saved on this device. Cloud sync needs sign-in. Click for version history.") : t("sync.title_local", "Saved on this device. Click for version history."))
        : lastSync ? t("sync.title_synced", "Saved and synced at {time}. Click for version history.", { time: pad(new Date(lastSync).getHours()) + ":" + pad(new Date(lastSync).getMinutes()) }) : t("sync.title_saved", "Saved. Click for version history.");
      return s;
    }

    /* ----- versions ----- */
    const lastT = (cid) => { const l = V[cid]; return l && l.length ? l[l.length - 1].t : (startT[cid] || (startT[cid] = Date.now())); };
    function addVersion(cid, name, code, kind, label, force) {
      if (!force && (code === "" || (V[cid] && V[cid].length && V[cid][V[cid].length - 1].code === code))) return null;
      const list = V[cid] || (V[cid] = []), last = list[list.length - 1];
      const v = { id: vid(), cid, t: Date.now(), kind, label: label || "", name, code, s: false };
      if (last && v.t <= last.t) v.t = last.t + 1;
      list.push(v); put("versions", v);
      thin(cid); capTotal(); scheduleCloud();
      return v;
    }
    // Keep everything for a day, then one per hour; named versions are never thinned by age; never more than MAX_VER.
    function thin(cid) {
      const list = V[cid]; if (!list) return;
      list.sort((a, b) => a.t - b.t);
      const now = Date.now(), drop = new Set(), buckets = new Set();
      for (let i = list.length - 1; i >= 0; i--) {
        const v = list[i];
        if (v.kind === "manual" || v.label || now - v.t < DAY) continue;
        const b = Math.floor(v.t / HOUR);
        if (buckets.has(b)) drop.add(v.id); else buckets.add(b);
      }
      const keep = list.filter((v) => !drop.has(v.id));
      while (keep.length > MAX_VER) {
        let i = keep.findIndex((v) => v.kind !== "manual" && !v.label); if (i < 0) i = 0;
        drop.add(keep[i].id); keep.splice(i, 1);
      }
      let size = sizeOf(keep);   // B11: a byte cap too (the same numbers as api/files.js)
      while (size > MAX_VBYTES && keep.length > 1) {
        const i = oldest(keep);
        size -= sizeOf([keep[i]]); drop.add(keep[i].id); keep.splice(i, 1);
      }
      if (!drop.size) return;
      V[cid] = keep;
      const d = meta.vdel[cid] || (meta.vdel[cid] = []);
      for (const id of drop) { del("versions", id); d.push(id); }
      saveMeta();
    }
    const sizeOf = (l) => l.reduce((n, v) => n + v.code.length + (v.label || "").length + 80, 0);
    const oldest = (l) => Math.max(0, l.findIndex((v) => v.kind !== "manual" && !v.label));
    function capTotal() {   // all tabs together: the biggest history loses its oldest snapshot first
      let total = Object.keys(V).reduce((n, c) => n + sizeOf(V[c]), 0), gone = false;
      while (total > MAX_VTOTAL) {
        let big = "", most = 0;
        for (const c of Object.keys(V)) { const n = V[c].length > 1 ? sizeOf(V[c]) : 0; if (n > most) { most = n; big = c; } }
        if (!big) break;
        const [v] = V[big].splice(oldest(V[big]), 1);
        total -= sizeOf([v]); del("versions", v.id); (meta.vdel[big] || (meta.vdel[big] = [])).push(v.id); gone = true;
      }
      if (gone) saveMeta();
    }
    function dropVersion(cid, id) {
      V[cid] = (V[cid] || []).filter((v) => v.id !== id);
      del("versions", id);
      (meta.vdel[cid] || (meta.vdel[cid] = [])).push(id); saveMeta();
      scheduleCloud();
    }

    /* ----- local autosave ----- */
    function changed() {
      if (!ready) { early = true; return; }
      let diff = false, ids = "";
      for (const f of files) {
        if (f.ro) continue;
        ids += f.id + ",";
        const c = f.cid && seen[f.cid];
        if (!c || c.name !== f.name || c.code !== f.code || c.stdin !== (f.stdin || "")) diff = true;
      }
      if (ids !== idsSig) diff = true;
      if (!diff) return;
      clearTimeout(timer); timer = setTimeout(flush, AUTO_MS);
      setState();
    }
    function closedTab(cid) {
      const st = S[cid];
      if (st && st.rev > 0) meta.pend[cid] = st.rev;
      delete S[cid]; delete seen[cid]; del("files", cid);
      for (const v of V[cid] || []) del("versions", v.id);
      delete V[cid]; delete meta.vdel[cid];
      saveMeta();
    }
    function flush() {
      clearTimeout(timer); timer = 0;
      if (!ready) return;
      const now = Date.now(), list = files.filter((f) => !f.ro), cids = new Set();
      let assigned = false;
      for (const f of list) {
        if (!f.cid || cids.has(f.cid)) { f.cid = newCid(); assigned = true; }
        cids.add(f.cid);
      }
      for (const cid of known) if (!cids.has(cid)) closedTab(cid);
      known = cids;
      for (const f of list) {
        const cid = f.cid, prev = seen[cid], c = cur(f);
        if (prev && prev.name === c.name && prev.code === c.code && prev.stdin === c.stdin) continue;
        if (!(V[cid] && V[cid].length) && prev && prev.code && prev.code !== c.code) addVersion(cid, prev.name, prev.code, "auto", "", false);   // how it looked before the first edit
        else if (now - lastT(cid) >= SNAP_MS) addVersion(cid, c.name, c.code, "auto", "", false);
        seen[cid] = c;
        const st = S[cid] || (S[cid] = { cid, rev: 0, base: null, cf: null });
        st.name = c.name; st.code = c.code; st.stdin = c.stdin; st.t = now;
        put("files", st);
      }
      idsSig = list.map((f) => f.id).join(",") + ",";
      if (assigned) saveFiles();
      setState();
      scheduleCloud();
    }
    function snapshotRun(id) {          // a Run finished without errors
      if (!ready) return;
      const f = files.find((x) => x.id === id);
      if (!f || f.ro) return;
      flush();
      addVersion(f.cid, f.name, f.code, "run", "", false);
      setState();
    }
    async function saveVersion() {
      const f = files[active];
      if (!f || f.ro) { toast(t("hist.readonly", "Shared read-only tabs have no history.")); return; }
      const label = await uiPrompt(t("hist.name_text", "Name this version if you like (you can leave it empty)."), t("ui.save_version", "Save version"), t("hist.name_hint", "Label, for example: works before refactor"));
      if (label === null) return;
      const g = files.find((x) => x === f);
      if (!g) return;
      flush();
      addVersion(g.cid, g.name, g.code, "manual", String(label).trim().slice(0, 60), true);
      toast(t("hist.saved", "Version saved"));
      setState();
      if (histDlg.open) renderHist();
    }

    /* ----- cloud sync ----- */
    function scheduleCloud(delay) {
      if (!user || cloudTimer || !hasCloudWork()) return;
      cloudTimer = setTimeout(() => { cloudTimer = 0; syncNow({ auto: true }); }, delay == null ? CLOUD_MS : delay);
    }
    function relink(m, cid) {             // an unsynced local tab is the same tab as one in the cloud (same name): join them
      const old = m.cid;
      if (old !== cid) {
        if (S[old]) { S[cid] = Object.assign({}, S[old], { cid }); delete S[old]; put("files", S[cid]); del("files", old); }
        if (V[old]) { for (const v of V[old]) { del("versions", v.id); v.cid = cid; v.s = false; put("versions", v); } V[cid] = (V[cid] || []).concat(V[old]).sort((a, b) => a.t - b.t); delete V[old]; }
        if (seen[old]) { seen[cid] = seen[old]; delete seen[old]; }
        known.delete(old); known.add(cid); m.cid = cid;
      }
    }
    function adopt(st, cc, c) { st.rev = c.rev; st.base = cc; st.cf = null; put("files", st); }
    function mergePull(cloud) {
      const mine = files.filter((f) => !f.ro), byCid = new Map(mine.map((f) => [f.cid, f])), cloudSet = new Set(cloud.map((c) => c.cid)), claimed = new Set();
      let reload = false, redraw = false, skipped = 0;
      const apply = (f, cc) => {
        const i = files.indexOf(f);
        f.name = cc.name === f.name ? f.name : uniqueName(cc.name, i);
        f.code = cc.code; f.stdin = cc.stdin;
        seen[f.cid] = cur(f);
        if (i === active || shown[0] === f.id || shown[1] === f.id) reload = true; else redraw = true;
      };
      for (const c of cloud) {
        if (meta.pend[c.cid]) continue;                    // closed on this device: the delete is on its way
        let f = byCid.get(c.cid);
        if (!f) {
          // B11: the same name is not enough: the text must match too, or the local tab must be empty
          const m = mine.find((u) => !claimed.has(u) && !u.un && !u.ns && !cloudSet.has(u.cid) && !(S[u.cid] && S[u.cid].rev) && u.name === c.name &&
            ((u.code === "" && !u.stdin) || (u.code === c.code && (u.stdin || "") === (c.stdin || ""))));
          if (m) { relink(m, c.cid); byCid.set(c.cid, m); f = m; claimed.add(m); redraw = true; }
        }
        const cc = { name: c.name, code: c.code, stdin: c.stdin || "" };
        if (!f) {
          if (files.length >= MAX_TABS) { skipped++; continue; }
          const nf = { id: newFileId(), cid: c.cid, name: uniqueName(c.name, -1), code: cc.code, stdin: cc.stdin };
          files.push(nf); known.add(c.cid); seen[c.cid] = cur(nf);
          const st = S[c.cid] = { cid: c.cid, rev: c.rev, base: cc, cf: null, name: nf.name, code: nf.code, stdin: nf.stdin, t: Date.now() };
          put("files", st); redraw = true; continue;
        }
        const st = S[c.cid] || (S[c.cid] = { cid: c.cid, rev: 0, base: null, cf: null });
        if (c.rev === st.rev && !st.cf) continue;           // nothing new in the cloud
        const loc = cur(f);
        if (same(loc, cc)) { adopt(st, cc, c); continue; }   // same text on both sides
        const dirty = !st.base || !same(loc, st.base);
        if (!dirty || (!st.rev && loc.code === "" && !loc.stdin)) { apply(f, cc); adopt(st, cc, c); continue; }   // only the cloud changed (or this tab is still empty): take the cloud copy
        if (!st.cf || st.cf.cloud.rev !== c.rev) { st.cf = { cloud: c }; put("files", st); }
      }
      if (reload) { shown[0] = null; shown[1] = null; switchTo(active); }
      else if (redraw) { renderTabs(); saveFiles(); }
      if (skipped) toast(skipped + " more tab" + (skipped === 1 ? "" : "s") + " in the cloud. Close a tab to open " + (skipped === 1 ? "it" : "them") + ".");
    }
    async function push() {
      const sendFiles = [], sent = {};
      for (const f of files) {
        if (f.ro || f.un || f.ns || !f.cid) continue;
        const st = S[f.cid];
        if (st && st.cf) continue;
        if (pristine(f) || (st && st.base && same(cur(f), st.base))) continue;
        const c = cur(f); sent[f.cid] = c;
        sendFiles.push({ cid: f.cid, name: c.name, code: c.code, stdin: c.stdin, base: (st && st.rev) || 0 });
      }
      const dels = Object.keys(meta.pend).map((cid) => ({ cid, base: meta.pend[cid] }));
      if (!sendFiles.length && !dels.length) return true;
      const r = await api("/api/files", "PUT", { files: sendFiles, del: dels });
      if (!r.ok) { lastErr = r.j.error || t("sync.err_save", "The cloud did not accept the save."); return false; }
      for (const o of r.j.files || []) {
        const st = S[o.cid]; if (!st) continue;
        st.rev = o.rev; if (sent[o.cid]) st.base = sent[o.cid];
        put("files", st);
      }
      for (const c of r.j.conflicts || []) { const st = S[c.cid]; if (st) { st.cf = { cloud: c.cloud }; put("files", st); } }
      for (const d of dels) delete meta.pend[d.cid];
      saveMeta();
      if ((r.j.kept || []).length) again = true;              // changed elsewhere after it was closed here: the next round opens it again
      return true;
    }
    const vstrip = (v) => ({ id: v.id, t: v.t, kind: v.kind, label: v.label, name: v.name, code: v.code });
    async function pushVersions(cid) {
      const st = S[cid];
      if (!st || !st.rev || files.some((f) => f.cid === cid && (f.un || f.ns))) return true;
      let un = (V[cid] || []).filter((v) => !v.s), dl = meta.vdel[cid] || [];
      if (!un.length && !dl.length) return true;
      while (un.length || dl.length) {
        const batch = []; let size = 0;
        while (un.length && (batch.length === 0 || size + un[0].code.length < 380000) && batch.length < 60) { size += un[0].code.length; batch.push(un.shift()); }
        const r = await api("/api/files?v=" + encodeURIComponent(cid), "PUT", { add: batch.map(vstrip), del: dl });
        if (!r.ok) { lastErr = r.j.error || "The cloud did not accept the versions."; return false; }
        for (const v of batch) { v.s = true; put("versions", v); }
        dl = []; delete meta.vdel[cid]; saveMeta();
        dropRemoteDeleted(cid, r.j.del);
      }
      return true;
    }
    function dropRemoteDeleted(cid, ids) {
      const gone = new Set(ids || []);
      if (!gone.size || !V[cid]) return;
      V[cid] = V[cid].filter((v) => { if (gone.has(v.id)) { del("versions", v.id); return false; } return true; });
    }
    async function pullVersions(cid) {
      if (!user || !navigator.onLine || !(S[cid] && S[cid].rev)) return false;
      let r; try { r = await api("/api/files?v=" + encodeURIComponent(cid), "GET"); } catch { return false; }
      if (!r.ok) return false;
      const have = new Set((V[cid] || []).map((v) => v.id)), mine = new Set(meta.vdel[cid] || []);
      const list = V[cid] || (V[cid] = []);
      for (const v of r.j.versions || []) {
        if (have.has(v.id) || mine.has(v.id)) continue;
        const o = { id: v.id, cid, t: v.t, kind: v.kind, label: v.label || "", name: v.name || "", code: v.code, s: true };
        list.push(o); put("versions", o);
      }
      dropRemoteDeleted(cid, r.j.del);
      thin(cid); capTotal();
      return true;
    }
    async function cycle() {
      const who = user;
      const r = await api("/api/files", "GET");
      if (r.status === 401) { lastErr = t("sync.err_login", "Your login ended. Log in again."); return false; }
      if (!r.ok) { lastErr = r.j.error || t("sync.err_cloud", "The cloud is not available."); return false; }
      if (user !== who) return true;
      mergePull(r.j.files || []);
      if (!(await push())) return false;
      for (const cid of Object.keys(S)) { if (!fileByCid(cid)) continue; if (!(await pushVersions(cid))) return false; }
      return true;
    }
    // B11: tabs from a share link or live session go to the account only after a yes. Asked on Save / Sync Now, never by auto sync.
    async function askShared() {
      const list = files.filter((f) => f.ns && !f.ro && !f.un);
      if (!list.length) return;
      const yes = await uiConfirm(t("sync.consent_text", "These tabs came from a share link or a live session: {names}. Save them to your account too?", { names: list.map((f) => f.name).join(", ") }),
        t("sync.consent_title", "Save shared tabs?"), t("sync.consent_ok", "Save them"), false);
      if (yes) { for (const f of list) delete f.ns; saveFiles(); }
    }
    async function syncNow(o) {
      o = o || {};
      if (!ready) return { ok: false, msg: t("sync.not_ready", "Not ready yet.") };
      if (!user) { if (o.manual) toast(accountsOn() ? t("sync.needs_signin", "Cloud sync needs sign-in.") : t("sync.not_setup", "Cloud sync is not set up on this site.")); return { ok: false, msg: t("sync.log_in_first", "Log in first.") }; }
      if (o.manual || o.consent) await askShared();
      if (busy) { again = true; return { ok: false, msg: t("sync.already", "Already syncing.") }; }
      flush(); clearTimeout(cloudTimer); cloudTimer = 0;
      if (!navigator.onLine) { offlineFlag = true; lastErr = ""; setState(); if (o.manual) toast(window.t("sync.offline_toast", "Offline: it will sync when the connection returns.")); return { ok: false, msg: "Offline." }; }
      busy = true; setState();
      let ok = false;
      try { ok = await cycle(); } catch { ok = false; lastErr = ""; }
      busy = false; offlineFlag = !ok;
      if (ok) { lastErr = ""; lastSync = Date.now(); }
      setState();
      if (again) { again = false; scheduleCloud(800); }
      if (o.manual) toast(ok ? (conflictCids().length ? t("sync.synced_conflict", "Synced, with a conflict to resolve.") : t("sync.synced", "Synced")) : lastErr ? t("sync.failed_why", "Could not sync: {why}", { why: lastErr }) : t("sync.failed_retry", "Could not sync. Will retry."));
      if (!ok) scheduleCloud(30000);
      announce();
      return { ok, msg: lastErr };
    }
    function resetLinks() {                // another account logged in on this browser: nothing is linked to it yet
      for (const cid of Object.keys(S)) { S[cid].rev = 0; S[cid].base = null; S[cid].cf = null; put("files", S[cid]); }
      for (const cid of Object.keys(V)) for (const v of V[cid]) { v.s = false; put("versions", v); }
      meta.pend = {}; meta.vdel = {};
    }
    const announced = new Set();
    function announce() {                 // a new conflict opens the choice by itself, once
      let fresh = false;
      for (const cid of conflictCids()) { const key = cid + ":" + S[cid].cf.cloud.rev; if (!announced.has(key)) { announced.add(key); fresh = true; } }
      if (fresh && !cfDlg.open) openConflicts();
    }
    function userChanged() {
      const u = typeof me === "string" && me ? me : null;
      user = u;
      clearTimeout(cloudTimer); cloudTimer = 0;
      if (!ready) return;
      if (u) {
        if (meta.user && meta.user !== u) resetLinks();
        meta.user = u; saveMeta();
        syncNow({ auto: true });
      }
      setState();
    }
    // The account dialog replaced every tab with the cloud copies.
    function afterReplace(got) {
      for (const cid of Object.keys(S)) if (!got.some((g) => g.cid === cid)) { delete S[cid]; delete seen[cid]; del("files", cid); }
      for (const g of got) {
        const f = fileByCid(g.cid); if (!f) continue;
        const cc = { name: f.name, code: f.code, stdin: f.stdin || "" };
        S[g.cid] = { cid: g.cid, rev: g.rev, base: cc, cf: null, name: cc.name, code: cc.code, stdin: cc.stdin, t: Date.now() };
        seen[g.cid] = cc; put("files", S[g.cid]);
      }
      meta.pend = {}; saveMeta();
      known = new Set(got.map((g) => g.cid)); idsSig = files.map((f) => f.id).join(",") + ",";
      setState();
    }

    /* ----- conflicts ----- */
    const cfDlg = $("cfDlg"), cfList = $("cfList");
    function openConflicts() {
      renderConflicts();
      if (!cfDlg.open) cfDlg.showModal();
    }
    function renderConflicts() {
      const cids = conflictCids();
      cfList.textContent = "";
      if (!cids.length) { if (cfDlg.open) cfDlg.close(); return; }
      for (const cid of cids) {
        const f = fileByCid(cid), st = S[cid], c = st.cf.cloud;
        const box = document.createElement("div"); box.className = "cfItem";
        const h = document.createElement("b"); h.textContent = f.name; box.appendChild(h);
        const p = document.createElement("p"); p.textContent = window.t("hist.cloud_newer", "The cloud copy is newer, and this tab has edits that are not synced. Nothing was overwritten."); box.appendChild(p);
        const row = document.createElement("div"); row.className = "row";
        for (const [how, label, title] of [["mine", t("sync.keep_mine", "Keep mine"), t("sync.keep_mine_hint", "Replace the cloud copy with this tab. The cloud copy stays in the history.")], ["cloud", t("sync.keep_cloud", "Keep cloud"), t("sync.keep_cloud_hint", "Take the cloud copy. Your edits stay in the history.")], ["both", t("sync.keep_both", "Keep both (new tab)"), t("sync.keep_both_hint", "Keep this tab, and open the cloud copy in a new tab.")]]) {
          const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.title = title;
          if (how === "mine") b.className = "primary";
          b.addEventListener("click", async () => { if (await resolve(cid, how)) renderConflicts(); });
          row.appendChild(b);
        }
        box.appendChild(row);
        cfList.appendChild(box);
      }
    }
    async function resolve(cid, how) {
      const st = S[cid], f = fileByCid(cid);
      if (!st || !st.cf || !f) { if (st) st.cf = null; return true; }
      const c = st.cf.cloud, cc = { name: c.name, code: c.code, stdin: c.stdin || "" };
      if (how === "both") {
        if (files.length >= MAX_TABS) { await uiAlert(t("sync.no_room_text", "Close a tab first: {n} tabs are open.", { n: MAX_TABS }), t("sync.no_room", "No room for a new tab")); return false; }
        const [b, e] = splitExt(c.name);
        const nf = { id: newFileId(), cid: newCid(), name: uniqueName((b.slice(0, 40) + "_cloud" + e).slice(0, 60), -1), code: cc.code, stdin: cc.stdin };
        files.push(nf); known.add(nf.cid); seen[nf.cid] = cur(nf);
        S[nf.cid] = { cid: nf.cid, rev: 0, base: null, cf: null, name: nf.name, code: nf.code, stdin: nf.stdin, t: Date.now() }; put("files", S[nf.cid]);
        adopt(st, cc, c);
        renderTabs(); saveFiles();
      } else if (how === "mine") {
        delete f.ns; saveFiles();   // "Keep mine" says yes to the cloud copy
        addVersion(cid, cc.name, cc.code, "cloud", "Cloud copy (replaced by mine)", false);
        adopt(st, cc, c);
      } else {
        addVersion(cid, f.name, f.code, "cloud", "My edits (replaced by cloud)", false);
        const i = files.indexOf(f);
        f.name = cc.name === f.name ? f.name : uniqueName(cc.name, i); f.code = cc.code; f.stdin = cc.stdin;
        seen[cid] = cur(f); adopt(st, cur(f), c);
        shown[0] = null; shown[1] = null; switchTo(active);
      }
      setState(); scheduleCloud(500);
      return true;
    }
    $("cfClose").addEventListener("click", () => cfDlg.close());

    /* ----- history panel ----- */
    const histDlg = window.CronoffLayout.adoptHistory($("histDlg")), histList = $("histList"), histDiff = $("histDiff"), histNote = $("histNote"), histTitle = $("histTitle"), histRestore = $("histRestore"), histDelete = $("histDelete");
    let hist = { cid: "", sel: "", mv: null };
    const KIND = { auto: "Auto", run: "Run", manual: "Saved", restore: "Safety", cloud: "Cloud" };
    function noteText() {
      if (!user) return accountsOn() ? t("hist.note_signin", "Cloud sync needs sign-in. Versions are kept on this device.") : t("hist.note_local", "Versions are kept on this device.");
      if (offlineFlag || !navigator.onLine) return "Offline: versions will sync when the connection returns.";
      return t("hist.note_synced", "Versions sync with your account.");
    }
    function renderHist() {
      const f = fileByCid(hist.cid);
      if (!f) { histDlg.close(); return; }
      histTitle.textContent = window.t("hist.title", "History: {name}", { name: f.name });
      histNote.textContent = noteText();
      const list = (V[hist.cid] || []).slice().reverse();
      if (!list.some((v) => v.id === hist.sel)) hist.sel = list.length ? list[0].id : "";
      const hadRow = histList.contains(document.activeElement);
      histList.textContent = "";
      if (!list.length) {
        const e = document.createElement("p"); e.className = "histEmpty";
        e.textContent = t("hist.none", "No versions yet. They are saved every 5 minutes of editing, after every successful Run, and when you use Save version.");
        histList.appendChild(e);
      }
      for (const v of list) {
        const b = document.createElement("button"); b.type = "button"; b.className = "hv"; b.dataset.id = v.id;
        b.setAttribute("role", "option"); b.setAttribute("aria-selected", String(v.id === hist.sel));
        b.tabIndex = v.id === hist.sel ? 0 : -1;
        const a = document.createElement("span"); a.className = "hvT"; a.textContent = fmt(v.t);
        const k = document.createElement("span"); k.className = "hvK"; k.textContent = KIND[v.kind] || v.kind;
        b.appendChild(a); b.appendChild(k);
        if (v.label) { const l = document.createElement("span"); l.className = "hvL"; l.textContent = v.label; b.appendChild(l); }
        b.addEventListener("click", () => { hist.sel = v.id; renderHist(); });
        histList.appendChild(b);
      }
      histRestore.disabled = histDelete.disabled = !hist.sel;
      if (hadRow) { const on = histList.querySelector('.hv[aria-selected="true"]'); if (on) on.focus({ preventScroll: true }); }
      showDiff();
    }
    function destroyDiff() { if (hist.mv) { try { hist.mv.destroy(); } catch {} hist.mv = null; } histDiff.textContent = ""; }
    function showDiff() {
      destroyDiff();
      const f = fileByCid(hist.cid), v = (V[hist.cid] || []).find((x) => x.id === hist.sel);
      if (!f || !v) return;
      const head = document.createElement("div"); head.className = "histCap";
      const l = document.createElement("span"); l.textContent = window.t("hist.this_version", "This version: {when}", { when: fmt(v.t) + (v.label ? " (" + v.label + ")" : "") });
      const r = document.createElement("span"); r.textContent = window.t("hist.current", "Current code");
      head.appendChild(l); head.appendChild(r); histDiff.appendChild(head);
      const host = document.createElement("div"); host.className = "histMerge mono"; histDiff.appendChild(host);
      const C = window.CM;
      if (!C || !C.MergeView) {          // the editor file did not load: plain text
        const pre = document.createElement("pre"); pre.textContent = v.code; host.appendChild(pre); return;
      }
      const t = C.tags, dark = getComputedStyle(document.documentElement).colorScheme === "dark";
      const hl = C.tagHighlighter([
        { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword, t.modifier, t.self, t.null, t.tagName], class: "tk" },
        { tag: [t.standard(t.variableName), t.function(t.variableName), t.className, t.typeName, t.attributeName, t.macroName, t.namespace, t.labelName], class: "tb" },
        { tag: [t.string, t.regexp, t.special(t.string), t.character, t.attributeValue], class: "ts" },
        { tag: [t.number, t.bool, t.atom, t.color, t.unit, t.escape], class: "tn" },
        { tag: [t.comment], class: "tc" },
      ]);
      const ext = [C.lineNumbers(), C.EditorState.readOnly.of(true), C.EditorView.editable.of(false), C.EditorView.darkTheme.of(dark), C.syntaxHighlighting(hl)];
      const k = langOf(f.name);
      try { if (k && k !== "pl" && C.langs[k]) ext.push(C.langs[k]()); } catch {}
      try {
        hist.mv = new C.MergeView({ a: { doc: v.code, extensions: ext }, b: { doc: f.code, extensions: ext }, parent: host, orientation: "a-b", highlightChanges: true, gutter: true, collapseUnchanged: { margin: 3, minSize: 6 } });
      } catch (e) { console.error(e); const pre = document.createElement("pre"); pre.textContent = v.code; host.appendChild(pre); }
    }
    async function openHistory() {
      const f = files[active];
      if (!f || f.ro) { toast(t("hist.readonly", "Shared read-only tabs have no history.")); return; }
      flush();
      if (!f.cid) return;
      hist.cid = f.cid; hist.sel = "";
      renderHist();
      if (!histDlg.open) histDlg.showModal();
      (histList.querySelector('.hv[aria-selected="true"]') || $("histClose")).focus({ preventScroll: true });
      const cid = f.cid;
      if (await pullVersions(cid)) { if (histDlg.open && hist.cid === cid) renderHist(); }
    }
    histRestore.addEventListener("click", () => {
      const f = fileByCid(hist.cid), v = (V[hist.cid] || []).find((x) => x.id === hist.sel);
      if (!f || !v || f.ro) return;
      if (f.code === v.code) { toast(t("hist.same", "The code is already this version.")); return; }
      addVersion(f.cid, f.name, f.code, "restore", "Before restoring " + fmt(v.t), false);   // the code about to be replaced is saved first
      f.code = v.code;
      shown[0] = null; shown[1] = null; switchTo(active);
      flush();
      toast(window.t("hist.restored", "Restored"));
      renderHist();
    });
    histDelete.addEventListener("click", async () => {
      const v = (V[hist.cid] || []).find((x) => x.id === hist.sel);
      if (!v) return;
      if (!(await uiConfirm(user ? t("hist.delete_account", "This version ({when}) will be deleted here and in your account.", { when: fmt(v.t) }) : t("hist.delete_text", "This version ({when}) will be deleted.", { when: fmt(v.t) }), t("hist.delete_title", "Delete version?"), t("hist.delete_ok", "Delete"), true))) return;
      dropVersion(hist.cid, v.id);
      if (histDlg.open) renderHist();
    });
    $("histSave").addEventListener("click", () => saveVersion());
    $("histClose").addEventListener("click", () => histDlg.close());
    histDlg.addEventListener("close", destroyDiff);
    histList.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const bs = [...histList.querySelectorAll(".hv")], i = bs.indexOf(document.activeElement);
      if (i < 0) return;
      e.preventDefault();
      const n = bs[Math.min(bs.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
      hist.sel = n.dataset.id; renderHist();
      const again = histList.querySelector('.hv[data-id="' + hist.sel + '"]'); if (again) again.focus();
    });
    stat.addEventListener("click", () => { if (conflictCids().length) openConflicts(); else openHistory(); });

    /* ----- wiring ----- */
    window.addEventListener("online", () => { offlineFlag = false; setState(); if (user) syncNow({ auto: true }); });
    window.addEventListener("offline", () => setState());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && user && !busy) syncNow({ auto: true }); });
    window.addEventListener("pagehide", () => { if (timer) flush(); });
    pollTimer = setInterval(() => { if (user && !busy && !timer && document.visibilityState === "visible" && navigator.onLine) syncNow({ auto: true }); }, 60000);

    (async function init() {
      db = await openDb();
      if (db) {
        const [fs, vs, ms] = await Promise.all([idb("files", "readonly", (s) => s.getAll()), idb("versions", "readonly", (s) => s.getAll()), idb("meta", "readonly", (s) => s.get("meta"))]);
        for (const r of fs || []) S[r.cid] = r;
        for (const v of vs || []) (V[v.cid] || (V[v.cid] = [])).push(v);
        for (const cid of Object.keys(V)) V[cid].sort((a, b) => a.t - b.t);
        if (ms && ms.pend && ms.vdel) meta = ms;
        for (const cid of Object.keys(V)) thin(cid);
        capTotal();
      }
      let assigned = false;
      for (const f of files) {
        if (f.ro) continue;
        if (!f.cid || known.has(f.cid)) { f.cid = newCid(); assigned = true; }
        known.add(f.cid); seen[f.cid] = cur(f);
        if (!S[f.cid]) S[f.cid] = { cid: f.cid, rev: 0, base: null, cf: null };
      }
      idsSig = files.filter((f) => !f.ro).map((f) => f.id).join(",") + ",";
      ready = true;
      if (assigned) saveFiles();
      if (early) { early = false; changed(); }
      userChanged();
      setState();
    })();

    return {
      changed, flush, snapshotRun, saveVersion, openHistory, openConflicts, syncNow, userChanged, afterReplace,
      status: () => stat.textContent,
      refresh: setState,
    };
  })();

  /* ---------- Packages: Python (micropip) and JavaScript (npm via esm.sh) ---------- */
  const PYKEY = "cronoff-pypkgs", NPMKEY = "cronoff-npm";
  const loadList = (k) => { try { const a = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(a) ? a.filter((x) => typeof x === "string").slice(0, 100) : []; } catch { return []; } };
  const saveList = (k, a) => { try { localStorage.setItem(k, JSON.stringify(a)); } catch {} };
  let pyPkgs = loadList(PYKEY), npmSaved = loadList(NPMKEY);
  const pkgDlg = $("pkgDlg"), pkgMsg = $("pkgMsg"), pkgListEl = $("pkgList"), npmListEl = $("npmList"), pkgName = $("pkgName"), npmName = $("npmName");
  const pkgWait = {};
  let pkgSeq = 0, pkgBusy = false, pkgInfo = {};
  const pkgNorm = (s) => String(s).toLowerCase().replace(/[-_.]+/g, "-");
  const specName = (s) => pkgNorm(String(s).split(/[\[<>=!~;\s]/)[0]);
  const PY_SPEC = /^[A-Za-z0-9][A-Za-z0-9._-]*(\[[A-Za-z0-9,._ -]+\])?\s*([<>=!~]=?\s*[^\s,]+(\s*,\s*[<>=!~]=?\s*[^\s,]+)*)?$/;
  const NPM_SPEC = /^(@[a-z0-9~._-]+\/)?[a-z0-9~._-]+(@[^\s\/?#%\\]+)?(\/[a-z0-9~._@-]+)*$/i;
  // No "..", and no part that starts with a dot: esm.sh would resolve those to a different address.
  const npmSpecOk = (s) => typeof s === "string" && s.length <= 100 && NPM_SPEC.test(s) && !s.includes("..") && !s.split("/").some((p) => p.startsWith("."));
  const NPM_MAX = 100;   // the same number loadList keeps: the newest names stay
  function npmKeep(spec) {
    if (npmSaved.includes(spec)) return false;
    npmSaved.push(spec); if (npmSaved.length > NPM_MAX) npmSaved.splice(0, npmSaved.length - NPM_MAX);
    saveList(NPMKEY, npmSaved);
    return true;
  }
  function pkgSay(t, ok) { pkgMsg.textContent = t || ""; pkgMsg.className = ok ? "ok" : ""; }
  function pkgLock(on) { pkgBusy = on; for (const id of ["pkgInstall", "pkgRefresh", "npmAdd", "npmClear"]) $(id).disabled = on; pkgDlg.querySelectorAll("li button").forEach((b) => { b.disabled = on; }); }
  function pkgItem(ul, name, note, onRemove) {
    const li = document.createElement("li");
    const a = document.createElement("span"); a.className = "nm"; a.textContent = name; li.appendChild(a);
    if (note) { const n = document.createElement("span"); n.className = "nt"; n.textContent = note; li.appendChild(n); }
    if (onRemove) { const b = document.createElement("button"); b.type = "button"; b.textContent = t("pkg.remove", "Remove"); b.setAttribute("aria-label", t("pkg.remove_named", "Remove {name}", { name: name })); b.disabled = pkgBusy; b.addEventListener("click", onRemove); li.appendChild(b); }
    ul.appendChild(li);
  }
  function renderPy() {
    pkgListEl.replaceChildren();
    const mine = new Set(pyPkgs.map(specName));
    for (const sp of pyPkgs) { const i = pkgInfo[specName(sp)]; pkgItem(pkgListEl, sp, i ? "v" + i.version : "loads on next Run", () => removePy(sp)); }
    const others = Object.keys(pkgInfo).filter((n) => !mine.has(n)).sort().slice(0, 40);
    for (const n of others) pkgItem(pkgListEl, pkgInfo[n].name, "v" + pkgInfo[n].version + " \u00b7 loaded now");
    if (!pkgListEl.children.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = window.t("pkg.none_py", "Nothing installed yet."); pkgListEl.appendChild(li); }
  }
  function renderNpm() {
    npmListEl.replaceChildren();
    for (const sp of npmSaved) pkgItem(npmListEl, sp, "saved for offline");
    if (!npmListEl.children.length) { const li = document.createElement("li"); li.className = "empty"; li.textContent = window.t("pkg.none_npm", "Nothing saved yet. Any module a program imports is saved automatically."); npmListEl.appendChild(li); }
  }
  function npmSeen(spec, ok) {
    if (!ok || !npmSpecOk(spec) || !npmKeep(spec)) return;
    if (pkgDlg.open) renderNpm();
  }
  // Python runner that is free for a package job (starts it when needed).
  async function pySlot() {
    if (!crossOriginIsolated) throw new Error(t("pkg.not_isolated", "This page is not cross-origin isolated, so Python cannot start (see the status bar)."));
    if (!pool.py || !pool.py[0] || !pool.py[0].worker) startRt("py");
    const x = pool.py[0];
    if (x.safe && !x.owner) { x.safe = false; startSlot("py", x); }   // 7d-4b: the Packages window needs a normal runner
    for (let i = 0; i < 720 && x.state !== "ready"; i++) {
      if (x.state === "fail" && (x.tries || 0) > 5) throw new Error("Python could not start: " + String(x.error || "").split("\n")[0].slice(0, 150));
      if (i === 0) pkgSay(t("pkg.starting", "Starting Python ..."));
      await new Promise((r) => setTimeout(r, 250));
    }
    if (x.state !== "ready") throw new Error("Python did not start in time. Check the status bar at the top.");
    if (x.owner) throw new Error(t("pkg.busy", "Python is running a program right now. Wait for it to finish or press Stop, then try again."));
    return x;
  }
  async function pkgOp(msg) {
    const x = await pySlot();
    const id = "p" + (++pkgSeq);
    x.owner = "pkg";
    const w = x.worker;
    try {
      return await new Promise((resolve, reject) => {
        const t = setTimeout(() => {
          delete pkgWait[id];
          if (x.worker === w) { startSlot("py", x); updateUI(); }   // the old worker is still busy with this job: replace it before anything else can use it
          reject(new Error("Timed out after 3 minutes. Check your connection and try again."));
        }, 180000);
        pkgWait[id] = { log: (s) => pkgSay(s), done: (m) => { clearTimeout(t); resolve(m); } };
        x.worker.postMessage(Object.assign({ type: "pkg", id }, msg));
      });
    } finally { if (x.owner === "pkg") x.owner = null; pump(); }
  }
  function absorb(list) { pkgInfo = {}; for (const p of list || []) pkgInfo[pkgNorm(p.name)] = p; }
  async function pkgRun(job) {
    if (pkgBusy) return;
    pkgLock(true);
    try { await job(); } catch (e) { pkgSay(String((e && e.message) || e)); }
    pkgLock(false); renderPy(); renderNpm();
  }
  $("pkgInstall").addEventListener("click", () => {
    const spec = pkgName.value.trim();
    if (!PY_SPEC.test(spec) || spec.length > 100) { pkgSay(t("pkg.need_name", "Type a package name, for example requests or numpy==1.26.4.")); return; }
    pkgRun(async () => {
      pkgSay(t("pkg.working", "Working ..."));
      const r = await pkgOp({ action: "install", spec });
      if (r.error) { pkgSay(r.error); return; }
      absorb(r.list);
      const i = pyPkgs.findIndex((x) => specName(x) === specName(spec));
      if (i >= 0) pyPkgs[i] = spec; else pyPkgs.push(spec);
      saveList(PYKEY, pyPkgs);
      pkgName.value = "";
      pkgSay(t("pkg.installed", "Installed {name}. It loads in every Python run now, and works offline once downloaded.", { name: spec }), true);
    });
  });
  pkgName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("pkgInstall").click(); } });
  function removePy(spec) {
    pkgRun(async () => {
      pyPkgs = pyPkgs.filter((x) => x !== spec); saveList(PYKEY, pyPkgs);
      try { const r = await pkgOp({ action: "remove", spec }); if (!r.error) absorb(r.list); } catch (e) {}   // best effort: the list is what counts
      pkgSay(t("pkg.removed", "Removed {name}.", { name: spec }), true);
    });
  }
  $("pkgRefresh").addEventListener("click", () => pkgRun(async () => {
    const r = await pkgOp({ action: "list" });
    if (r.error) { pkgSay(r.error); return; }
    absorb(r.list); pkgSay("");
  }));
  // Throwaway worker: loads one module so esm.sh and the service worker save it. Loading a package runs its top-level code,
  // so this worker is a safe-mode one (safe-worker.js): no saved data, no other tabs, none of this site's API.
  function npmPreload(spec) {
    return new Promise((res) => {
      const src = $("w-safe").textContent + "\nimport(" + JSON.stringify("https://esm.sh/" + spec) + ").then(()=>postMessage({ok:true}),(e)=>postMessage({ok:false,error:String((e&&e.message)||e)}))";
      let w, url, timer;
      const done = (r) => { clearTimeout(timer); if (w) w.terminate(); if (url) URL.revokeObjectURL(url); res(r); };
      try {
        url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
        w = new Worker("safe-worker.js");
      } catch (e) { done({ ok: false, error: String(e.message || e) }); return; }
      timer = setTimeout(() => done({ ok: false, error: "Timed out after 30 seconds." }), 30000);
      w.onmessage = (ev) => done({ ok: !!(ev.data && ev.data.ok === true), error: String((ev.data && ev.data.error) || "") });
      w.onerror = () => done({ ok: false, error: "The module could not be loaded." });
      w.postMessage({ cronoffBoot: url });
    });
  }
  $("npmAdd").addEventListener("click", () => {
    const spec = npmName.value.trim();
    if (!npmSpecOk(spec)) { pkgSay(t("pkg.need_npm", "Type an npm package name, for example lodash or dayjs@1.11.10.")); return; }
    pkgRun(async () => {
      pkgSay(t("pkg.loading_npm", "Loading {name} from esm.sh ...", { name: spec }));
      const r = await npmPreload(spec);
      if (!r.ok) { pkgSay(navigator.onLine ? "Cannot load \"" + spec + "\" from esm.sh: " + String(r.error || "").slice(0, 200) : "You are offline, and \"" + spec + "\" was not saved yet."); return; }
      npmKeep(spec);
      npmName.value = "";
      pkgSay(t("pkg.saved_npm", "Saved {name}. It now works offline.", { name: spec }), true);
    });
  });
  npmName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("npmAdd").click(); } });
  $("npmClear").addEventListener("click", () => pkgRun(async () => {
    try { await caches.delete("cronoff-esm-v1"); } catch (e) {}
    npmSaved = []; saveList(NPMKEY, npmSaved);
    pkgSay(t("pkg.forgot", "Forgot all saved modules. They download again the next time they are used."), true);
  }));
  function pkgTab(js) {
    $("pkgPy").hidden = js; $("pkgJs").hidden = !js;
    $("pkgTabPy").setAttribute("aria-pressed", String(!js)); $("pkgTabJs").setAttribute("aria-pressed", String(js));
    pkgSay("");
  }
  $("pkgTabPy").addEventListener("click", () => pkgTab(false));
  $("pkgTabJs").addEventListener("click", () => pkgTab(true));
  $("pkgBtn").addEventListener("click", () => { renderPy(); renderNpm(); const k = curKey(); pkgTab(k === "js" || k === "ts"); pkgDlg.showModal(); });
  $("pkgClose").addEventListener("click", () => pkgDlg.close());

  /* ---------- Phase 6: local files: a real folder (File System Access API) or copy mode ---------- */
  // Real folder: Chrome / Edge / Opera on a computer (showDirectoryPicker). Everywhere else (Android Chrome, Firefox, Safari) = copy mode:
  // "Open files" makes copies in tabs, and you save them with Download file / Download all as zip.
  // A tab opened from a folder has src "folder" + path ("pkg/mod.py"); a tab opened with Open files has src "file". saved = the text last written / downloaded / read.
  window.CronoffFS = (() => {
    const HAS_FSA = typeof window.showDirectoryPicker === "function" && window.isSecureContext !== false;
    const HIDE = new Set([".git", "node_modules", "__pycache__", ".DS_Store", "Thumbs.db", ".venv"]);   // not shown, not mounted for Python
    const MAX_OPEN = 2 * 1024 * 1024, MAX_MOUNT_FILES = 400, MAX_MOUNT_BYTES = 24 * 1024 * 1024;
    const OPENKEY = "cronoff-fs-open";
    let root = null, rootName = "", pending = null, perm = "none", tree = null, sel = "", busy = false, say_t = 0;
    const mcache = new Map();   // path -> { mt, size, u8 }: folder files already read (re-read only when they changed on disk)

    /* ----- small helpers ----- */
    function say(msg) {
      statusEl.textContent = msg;
      clearTimeout(say_t);
      say_t = setTimeout(() => { try { updateUI(); } catch {} }, 3200);
    }
    function whyFs(e, name) {
      const n = e && e.name;
      if (n === "NotAllowedError" || n === "SecurityError") return (name ? window.t("fs.denied_named", "The browser did not give access to \"{name}\". Press Allow access in the Files sidebar.", { name }) : window.t("fs.denied", "The browser did not give access to the folder. Press Allow access in the Files sidebar."));
      if (n === "NotFoundError") return name ? t("fs.gone", "\"{name}\" is no longer in the folder.", { name }) : t("fs.gone_file", "The file is no longer in the folder.");
      if (n === "NoModificationAllowedError" || n === "InvalidStateError") return name ? window.t("fs.locked", "\"{name}\" is locked or read-only (another program may be using it).", { name }) : window.t("fs.locked_file", "The file is locked or read-only (another program may be using it).");
      if (n === "QuotaExceededError") return t("fs.disk_full", "The disk is full.");
      if (n === "TypeMismatchError") return t("fs.swap", "A file and a folder cannot swap places.");
      return String((e && e.message) || e);
    }
    const validName = (s) => !!s && s.length <= 120 && !/[\\/:*?"<>|\x00-\x1f]/.test(s) && s !== "." && s !== ".." && !/[ .]$/.test(s);
    const cleanPath = (p) => (typeof p === "string" && p && p.length < 400 && !p.includes("\0") && !p.startsWith("/") && p.split("/").every((x) => x && x !== "." && x !== ".." && !HIDE.has(x)) ? p : null);
    const dirOf = (p) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");
    const tabOf = (path) => files.findIndex((f) => f.src === "folder" && f.path === path);
    const under = (p, base) => p === base || p.startsWith(base + "/");
    const isText = (u8) => { const n = Math.min(u8.length, 8192); for (let i = 0; i < n; i++) if (u8[i] === 0) return false; return true; };
    function decode(u8) {
      if (u8.length > MAX_OPEN || !isText(u8)) return null;
      try { return new TextDecoder("utf-8", { fatal: true }).decode(u8); } catch { return null; }
    }
    const askName = (text, title, value, hint) => uiDialog({ text, title, input: hint || window.t("dlg.name", "Name"), value: value || "", ok: "OK", cancel: window.t("dlg.cancel", "Cancel") }).then((r) => (r.ok ? r.value.trim() : null));

    /* ----- remembered folder (IndexedDB) ----- */
    const idb = () => new Promise((res, rej) => { const r = indexedDB.open("cronoff-fs", 1); r.onupgradeneeded = () => r.result.createObjectStore("h"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction("h").objectStore("h").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
    async function idbPut(k, v) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction("h", "readwrite"); t.objectStore("h").put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
    async function idbDel(k) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction("h", "readwrite"); t.objectStore("h").delete(k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }
    const queryPerm = async (h) => { try { return await h.queryPermission({ mode: "readwrite" }); } catch { return "denied"; } };
    const askPerm = async (h) => { try { return await h.requestPermission({ mode: "readwrite" }); } catch { return "denied"; } };

    /* ----- the tree ----- */
    const mkNode = (handle, path, kind, parent) => ({ name: handle.name, path, kind, handle, parent, children: null, open: false });
    async function loadDir(node) {
      const kids = [];
      for await (const [name, h] of node.handle.entries()) {
        if (HIDE.has(name)) continue;
        kids.push({ name, path: node.path ? node.path + "/" + name : name, kind: h.kind, handle: h, parent: node, children: null, open: false });
      }
      kids.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "directory" ? -1 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
      const old = new Map((node.children || []).map((c) => [c.name, c]));
      for (const k of kids) { const o = old.get(k.name); if (o && o.kind === k.kind) { k.open = o.open; k.children = o.children; } }
      node.children = kids;
    }
    async function reloadOpen(node) {
      await loadDir(node);
      for (const c of node.children) if (c.kind === "directory" && c.open) await reloadOpen(c);
    }
    function findNode(path) {
      if (!tree) return null;
      if (!path) return tree;
      let n = tree;
      for (const part of path.split("/")) { n = (n.children || []).find((c) => c.name === part); if (!n) return null; }
      return n;
    }
    const selDir = () => { const n = findNode(sel); return !n ? tree : n.kind === "directory" ? n : n.parent || tree; };

    /* ----- opening a folder ----- */
    async function setRoot(h, quiet) {
      root = h; rootName = h.name; pending = null; perm = "granted"; mcache.clear(); sel = "";
      tree = mkNode(h, "", "directory", null); tree.open = true;
      try { await loadDir(tree); } catch (e) { await uiAlert(whyFs(e), t("fs.read_failed_title", "Could not read the folder")); }
      render(); renderTabs();
      if (!quiet) say(t("fs.opened", "Opened folder {name}", { name: rootName }));
    }
    function detachAll() {
      let n = 0;
      for (const f of files) if (f.src === "folder") { f.src = undefined; f.path = undefined; f.saved = undefined; f.mtime = undefined; n++; }
      return n;
    }
    async function openFolder() {
      if (!HAS_FSA) { openFiles(); return; }
      let h;
      try { h = await window.showDirectoryPicker({ mode: "readwrite", id: "cronoff" }); }
      catch (e) { if (!e || e.name !== "AbortError") await uiAlert(whyFs(e), t("fs.open_failed_title", "Could not open the folder")); return; }
      const prev = root || (pending && pending.handle);
      let same = false;
      try { same = !!prev && (await h.isSameEntry(prev)); } catch {}
      if (prev && !same) {
        const dirty = files.filter((f) => f.src === "folder" && isDirty(f)).length;
        if (dirty && !(await uiConfirm(window.t("fs.dirty_switch", "Tabs with unsaved changes from the old folder: {n}. They stay open as loose copies.", { n: dirty }), t("fs.another_title", "Open another folder?"), t("fs.open_it", "Open it"), true))) return;
        detachAll();
      }
      try { await idbPut("root", { handle: h, name: h.name }); } catch {}
      await setRoot(h);
      showSide(true);
      saveFiles();
    }
    async function closeFolder() {
      if (!root && !pending) { say(t("fs.no_folder_open", "No folder is open.")); return; }
      const dirty = files.filter((f) => f.src === "folder" && isDirty(f)).length;
      if (dirty && !(await uiConfirm(window.t("fs.dirty_close", "Tabs with unsaved changes: {n}. They stay open as loose copies and are not written to the folder.", { n: dirty }), t("fs.close_title", "Close the folder?"), window.t("ui.close_folder", "Close folder"), true))) return;
      detachAll();
      root = null; pending = null; tree = null; perm = "none"; sel = ""; mcache.clear();
      try { await idbDel("root"); } catch {}
      saveFiles(); render(); renderTabs();
      say(t("fs.closed", "Folder closed"));
    }
    async function reconnect() {          // one click after a reload: ask the browser again for the remembered folder
      if (!pending) return;
      const p = await askPerm(pending.handle);
      if (p !== "granted") { say(t("fs.no_access_given", "Access was not given.")); return; }
      try { await setRoot(pending.handle); } catch (e) { await uiAlert(whyFs(e), t("fs.open_failed_title", "Could not open the folder")); }
    }
    async function forget() {
      pending = null;
      try { await idbDel("root"); } catch {}
      detachAll(); saveFiles(); render(); renderTabs();
    }
    async function ensureWrite(ask) {
      if (!root) return false;
      let p = await queryPerm(root);
      if (p !== "granted" && ask) p = await askPerm(root);
      perm = p; render();
      return p === "granted";
    }
    async function handleAt(path, create) {          // the file handle at a path inside the folder
      const parts = path.split("/");
      let d = root;
      for (let i = 0; i < parts.length - 1; i++) d = await d.getDirectoryHandle(parts[i], { create });
      return d.getFileHandle(parts[parts.length - 1], { create });
    }
    const outText = (f) => (f.eol === "\r\n" ? f.code.replace(/\n/g, "\r\n") : f.code);

    /* ----- tabs <-> files ----- */
    async function openNode(node) {
      const i = tabOf(node.path);
      if (i >= 0) { switchTo(i); return; }
      if (files.length >= MAX_TABS) { await uiAlert(window.t("fs.tabs_full", "Open tabs: {n}. Close one, then open this file.", { n: MAX_TABS }), t("fs.too_many", "Too many tabs")); return; }
      let file, u8;
      try { file = await node.handle.getFile(); if (file.size > MAX_OPEN) throw new Error("big"); u8 = new Uint8Array(await file.arrayBuffer()); }
      catch (e) { await uiAlert(e && e.message === "big" ? window.t("fs.too_big", "\"{name}\" is larger than 2 MB, so it does not open in the editor.", { name: node.name }) : whyFs(e, node.name), t("fs.open_file_failed", "Could not open")); return; }
      let text = decode(u8);
      if (text === null) { await uiAlert(window.t("fs.binary", "\"{name}\" is a binary file, so it does not open in the editor. Python can still read it with open() when you run a program.", { name: node.name }), t("fs.cannot_open", "Cannot open")); return; }
      const eol = /\r\n/.test(text) ? "\r\n" : "\n";
      if (eol === "\r\n") text = text.replace(/\r\n/g, "\n");
      files.push({ id: newFileId(), name: files.some((f) => f.src === "folder" && f.name === node.name) ? node.path : node.name, code: text, stdin: "", src: "folder", path: node.path, saved: text, eol, mtime: file.lastModified });
      switchTo(files.length - 1);
      if (isNarrow()) showSide(false);
    }
    async function saveTab(f) {
      if (!f || f.src !== "folder") return false;
      if (!root) {
        if (pending) { showSide(true); await uiAlert(window.t("fs.perm_save", "The folder \"{name}\" needs your permission again. Press Allow access in the Files sidebar, then save.", { name: pending.name }), window.t("fs.allow_first", "Allow access first")); }
        else await uiAlert(t("fs.folder_not_open", "The folder for this file is not open. Use Open Folder."), t("fs.no_folder", "No folder"));
        return false;
      }
      if (!(await ensureWrite(true))) { await uiAlert(t("fs.no_write", "The browser did not give write access to the folder. Press Allow access in the Files sidebar and try again."), t("fs.not_saved", "Not saved")); return false; }
      try {
        let fh = null;
        try { fh = await handleAt(f.path, false); } catch (e) { if (!e || e.name !== "NotFoundError") throw e; }
        if (fh && f.mtime) {
          const cur = await fh.getFile();
          if (cur.lastModified !== f.mtime && !(await uiConfirm(window.t("fs.changed", "\"{name}\" was changed outside Cronoff after you opened it. Replace it with this tab?", { name: f.path }), window.t("fs.changed_title", "File changed on disk"), window.t("fs.overwrite", "Overwrite"), true))) return false;
        }
        if (!fh) fh = await handleAt(f.path, true);
        const w = await fh.createWritable();
        await w.write(outText(f));
        await w.close();
        f.saved = f.code; f.mtime = (await fh.getFile()).lastModified;
        mcache.delete(f.path);
        saveFiles(); updateDots(); render();
        say(t("fs.saved", "Saved {name}", { name: f.path }));
        return true;
      } catch (e) { await uiAlert(whyFs(e, f.path), window.t("fs.not_saved", "Not saved")); return false; }
    }
    async function saveAll() {
      if (root) {
        const list = files.filter((f) => f.src === "folder" && isDirty(f));
        if (!list.length) { say(t("fs.nothing_to_save", "Nothing to save: no tab has unsaved changes.")); return; }
        let n = 0;
        for (const f of list) if (await saveTab(f)) n++;
        say(t("fs.saved_n", "Saved {n} of {total} files to the folder", { n: n, total: list.length }));
        return;
      }
      if (pending) { showSide(true); say(window.t("fs.press_allow", "Press Allow access for \"{name}\" first.", { name: pending.name })); return; }
      await downloadZip();
    }
    function markSaved(f) { if (f && f.src) { f.saved = f.code; saveFiles(); updateDots(); render(); } }

    /* ----- new file / folder, rename, delete (inside the opened folder) ----- */
    async function needWrite() {
      if (!root) { showSide(true); await uiAlert(HAS_FSA ? t("fs.open_first", "Open a folder first (Open folder).") : t("fs.no_support", "This browser cannot edit real folders. Use Open files, then Download."), t("fs.no_folder", "No folder")); return false; }
      if (!(await ensureWrite(true))) { await uiAlert(t("fs.no_write", "The browser did not give write access to the folder. Press Allow access in the Files sidebar and try again."), t("fs.no_access", "No access")); return false; }
      return true;
    }
    async function exists(dirHandle, name) {
      try { await dirHandle.getFileHandle(name); return true; } catch {}
      try { await dirHandle.getDirectoryHandle(name); return true; } catch {}
      return false;
    }
    async function newEntry(kind, dirNode) {
      if (!(await needWrite())) return;
      dirNode = dirNode || selDir();
      const where = dirNode.path || rootName;
      const nm = await askName(kind === "file" ? window.t("folder.new_file_in", "New file in {where}", { where }) : window.t("folder.new_folder_in", "New folder in {where}", { where }), kind === "file" ? window.t("ui.new_file", "New file") : window.t("ui.new_folder", "New folder"), "", kind === "file" ? window.t("folder.file_hint", "File name, for example hello.py") : window.t("folder.folder_name", "Folder name"));
      if (nm === null) return;
      if (!validName(nm)) { await uiAlert(window.t("folder.bad_name", "That name cannot be used. Avoid  / \\ : * ? \" < > |  and names that end with a space or a dot."), window.t("folder.bad_name_title", "Invalid name")); return; }
      try {
        if (await exists(dirNode.handle, nm)) { await uiAlert(t("fs.exists_in", "\"{name}\" already exists in {where}.", { name: nm, where }), t("fs.already", "Already there")); return; }
        if (kind === "file") await dirNode.handle.getFileHandle(nm, { create: true });
        else await dirNode.handle.getDirectoryHandle(nm, { create: true });
        dirNode.open = true;
        await loadDir(dirNode);
        const node = (dirNode.children || []).find((c) => c.name === nm);
        sel = node ? node.path : sel;
        render();
        if (node && kind === "file") await openNode(node);
      } catch (e) { await uiAlert(whyFs(e, nm), t("fs.create_failed", "Could not create")); }
    }
    async function copyDir(src, dst) {
      for await (const [name, h] of src.entries()) {
        if (h.kind === "directory") await copyDir(h, await dst.getDirectoryHandle(name, { create: true }));
        else { const w = await (await dst.getFileHandle(name, { create: true })).createWritable(); await w.write(await h.getFile()); await w.close(); }
      }
    }
    async function renameNode(node, preset) {
      if (!node || !node.parent) return;
      if (!(await needWrite())) return;
      const nm = preset || (await askName(t("fs.rename_named", "Rename {name}", { name: node.name }), t("fs.rename", "Rename"), node.name, t("fs.new_name", "New name")));
      if (nm === null || nm === node.name) return;
      if (!validName(nm)) { await uiAlert(window.t("folder.bad_name", "That name cannot be used. Avoid  / \\ : * ? \" < > |  and names that end with a space or a dot."), window.t("folder.bad_name_title", "Invalid name")); return; }
      const parent = node.parent, oldPath = node.path, newPath = parent.path ? parent.path + "/" + nm : nm;
      try {
        if (await exists(parent.handle, nm)) { await uiAlert(t("fs.exists_here", "\"{name}\" already exists in this folder.", { name: nm }), t("fs.already", "Already there")); return; }
        if (node.kind === "directory" && !(await uiConfirm(window.t("fs.rename_dir_text", "Renaming a folder copies everything in \"{name}\" to \"{to}\", then removes the old folder. Big folders take a while.", { name: node.name, to: nm }), t("fs.rename_dir_title", "Rename folder?"), t("fs.rename", "Rename"), false))) return;
        let moved = false;
        try { if (typeof node.handle.move === "function") { await node.handle.move(nm); moved = true; } } catch {}
        if (!moved) {
          if (node.kind === "directory") { await copyDir(node.handle, await parent.handle.getDirectoryHandle(nm, { create: true })); await parent.handle.removeEntry(node.name, { recursive: true }); }
          else { const w = await (await parent.handle.getFileHandle(nm, { create: true })).createWritable(); await w.write(await node.handle.getFile()); await w.close(); await parent.handle.removeEntry(node.name); }
        }
        mcache.clear();
        files.forEach((f, i) => {
          if (f.src !== "folder" || !under(f.path, oldPath)) return;
          f.path = newPath + f.path.slice(oldPath.length); f.mtime = undefined;
          if (f.path === newPath) f.name = files.some((g, j) => j !== i && g.src === "folder" && g.name === nm) ? newPath : nm;
        });
        sel = newPath;
        await loadDir(parent);
        saveFiles(); render(); renderTabs(); updatePaneHeads(); refresh(); syncLang();
      } catch (e) { await uiAlert(whyFs(e, node.name), t("fs.rename_failed", "Could not rename")); }
    }
    async function renameTab(f, nm) {       // the tab label was edited: rename the real file too
      const node = findNode(f.path);
      if (!root || !node) { await uiAlert(window.t("fs.rename_closed", "The folder is not open, so the file cannot be renamed. Use Allow access or Open Folder."), t("fs.not_renamed", "Not renamed")); renderTabs(); return; }
      await renameNode(node, nm);
      renderTabs();
    }
    async function deleteNode(node) {
      if (!node || !node.parent) return;
      if (!(await needWrite())) return;
      const msg = node.kind === "directory" ? window.t("folder.delete_dir", "Delete the folder \"{name}\" and everything inside it from your disk? This cannot be undone.", { name: node.name }) : window.t("folder.delete_file", "Delete \"{name}\" from your disk? This cannot be undone.", { name: node.name });
      if (!(await uiConfirm(msg, node.kind === "directory" ? window.t("folder.delete_dir_title", "Delete folder?") : window.t("folder.delete_file_title", "Delete file?"), window.t("hist.delete_ok", "Delete"), true))) return;
      try {
        await node.parent.handle.removeEntry(node.name, { recursive: node.kind === "directory" });
        mcache.clear();
        let kept = 0;
        for (const f of files) if (f.src === "folder" && under(f.path, node.path)) { f.src = undefined; f.path = undefined; f.saved = undefined; f.mtime = undefined; kept++; }
        if (under(sel, node.path)) sel = node.parent.path;
        await loadDir(node.parent);
        saveFiles(); render(); renderTabs();
        say(kept ? window.t("fs.deleted_kept", "Deleted {name}. Its tab stays open as a loose copy.", { name: node.name }) : window.t("fs.deleted", "Deleted {name}", { name: node.name }));
      } catch (e) { await uiAlert(whyFs(e, node.name), t("fs.delete_failed", "Could not delete")); }
    }
    async function refreshTree() {
      if (!tree) return;
      try { await reloadOpen(tree); } catch (e) { await uiAlert(whyFs(e), t("fs.read_failed_title", "Could not read the folder")); }
      render();
    }

    /* ----- copy mode: Open files, Download file, Download all as zip ----- */
    function openFiles() { const inp = $("fsInput"); inp.value = ""; inp.click(); }
    async function filesChosen(list) {
      const skipped = [];
      let last = -1;
      for (const file of list) {
        if (files.length >= MAX_TABS) { skipped.push(file.name + " (" + MAX_TABS + " tabs are open)"); continue; }
        let text = null;
        try { if (file.size <= MAX_OPEN) text = decode(new Uint8Array(await file.arrayBuffer())); } catch {}
        if (text === null) { skipped.push(window.t("fs.skip_reason", "{name} (binary or over 2 MB)", { name: file.name })); continue; }
        const eol = /\r\n/.test(text) ? "\r\n" : "\n";
        if (eol === "\r\n") text = text.replace(/\r\n/g, "\n");
        files.push({ id: newFileId(), name: uniqueName(cleanName(file.name, file.name) || "file.txt", -1), code: text, stdin: "", src: "file", saved: text, eol });
        last = files.length - 1;
      }
      if (last >= 0) { switchTo(last); if (isNarrow()) showSide(false); }
      if (skipped.length) await uiAlert(window.t("fs.not_opened", "Not opened:") + "\n" + skipped.join("\n"), window.t("fs.skipped_title", "Some files were skipped"));
    }
    function saveBlob(name, blob) {
      if (window.cronoffAndroid) {
        blob.arrayBuffer().then((buf) => {
          const u8 = new Uint8Array(buf); let bin = "";
          for (let i = 0; i < u8.length; i += 8192) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
          try { window.cronoffAndroid.save(name, blob.type || "application/octet-stream", btoa(bin)); } catch {}
        });
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
    function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
    function makeZip(entries) {            // stored (no compression) zip, built here so it works offline with no library
      const enc = new TextEncoder(), parts = [], central = [], now = new Date();
      const dt = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), dd = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
      let off = 0;
      for (const e of entries) {
        const nm = enc.encode(e.name), crc = crc32(e.data), sz = e.data.length;
        const lh = new DataView(new ArrayBuffer(30));
        lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true);
        lh.setUint32(14, crc, true); lh.setUint32(18, sz, true); lh.setUint32(22, sz, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
        parts.push(new Uint8Array(lh.buffer), nm, e.data);
        const ch = new DataView(new ArrayBuffer(46));
        ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true);
        ch.setUint32(16, crc, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
        central.push(new Uint8Array(ch.buffer), nm);
        off += 30 + nm.length + sz;
      }
      let csz = 0; for (const p of central) csz += p.length;
      const end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, csz, true); end.setUint32(16, off, true);
      return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]), { type: "application/zip" });
    }
    async function downloadZip() {
      const enc = new TextEncoder(), used = new Set(), entries = [];
      files.forEach((f, i) => {
        let nm = f.src === "folder" && f.path ? f.path : f.name;
        if (used.has(nm.toLowerCase())) { const [b, e] = splitExt(nm); let n = 2; while (used.has((b + "_" + n + e).toLowerCase())) n++; nm = b + "_" + n + e; }
        used.add(nm.toLowerCase());
        entries.push({ name: nm, data: enc.encode(i === active ? codeEl.value : outText(f)), f });
      });
      saveBlob("cronoff-files.zip", makeZip(entries));
      entries.forEach((e) => { if (e.f.src === "file") e.f.saved = e.f.code; });
      saveFiles(); updateDots(); render();
      say(window.t("fs.downloaded_zip", "Downloaded cronoff-files.zip. Files: {n}", { n: entries.length }));
    }
    function downloadFile() {
      const f = files[active];
      $("download").click();
      if (f && f.src === "file") markSaved(f);
    }

    /* ----- Python: mount the folder before Run, sync changes back after ----- */
    const mountable = () => !!root && perm === "granted";
    async function snapshot() {
      if (!root || (await queryPerm(root)) !== "granted") { perm = root ? "prompt" : "none"; render(); return null; }
      perm = "granted";
      const out = []; let nbytes = 0, skipped = 0;
      async function walk(dir, prefix) {
        for await (const [name, h] of dir.entries()) {
          if (HIDE.has(name)) continue;
          const p = prefix ? prefix + "/" + name : name;
          if (h.kind === "directory") { await walk(h, p); continue; }
          if (out.length >= MAX_MOUNT_FILES) { skipped++; continue; }
          const f = await h.getFile();
          if (f.size > MAX_OPEN || nbytes + f.size > MAX_MOUNT_BYTES) { skipped++; continue; }
          let c = mcache.get(p);
          if (!c || c.mt !== f.lastModified || c.size !== f.size) { c = { mt: f.lastModified, size: f.size, u8: new Uint8Array(await f.arrayBuffer()) }; mcache.set(p, c); }
          nbytes += f.size;
          out.push({ name: p, data: c.u8 });
        }
      }
      await walk(root, "");
      return { files: out, skipped };
    }
    async function applySync(changes, tabId, skipped) {      // files the Python program wrote: save them into the folder
      if (!root || !(await ensureWrite(false))) { if (tabId) write(window.t("term.not_connected", "[The program wrote files ({n}), but the folder is not connected, so nothing was saved to it. Press Allow access in the Files sidebar and run again.]", { n: changes.length }) + "\n", "info", tabId); return; }
      const done = [];
      for (const c of changes) {
        const p = cleanPath(c.name);
        if (!p || p.split("/").some((s) => HIDE.has(s))) continue;
        try {
          const fh = await handleAt(p, true);
          const w = await fh.createWritable(); await w.write(c.data); await w.close();
          mcache.delete(p); done.push(p);
          const i = tabOf(p);
          if (i >= 0) {
            const f = files[i], u8 = c.data instanceof Uint8Array ? c.data : new Uint8Array(c.data), text = decode(u8);
            f.mtime = (await fh.getFile()).lastModified;
            if (text !== null && !isDirty(f)) {
              f.code = text.replace(/\r\n/g, "\n"); f.saved = f.code;
              for (let n = 0; n < 2; n++) if (pane[n] === i) { shown[n] = null; loadPane(n); }
              refresh();
            }
          }
        } catch (e) { if (tabId) write(window.t("term.save_failed", "[Could not save {name} to the folder: {error}]", { name: p, error: whyFs(e, p) }) + "\n", "err", tabId); }
      }
      if (done.length) {
        try { await reloadOpen(tree); } catch {}
        saveFiles(); updateDots(); render();
        if (tabId) write(window.t("term.saved_list", "[Saved to the folder ({n}): {list}]", { n: done.length, list: done.slice(0, 5).join(", ") + (done.length > 5 ? ", ..." : "") }) + "\n", "info", tabId);
      }
      if (skipped && tabId) write(window.t("term.too_big", "[Files too big to copy back (limit 2 MB each): {n}]", { n: skipped }) + "\n", "info", tabId);
    }

    /* ----- the sidebar ----- */
    const sideEl = $("fsSide"), treeEl = $("fsTree"), btnEl = $("fsBtn");
    function showSide(on) {
      document.body.classList.toggle("fs-open", !!on);
      btnEl.setAttribute("aria-expanded", String(!!on));
      try { localStorage.setItem(OPENKEY, on ? "1" : "0"); } catch {}
      try { applyLayout(); } catch {}
    }
    const sideOpen = () => document.body.classList.contains("fs-open");
    function modeText() {
      if (!HAS_FSA) return window.t("fs.mode_copy", "Mode: copy only. This browser cannot open folders, so files you open here are copies. Save them with Download file or Download all as zip.");
      if (root) return perm === "granted" ? window.t("fs.mode_real", "Mode: real folder. Ctrl+S writes straight into \"{name}\" on your disk.", { name: rootName }) : window.t("fs.mode_blocked", "Mode: real folder \"{name}\", but the browser needs your permission again. Press Allow access.", { name: rootName });
      if (pending) return window.t("fs.mode_pending", "Mode: real folder. \"{name}\" was open last time: press Allow access to use it again.", { name: pending.name });
      return window.t("fs.mode_none", "Mode: real folder. Open a folder to edit its files on your disk. Python programs can import the other .py files in it.");
    }
    function dotEl(f) {
      const u = document.createElement("span");
      u.className = "udot"; u.title = t("tab.unsaved", "Unsaved changes"); u.setAttribute("role", "img"); u.setAttribute("aria-label", u.title);
      return u;
    }
    function rowEl(label, depth, o) {
      const r = document.createElement("div");
      r.className = "fsRow" + (o.cur ? " cur" : "") + (o.sel ? " sel" : "");
      r.style.setProperty("--d", depth);
      r.setAttribute("role", "treeitem"); r.tabIndex = o.first ? 0 : -1;
      r.setAttribute("aria-level", String(depth + 1)); r.setAttribute("aria-selected", o.sel ? "true" : "false");
      if (o.dir) r.setAttribute("aria-expanded", o.open ? "true" : "false");
      const ic = document.createElement("span"); ic.className = "ic"; ic.setAttribute("aria-hidden", "true"); ic.textContent = o.dir ? (o.open ? "\u25BE" : "\u25B8") : "";
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = label; nm.title = o.title || label;
      r.append(ic, nm);
      if (o.dirty) r.appendChild(dotEl());
      return r;
    }
    function actBtn(text, title, fn) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = text; b.title = title; b.setAttribute("aria-label", title); b.tabIndex = -1;
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      return b;
    }
    function render() {
      $("fsMode").textContent = modeText();
      $("fsTitle").textContent = root ? rootName : window.t("ui.files", "Files");
      const hasRoot = !!root;
      $("fsOpenDir").hidden = !HAS_FSA;
      for (const id of ["fsNewFile", "fsNewDir", "fsRefresh", "fsClose"]) $(id).hidden = !hasRoot;
      $("fsSaveAll").textContent = hasRoot ? window.t("ui.save_all", "Save all") : window.t("ui.save_all_zip", "Save all (zip)");
      $("fsReconnect").hidden = !(HAS_FSA && ((pending && !root) || (root && perm !== "granted")));
      $("fsRecName").textContent = root ? rootName : pending ? pending.name : "";
      btnEl.classList.toggle("on", hasRoot);
      treeEl.textContent = "";
      const curPath = files[active] && files[active].src === "folder" ? files[active].path : null;
      if (!HAS_FSA || !root) {
        // copy mode (or no folder yet): list the files opened with "Open files"
        const own = files.map((f, i) => [f, i]).filter(([f]) => f.src === "file");
        if (!own.length) {
          const p = document.createElement("div"); p.className = "fsEmpty";
          p.textContent = hasRoot ? "" : HAS_FSA ? t("fs.none_open", "No folder open.") : t("fs.no_files", "No files opened yet. Press Open files.");
          treeEl.appendChild(p);
        }
        own.forEach(([f, i], n) => {
          const r = rowEl(f.name, 0, { cur: i === active, dirty: isDirty(f), first: n === 0 });
          r.dataset.tab = String(i);
          r.addEventListener("click", () => { switchTo(i); if (isNarrow()) showSide(false); });
          treeEl.appendChild(r);
        });
        return;
      }
      const list = [];
      (function walk(node, depth) { for (const c of node.children || []) { list.push([c, depth]); if (c.kind === "directory" && c.open) walk(c, depth + 1); } })(tree, 0);
      if (!list.length) { const p = document.createElement("div"); p.className = "fsEmpty"; p.textContent = window.t("fs.empty", "This folder is empty. Use New file."); treeEl.appendChild(p); }
      list.forEach(([c, depth], n) => {
        const i = tabOf(c.path), dirty = i >= 0 && isDirty(files[i]);
        const r = rowEl(c.name, depth, { dir: c.kind === "directory", open: c.open, cur: c.path === curPath, sel: c.path === sel, dirty, first: n === 0, title: c.path });
        r.dataset.path = c.path;
        const acts = document.createElement("span"); acts.className = "acts";
        if (c.kind === "directory") acts.appendChild(actBtn("+", t("fs.new_file_in", "New file in {name}", { name: c.name }), () => newEntry("file", c)));
        acts.appendChild(actBtn("\u270E", t("fs.rename_named", "Rename {name}", { name: c.name }), () => renameNode(c)));
        acts.appendChild(actBtn("\u00D7", t("fs.delete_named", "Delete {name}", { name: c.name }), () => deleteNode(c)));
        r.appendChild(acts);
        r.addEventListener("click", () => activate(c));
        treeEl.appendChild(r);
      });
    }
    async function activate(c) {
      sel = c.path;
      if (c.kind === "directory") {
        c.open = !c.open;
        if (c.open) { try { await loadDir(c); } catch (e) { c.open = false; await uiAlert(whyFs(e, c.name), t("fs.read_failed_title", "Could not read the folder")); } }
        render();
        const r = treeEl.querySelector('[data-path="' + CSS.escape(c.path) + '"]'); if (r) r.focus();
      } else { render(); await openNode(c); }
    }
    treeEl.addEventListener("keydown", (e) => {
      const row = e.target.closest && e.target.closest(".fsRow");
      if (!row || e.target !== row) return;
      const rows = Array.from(treeEl.querySelectorAll(".fsRow")), i = rows.indexOf(row);
      const node = row.dataset.path !== undefined ? findNode(row.dataset.path) : null;
      const go = (n) => { if (rows[n]) { rows.forEach((x) => { x.tabIndex = -1; }); rows[n].tabIndex = 0; rows[n].focus(); } };
      if (e.key === "ArrowDown") { e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); go(i - 1); }
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (node) activate(node); else row.click(); }
      else if (e.key === "ArrowRight" && node && node.kind === "directory" && !node.open) { e.preventDefault(); activate(node); }
      else if (e.key === "ArrowLeft" && node && node.kind === "directory" && node.open) { e.preventDefault(); activate(node); }
      else if (e.key === "F2" && node) { e.preventDefault(); renameNode(node); }
      else if (e.key === "Delete" && node) { e.preventDefault(); deleteNode(node); }
    });
    $("fsBtn").addEventListener("click", () => showSide(!sideOpen()));
    $("fsHide").addEventListener("click", () => { showSide(false); btnEl.focus(); });
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => render());
    $("fsOpenDir").addEventListener("click", () => openFolder());
    $("fsOpenFiles").addEventListener("click", openFiles);
    $("fsInput").addEventListener("change", (e) => { const l = Array.from(e.target.files || []); if (l.length) filesChosen(l); });
    $("fsNewFile").addEventListener("click", () => newEntry("file"));
    $("fsNewDir").addEventListener("click", () => newEntry("dir"));
    $("fsRefresh").addEventListener("click", refreshTree);
    $("fsClose").addEventListener("click", closeFolder);
    $("fsSaveAll").addEventListener("click", saveAll);
    $("fsDlFile").addEventListener("click", downloadFile);
    $("fsDlZip").addEventListener("click", downloadZip);
    $("fsRecBtn").addEventListener("click", async () => { if (root) { await ensureWrite(true); if (perm === "granted") { try { await refreshTree(); } catch {} } } else await reconnect(); });
    $("fsRecForget").addEventListener("click", () => closeFolder());
    window.addEventListener("focus", () => { if (root && perm === "granted" && sideOpen()) refreshTree().catch(() => {}); });   // changed outside Cronoff? the tree catches up when you come back

    /* ----- start-up ----- */
    (async () => {
      let open = false;
      try { open = localStorage.getItem(OPENKEY) === "1"; } catch {}
      if (HAS_FSA) {
        try {
          const rec = await idbGet("root");
          if (rec && rec.handle) {
            pending = rec;
            if ((await queryPerm(rec.handle)) === "granted") await setRoot(rec.handle, true);
            else say(window.t("fs.perm_open", "Folder \"{name}\" needs your permission: open Files, then press Allow access.", { name: rec.name }));
          }
        } catch {}
      }
      if (!root && !pending && files.some((f) => f.src === "folder")) { detachAll(); saveFiles(); renderTabs(); }   // tabs that remember a folder that is gone
      if (open && !isNarrow()) showSide(true); else if (!open) showSide(false);
      if (!open && pending && !isNarrow()) showSide(true);
      render();
    })();

    return {
      hasFolder: () => !!root || !!pending, canFolder: () => HAS_FSA,
      openFolder, closeFolder, saveAll, saveTab, markSaved, renameTab, mountable, snapshot, applySync, downloadZip,
      showSide, toggle: () => showSide(!sideOpen()), refresh: render,
    };
  })();

  /* ---------- Phase 11: step debugger (Python and JavaScript) ---------- */
  // Breakpoints live in each tab (files[i].bps = [{line, cond}]). While debugging, the worker pauses and sends its state here;
  // commands go back through a small box of shared memory (so a worker that is busy or asleep still hears them), or through
  // postMessage in the fallback mode. Nothing here touches your files: the program runs on a copy, as with Run.
  window.CronoffDebug = (() => {
    const WKEY = "cronoff-watch";
    const btn = $("dbgBtn"), panel = $("dbgPanel"), statusT = $("dbgStatus"), modeT = $("dbgMode");
    const B = { continue: $("dbgContinue"), over: $("dbgOver"), in: $("dbgIn"), out: $("dbgOut"), restart: $("dbgRestart"), stop: $("dbgStop") };
    const body = { vars: $("dbgVars"), stack: $("dbgStack"), watch: $("dbgWatch"), bps: $("dbgBps") };
    const OK = (k) => k === "py" || k === "js";
    const isoSab = () => typeof SharedArrayBuffer === "function" && window.crossOriginIsolated;
    let S = null, sel = "vars", watches = [];
    try { const w = JSON.parse(localStorage.getItem(WKEY) || "[]"); if (Array.isArray(w)) watches = w.filter((x) => typeof x === "string").slice(0, 50); } catch {}
    const saveW = () => { try { localStorage.setItem(WKEY, JSON.stringify(watches)); } catch {} };
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

    function canStart() {
      const k = curKey();
      if (S || !OK(k) || runs[tid()] || mounting) return false;
      if (window.crossOriginIsolated && !(rt[k] && rt[k].state !== "fail")) return false;
      return true;
    }
    const isPaused = () => !!S && S.status === "paused";
    function refresh() {
      if (S && !runs[S.id]) { end(); return; }                 // the run vanished (runtime failed, tab closed, worker restarted)
      const k = curKey();
      btn.disabled = !canStart();
      btn.title = !OK(k) ? t("ui.debugging_supports_python_and", "Debugging supports Python and JavaScript only") : S ? t("dbg.session_open", "A debug session is open") : runs[tid()] ? t("dbg.wait_run", "Wait for the current run to finish") : t("dbg.title", "Debug this tab: breakpoints and stepping (F5)");
    }

    /* ----- breakpoints ----- */
    function collectBps() {
      const out = {};
      for (const f of files) if (f.bps && f.bps.length) out[f.name] = f.bps.map((b) => [b.line, b.cond || null]);
      return out;
    }
    const fileOfEd = (n) => files.find((f) => f.id === shown[n]);
    eds.forEach((ed, n) => {
      if (!ed.onBps && ed.toggleBp) {
        ed.onBps = (list) => {
          const f = fileOfEd(n);
          if (!f) return;
          f.bps = list.length ? list : undefined;
          saveFiles();
          bpsChanged();
        };
        ed.onBpMenu = (line) => condMenu(ed, line);
      }
    });
    async function condMenu(ed, line) {
      const cur = ed.getBps().find((b) => b.line === line);
      const r = await uiDialog({ title: t("dbg.bp_title", "Breakpoint on line {line}", { line: line }), text: t("dbg.bp_text", "Stop here only when this expression is true. Leave it empty for a normal breakpoint."), input: t("dbg.bp_hint", "for example  i == 5"), value: cur ? cur.cond || "" : "", ok: t("dlg.save", "Save"), cancel: t("dlg.cancel", "Cancel") });
      if (!r.ok) return;
      ed.toggleBp(line, r.value.trim());
    }
    function toggleAtCursor() { const ed = curEd; if (ed && ed.toggleBp) ed.toggleBp(ed.cursorLine()); }
    function clearAll() {
      let any = false;
      for (const f of files) if (f.bps && f.bps.length) { f.bps = undefined; any = true; }
      eds.forEach((ed) => { if (ed.setBps) ed.setBps([]); });
      if (any) saveFiles();
      bpsChanged();
    }
    function removeBp(f, line) {
      const n = shown.indexOf(f.id);
      if (n >= 0 && eds[n].toggleBp) { eds[n].toggleBp(line); return; }
      f.bps = (f.bps || []).filter((b) => b.line !== line);
      if (!f.bps.length) f.bps = undefined;
      saveFiles(); bpsChanged();
    }
    let cfgT = 0;
    function bpsChanged() {
      renderBps();
      if (!S) return;
      clearTimeout(cfgT);
      cfgT = setTimeout(() => { cfgT = 0; send({ cmd: "cfg", bps: collectBps(), watches }); }, 40);
    }

    /* ----- talking to the worker ----- */
    const slotOf = () => { const r = S && runs[S.id]; return r && r.slot; };
    function send(cmd) {
      const s = slotOf();
      if (!S || !s || !s.worker) return;
      if (S.mode !== "sab") { s.worker.postMessage({ type: "dbgcmd", cmd }); return; }
      if (cmd.cmd === "cfg") S.q = S.q.filter((c) => c.cmd !== "cfg");
      S.q.push(cmd);
      flush();
    }
    function flush() {
      const s = slotOf();
      if (!S || !s || !s.dflag) return;
      while (S.q.length && Atomics.load(s.dflag, 0) === 0) {
        const enc = new TextEncoder().encode(JSON.stringify(S.q.shift()));
        if (enc.length > 65000) continue;
        s.dbytes.set(enc); s.dflag[1] = enc.length;
        Atomics.store(s.dflag, 0, 1); Atomics.notify(s.dflag, 0);
      }
      if (S.q.length) setTimeout(flush, 30);
    }

    /* ----- start, step, stop ----- */
    function start(entry) {
      if (!canStart()) return false;
      const k = curKey(), id = tid(), f = files[active];
      const mode = isoSab() ? "sab" : "gen";
      S = { id, key: k, mode, entry: !!entry, status: "starting", pause: null, frames: [], fi: 0, vars: {}, prev: {}, flash: new Set(), open: new Set(), q: [], pend: {}, name: f.name, note: "", bpmap: {}, watchRes: [], stopping: false, restart: false, ptimer: 0, killT: 0, mark: null, reason: "" };
      document.body.classList.add("debugging");
      if (mode === "gen") { const p = pool[k] || (pool[k] = [{}]); rt[k] = p[0]; p[0].dbgForce = true; if (!p[0].worker) startSlot(k, p[0]); }
      renderAll();
      run({ mode, entry: !!entry, name: f.name, bps: collectBps(), watches: watches.slice() });
      if (!runs[id]) { end(); return false; }
      updateUI();
      return true;
    }
    function resume(op) {
      if (!S || S.status !== "paused") return;
      S.status = "running"; S.mark = null; S.pend = {}; S.flash = new Set();
      clearTimeout(S.ptimer);
      repaint(); renderBar(); renderVars(); renderStack(); renderWatch();
      if (cfgT) { clearTimeout(cfgT); cfgT = 0; send({ cmd: "cfg", bps: collectBps(), watches }); }   // breakpoint edits go first, so the next step already knows them
      send({ cmd: op });
    }
    function stop(restart) {
      if (!S) return;
      if (restart) S.restart = true;
      if (S.stopping) return;
      S.stopping = true; renderBar();
      const id = S.id;
      if (S.key === "js") { stopRun(id, true); return; }       // a JavaScript worker starts again in a blink
      send({ cmd: "stop" });
      S.killT = setTimeout(() => { if (S && S.id === id && runs[id]) stopRun(id, true); }, 1500);   // it did not hear us (busy or waiting for input): restart the runner
    }
    function end() {
      if (!S) return;
      const again = S.restart, entry = S.entry;
      clearTimeout(S.ptimer); clearTimeout(S.killT); clearTimeout(cfgT);
      S = null;
      document.body.classList.remove("debugging");
      repaint(); statusClear();
      renderAll();
      try { updateUI(); } catch {}
      if (again) setTimeout(() => start(entry), 120);
    }
    const finished = (id) => { if (S && S.id === id) end(); };
    const aborted = (id) => { if (S && S.id === id) end(); };

    /* ----- messages from the worker ----- */
    function onWorker(m, slot, id) {
      if (!S) return;
      if (m.type === "dbgack") { flush(); return; }
      if (id !== undefined && id !== null && id !== S.id) return;
      if (m.ev === "started") { S.mode = m.mode || S.mode; S.note = m.note || ""; S.status = "running"; renderBar(); }
      else if (m.ev === "bpmap") { Object.assign(S.bpmap, m.map || {}); statusPaint(); renderBps(); }
      else if (m.ev === "paused") onPaused(m);
      else if (m.ev === "running") { if (S.status === "paused") { S.status = "running"; S.mark = null; repaint(); renderBar(); } }
      else if (m.ev === "frame") { S.vars[m.i] = m; if (m.i === S.fi) renderVars(); }
      else if (m.ev === "children") onChildren(m);
      else if (m.ev === "watches") { if (m.i === S.fi) { S.watchRes = m.items || []; renderWatch(); } }
      else if (m.ev === "error") write("[debugger] " + String(m.text || "") + "\n", "err", S.id);
    }
    function flat(v) {
      const o = {};
      if (!v) return o;
      for (const g of ["locals", "closure", "globals"]) for (const e of v[g] || []) o[g + "|" + e.n] = e.v;
      return o;
    }
    function onPaused(m) {
      S.status = "paused"; S.pause = m; S.frames = m.frames || []; S.fi = 0; S.vars = { 0: m.vars }; S.watchRes = m.watches || []; S.reason = m.reason; S.pend = {};
      const now = flat(m.vars);
      S.flash = new Set(Object.keys(now).filter((k) => k in S.prev && S.prev[k] !== now[k]));
      S.prev = now;
      S.ptimer = setTimeout(() => {
        if (S && S.status === "paused") { S.long = true; renderBar(); write(window.t("dbg.long_pause", "[debugger] The program has been paused for 5 minutes. It is still waiting: press {go}, or {stop} to end it.", { go: window.t("ui.continue", "Continue"), stop: window.t("ui.stop", "Stop") }) + "\n", "info", S.id); }
      }, 300000);
      S.long = false;
      renderAll();
      mark(m.file, m.line, m.reason === "exception" ? "exc" : "cur");
    }

    /* ----- showing the current line ----- */
    function mark(name, line, kind) {
      S.mark = { name, line, kind };
      const i = files.findIndex((f) => f.name === name);
      if (i >= 0 && shown.indexOf(files[i].id) < 0) switchTo(i);
      else if (i >= 0 && active !== i) switchTo(i);
      repaint();
      const n = shown.indexOf((files[i] || {}).id);
      if (n >= 0 && eds[n].revealLine) eds[n].revealLine(line);
    }
    function paint(ed, f) {
      if (!ed || !ed.setDebugLine) return;
      const mk = S && S.mark && f && S.mark.name === f.name ? S.mark : null;
      ed.setDebugLine(mk ? mk.line : 0, mk ? mk.kind : "cur");
      if (ed.setBpStatus && f && f.bps && f.bps.length) ed.setBpStatus(S ? S.bpmap[f.name] || null : null);
    }
    function repaint() { eds.forEach((ed, n) => paint(ed, fileOfEd(n))); }
    function statusPaint() { repaint(); }
    function statusClear() { eds.forEach((ed) => { if (ed.setBpStatus) ed.setBpStatus(null); }); }

    /* ----- panels ----- */
    function setSel(name) {
      sel = name;
      for (const s of panel.querySelectorAll("#dbgGrid > section")) s.classList.toggle("sel", s.dataset.dp === name);
      for (const t of panel.querySelectorAll("#dbgTabs button")) { t.setAttribute("aria-selected", t.dataset.dp === name ? "true" : "false"); t.tabIndex = t.dataset.dp === name ? 0 : -1; }
    }
    panel.querySelector("#dbgTabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-dp]"); if (b) setSel(b.dataset.dp); });
    panel.querySelector("#dbgTabs").addEventListener("keydown", (e) => {
      const bs = [...panel.querySelectorAll("#dbgTabs button")], i = bs.indexOf(document.activeElement);
      const rtl = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
      const j = e.key === "ArrowRight" ? i + rtl : e.key === "ArrowLeft" ? i - rtl : e.key === "Home" ? 0 : e.key === "End" ? bs.length - 1 : null;
      if (i < 0 || j === null) return;
      e.preventDefault();
      const b = bs[(j + bs.length) % bs.length];
      setSel(b.dataset.dp); b.focus();
    });
    for (const b of panel.querySelectorAll("#dbgTabs button")) {
      const s = panel.querySelector('#dbgGrid > section[data-dp="' + b.dataset.dp + '"]');
      b.id = "dbgt-" + b.dataset.dp; s.id = "dbgp-" + b.dataset.dp; s.setAttribute("role", "tabpanel");
      b.setAttribute("aria-controls", s.id); b.tabIndex = b.getAttribute("aria-selected") === "true" ? 0 : -1;
    }
    try {
      new ResizeObserver(() => { panel.dataset.wide = panel.clientWidth >= 560 && panel.clientHeight >= 230 ? "1" : "0"; }).observe(panel);
    } catch {}
    function renderBar() {
      const on = !!S;
      const p = isPaused() && !S.stopping;
      B.continue.disabled = !p; B.over.disabled = !p; B.in.disabled = !p; B.out.disabled = !p;
      B.stop.disabled = !on || S.stopping; B.restart.disabled = !on;
      statusT.classList.toggle("exc", !!(on && S.status === "paused" && S.reason === "exception"));
      if (!on) { statusT.textContent = ""; modeT.textContent = ""; return; }
      let t;
      if (S.stopping) t = window.t("dbg.stopping", "Stopping...");
      else if (S.status === "starting") t = window.t("dbg.starting", "Starting the debugger...");
      else if (S.status === "running") t = window.t("dbg.running", "Running... (output keeps streaming below)");
      else {
        const m = S.pause || {};
        const why = { breakpoint: window.t("dbg.paused_breakpoint", "Paused at a breakpoint"), step: window.t("dbg.paused_step", "Paused after a step"), entry: window.t("dbg.paused_entry", "Paused on the first line"), exception: window.t("dbg.paused_exception", "Paused on an exception"), debugger: window.t("dbg.paused_statement", "Paused on a debugger statement") }[S.reason] || window.t("dbg.paused", "Paused");
        t = why + " \u00b7 " + (m.file || "") + ":" + (m.line || "");
        if (S.reason === "exception" && m.exc) t = window.t("dbg.paused_on", "Paused on {error}", { error: m.exc.type + (m.exc.msg ? ": " + m.exc.msg : "") }) + " \u00b7 " + (m.file || "") + ":" + (m.line || "");
        if (m.note) t += " \u00b7 " + m.note;
        if (S.long) t += " \u00b7 " + window.t("dbg.still_paused", "paused for over 5 minutes, still waiting");
      }
      statusT.textContent = t; statusT.title = t;
      modeT.textContent = S.mode === "sab" ? window.t("dbg.mode_sab", "Shared-memory mode") : window.t("dbg.mode_limited", "Limited mode");
      modeT.title = S.mode === "sab" ? window.t("dbg.mode_sab_hint", "The program sleeps while paused (this page is cross-origin isolated). Every step works.") : (S.note || window.t("dbg.mode_limited_hint", "This page is not cross-origin isolated, so the debugger pauses with await instead."));
    }
    function groupHead(t) { return el("div", "dgrp", t); }
    function rowFor(e, level, path, flash, watch) {
      const row = el("div", "dv" + (flash ? " flash" : ""));
      row.style.paddingLeft = 8 + level * 14 + "px";
      row.dataset.path = path; row.dataset.level = String(level);
      const car = el("span", "car", e.r ? "\u25b8" : "");
      if (e.r) { row.dataset.ref = String(e.r); car.setAttribute("role", "button"); car.setAttribute("aria-label", window.t("dbg.expand", "Expand {name}", { name: e.n })); car.tabIndex = 0; }
      row.appendChild(car);
      row.appendChild(el("span", "nm", e.n));
      if (watch && e.ok === false) { row.appendChild(el("span", "vl bad", e.err || "error")); }
      else {
        if (e.t) row.appendChild(el("span", "ty", e.t));
        row.appendChild(el("span", "vl", "= " + e.v + (e.r && e.c ? "  (" + e.c + ")" : "")));
      }
      row.title = e.n + (e.t ? " : " + e.t : "") + (e.v !== undefined ? " = " + e.v : "");
      return row;
    }
    function renderVars() {
      const b = body.vars;
      b.textContent = "";
      if (!S || S.status === "starting") return;
      if (S.status === "running") { b.appendChild(el("div", "dbgNone", "Running...")); return; }
      const v = S.vars[S.fi];
      if (!v) { b.appendChild(el("div", "dbgNone", "Loading...")); return; }
      const groups = [["Locals", v.locals, "locals"], ["Closure", v.closure, "closure"], ["Globals", v.globals, "globals"]];
      let any = false;
      for (const [title, list, key] of groups) {
        if (!list || !list.length) continue;
        any = true;
        b.appendChild(groupHead(title));
        for (const e of list) {
          const path = key + "|" + e.n, row = rowFor(e, 0, path, S.fi === 0 && S.flash.has(key + "|" + e.n));
          b.appendChild(row);
          if (e.r && S.open.has(path)) expand(row);
        }
      }
      if (!any) b.appendChild(el("div", "dbgNone", t("dbg.no_vars", "No variables yet.")));
    }
    function expand(row) {
      const ref = +row.dataset.ref;
      if (!ref || !S) return;
      row.dataset.open = "1";
      row.firstChild.textContent = "\u25be";
      S.open.add(row.dataset.path);
      S.pend[ref] = row;
      send({ cmd: "expand", ref, level: +row.dataset.level + 1 });
    }
    function collapse(row) {
      row.dataset.open = "0";
      row.firstChild.textContent = "\u25b8";
      S.open.delete(row.dataset.path);
      const n = row.nextElementSibling;
      if (n && n.classList.contains("kids")) n.remove();
    }
    function onChildren(m) {
      const row = S.pend[m.ref];
      delete S.pend[m.ref];
      if (!row || !row.isConnected) return;
      const n = row.nextElementSibling;
      if (n && n.classList.contains("kids")) n.remove();
      const box = el("div", "kids"), level = +row.dataset.level + 1;
      for (const e of m.items || []) {
        const r = rowFor(e, level, row.dataset.path + "/" + e.n, false);
        box.appendChild(r);
        if (e.r && S.open.has(r.dataset.path)) setTimeout(() => { if (S && r.isConnected) expand(r); }, 0);
      }
      row.after(box);
    }
    function onTree(e) {
      const car = e.target.closest(".car");
      const row = e.target.closest(".dv");
      if (!row || !row.dataset.ref || (!car && e.type !== "dblclick")) return;
      if (row.dataset.open === "1") collapse(row); else expand(row);
    }
    for (const b of [body.vars, body.watch]) {
      b.addEventListener("click", onTree);
      b.addEventListener("dblclick", onTree);
      b.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("car")) { e.preventDefault(); onTree(e); } });
    }
    function renderStack() {
      const b = body.stack;
      b.textContent = "";
      if (!S || S.status !== "paused") { if (S && S.status === "running") b.appendChild(el("div", "dbgNone", "Running...")); return; }
      S.frames.forEach((f, i) => {
        const r = el("div", "dfr" + (i === S.fi ? " sel" : ""));
        r.setAttribute("role", "button"); r.tabIndex = 0; r.dataset.i = String(i);
        r.appendChild(el("span", "", f.name));
        r.appendChild(el("span", "loc", f.file + ":" + f.line));
        b.appendChild(r);
      });
    }
    function selectFrame(i) {
      if (!S || S.status !== "paused" || i < 0 || i >= S.frames.length) return;
      S.fi = i; S.pend = {};
      const f = S.frames[i];
      renderStack();
      if (S.vars[i]) renderVars(); else { body.vars.textContent = ""; body.vars.appendChild(el("div", "dbgNone", "Loading...")); send({ cmd: "frame", i }); }
      send({ cmd: "watch", i });
      mark(f.file, f.line, i === 0 ? (S.reason === "exception" ? "exc" : "cur") : "frame");
    }
    body.stack.addEventListener("click", (e) => { const r = e.target.closest(".dfr"); if (r) selectFrame(+r.dataset.i); });
    body.stack.addEventListener("keydown", (e) => { const r = e.target.closest(".dfr"); if (r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); selectFrame(+r.dataset.i); } });
    function renderWatch() {
      const b = body.watch;
      b.textContent = "";
      if (!watches.length) { b.appendChild(el("div", "dbgNone", t("dbg.no_watch", "No watch expressions. Type one above and press Enter."))); return; }
      watches.forEach((w, n) => {
        const res = S && S.status === "paused" ? (S.watchRes || []).find((x) => x.expr === w) : null;
        const row = res ? rowFor(Object.assign({}, res, { n: w }), 0, "watch|" + w, false, true) : rowFor({ n: w, t: "", v: S ? (S.status === "paused" ? "..." : window.t("dbg.not_paused", "not paused")) : window.t("dbg.not_debugging", "not debugging"), r: 0 }, 0, "watch|" + w, false, true);
        const x = el("button", "rm", "\u00d7");
        x.type = "button"; x.title = window.t("dbg.remove_watch", "Remove this watch"); x.setAttribute("aria-label", window.t("dbg.remove_watch_named", "Remove watch {name}", { name: w }));
        x.addEventListener("click", (ev) => { ev.stopPropagation(); watches.splice(n, 1); saveW(); renderWatch(); if (S) send({ cmd: "cfg", watches }); });
        row.appendChild(x);
        b.appendChild(row);
        if (res && res.r && S.open.has(row.dataset.path)) expand(row);
      });
    }
    $("watchIn").addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const v = e.target.value.trim();
      if (!v || watches.includes(v) || watches.length >= 50) return;
      watches.push(v); saveW(); e.target.value = "";
      renderWatch();
      if (S) { send({ cmd: "cfg", watches }); if (S.status === "paused") send({ cmd: "watch", i: S.fi }); }
    });
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => renderBps());
    function renderBps() {
      const b = body.bps;
      b.textContent = "";
      let n = 0;
      for (const f of files) {
        if (!f.bps || !f.bps.length || !OK(langOf(f.name))) continue;
        const lines = String(f.code).split("\n");
        for (const bp of f.bps) {
          n++;
          const r = el("div", "dfr dbp");
          r.setAttribute("role", "button"); r.tabIndex = 0;
          const map = S && S.bpmap[f.name], to = map ? map[bp.line] : undefined;
          r.appendChild(el("span", "", f.name + ":" + bp.line));
          if (bp.cond) r.appendChild(el("span", "cd", window.t("dbg.when", "when {cond}", { cond: bp.cond })));
          if (to === 0) r.appendChild(el("small", "", window.t("dbg.no_code", "no code here")));
          else if (to && to !== bp.line) r.appendChild(el("small", "", window.t("dbg.runs_at", "runs at line {n}", { n: to })));
          r.appendChild(el("small", "", (lines[bp.line - 1] || "").trim().slice(0, 40)));
          const x = el("button", "rm", "\u00d7");
          x.type = "button"; x.title = window.t("dbg.remove_bp", "Remove this breakpoint"); x.setAttribute("aria-label", window.t("dbg.remove_bp_named", "Remove breakpoint {name}, line {line}", { name: f.name, line: bp.line }));
          x.style.marginLeft = "auto";
          x.addEventListener("click", (ev) => { ev.stopPropagation(); removeBp(f, bp.line); });
          r.appendChild(x);
          const go = () => { const i = files.indexOf(f); if (i >= 0) { if (i !== active) switchTo(i); const k = shown.indexOf(f.id); if (k >= 0 && eds[k].revealLine) eds[k].revealLine(bp.line); } };
          r.addEventListener("click", go);
          r.addEventListener("keydown", (ev) => { if (ev.key === "Enter") go(); });
          b.appendChild(r);
        }
      }
      if (!n) b.appendChild(el("div", "dbgNone", t("dbg.no_bps", "No breakpoints. Click the space left of a line number to add one; right-click or long-press for a condition.")));
    }
    $("bpClear").addEventListener("click", clearAll);
    function renderAll() { renderBar(); renderVars(); renderStack(); renderWatch(); renderBps(); if (!S) return; }

    /* ----- buttons ----- */
    B.continue.addEventListener("click", () => resume("continue"));
    B.over.addEventListener("click", () => resume("over"));
    B.in.addEventListener("click", () => resume("in"));
    B.out.addEventListener("click", () => resume("out"));
    B.stop.addEventListener("click", () => stop(false));
    B.restart.addEventListener("click", () => stop(true));
    btn.addEventListener("click", () => start(false));
    renderBps();

    return { refresh, canStart, isPaused, isActive: () => !!S, start, resume, stop, toggleAtCursor, clearAll, bpsChanged, onWorker, finished, aborted, paint, setSel, hasBps: () => files.some((f) => f.bps && f.bps.length) };
  })();

  /* ---------- Phase 5: command palette, keymaps (Default / Vim / Emacs), shortcuts you can change ---------- */
  // One list of commands (CMDS) feeds the palette (Ctrl+K), the Settings > Keys list and the keyboard handler below.
  // Shortcuts you change are saved in localStorage ("cronoff-keys"), recently used commands in "cronoff-recent".
  (() => {
    const BKEY = "cronoff-keys", RKEY = "cronoff-recent";
    const look = window.CronoffLook;
    const palDlg = $("palDlg"), palIn = $("palIn"), palList = $("palList"), palEmpty = $("palEmpty"), palCrumb = $("palCrumb"), palCount = $("palCount"), palBtn = $("palBtn");
    const kmSel = $("kmSel"), kmHint = $("kmHint"), keysList = $("keysList"), keyWarn = $("keyWarn"), keysDet = $("keysDet");
    const persist = () => { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {} };
    const loadJson = (k, fallback) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v && typeof v === typeof fallback ? v : fallback; } catch { return fallback; } };
    const saveJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
    let custom = loadJson(BKEY, {});            // { commandId: "Mod+Shift+K" | "" }   (only what you changed; "" = no shortcut)
    let recent = loadJson(RKEY, []);            // command ids, newest first
    if (!Array.isArray(recent)) recent = [];

    /* ----- showing shortcuts ----- */
    const KEY_SHOW = IS_MAC ? { Enter: "\u21A9", Up: "\u2191", Down: "\u2193", Left: "\u2190", Right: "\u2192", Backspace: "\u232B", Delete: "\u2326", Esc: "\u238B", Tab: "\u21E5", Space: "Space" } : {};
    function fmtCombo(c) {
      if (!c) return "";
      const parts = c.split("+"), key = parts.pop();
      const k = KEY_SHOW[key] || key;
      if (IS_MAC) return parts.map((m) => ({ Mod: "\u2318", Ctrl: "\u2303", Alt: "\u2325", Shift: "\u21E7" }[m])).join("") + k;
      return parts.map((m) => (m === "Mod" ? "Ctrl" : m)).concat(k).join("+");
    }

    /* ----- small helpers for the commands ----- */
    let flashT = 0;
    function flash(msg) {                         // a short message in the status text of the header
      statusEl.textContent = msg;
      clearTimeout(flashT);
      flashT = setTimeout(() => { try { updateUI(); } catch {} }, 2600);
    }
    async function saveCmd() {
      const cur = files[active], F = window.CronoffFS;
      if (cur && cur.src === "folder" && F) { await F.saveTab(cur); return; }       // Phase 6: write the real file in the opened folder
      saveFiles();                                // the copy in this browser is kept anyway
      if (me) {                                   // logged in: the tabs go to the account
        const r = await saveTabsOnline();
        flash(r && r.ok ? t("save.online", "Saved tabs online: {n}", { n: files.length }) : (r && r.j && r.j.error) || t("save.online_failed", "Could not save online"));
        return;
      }
      $("download").click();                      // not logged in: download this file
      if (cur && cur.src === "file" && F) F.markSaved(cur);
      flash(t("save.download", "Saved {name} to your downloads", { name: files[active].name }));
    }
    const setFont = (n) => { settings.fontSize = n; persist(); look.apply(); };
    const clampFont = (n) => Math.max(10, Math.min(28, n));
    const dockNow = () => curDock();

    // Sub-lists: a command with `level()` opens a second list inside the palette. Each item: { label, current, run, preview }
    const langLevel = () => ({
      kind: "language",
      items: Array.from(langSel.options).slice(1).map((o) => ({ label: o.textContent, current: o.value === curKey(), run: () => { langSel.value = o.value; langSel.dispatchEvent(new Event("change", { bubbles: true })); } })),
    });
    const themeLevel = () => ({
      kind: "theme",
      items: look.themes.map((t) => ({ label: t.name, current: look.state().theme === t.id, preview: () => look.preview(t.id), run: () => { settings.theme = t.id; persist(); look.preview(null); } })),
    });
    const fontLevel = () => {
      const cur = look.state().size;
      const items = [
        { label: "Increase font size", run: () => setFont(clampFont(look.state().size + 1)) },
        { label: "Decrease font size", run: () => setFont(clampFont(look.state().size - 1)) },
        { label: "Default font size", run: () => setFont(0) },
      ];
      for (const n of [12, 14, 16, 18, 20, 22, 24]) items.push({ label: n + " px", current: n === cur, run: () => setFont(n) });
      return { kind: "font", items };
    };

    /* ----- templates, search all tabs, time limit, run time, click "line N" ----- */
    const TEMPLATES = [
      ["Python: guess the number", "guess.py", 'import random\nsecret = random.randint(1, 100)\nwhile True:\n    n = int(input("Guess 1-100: "))\n    if n == secret:\n        print("Correct!")\n        break\n    print("Too low" if n < secret else "Too high")\n'],
      ["Python: turtle star", "star.py", "import turtle\nt = turtle.Turtle()\nfor _ in range(5):\n    t.forward(150)\n    t.right(144)\n"],
      ["JavaScript: bubble sort", "sort.js", "const a = [5, 2, 9, 1, 7];\nfor (let i = 0; i < a.length; i++)\n  for (let j = 0; j + 1 < a.length - i; j++)\n    if (a[j] > a[j + 1]) [a[j], a[j + 1]] = [a[j + 1], a[j]];\nconsole.log(a.join(\", \"));\n"],
      ["HTML: click counter", "counter.html", '<!doctype html>\n<button id="b">Clicks: 0</button>\n<script>\n  let n = 0;\n  b.onclick = () => b.textContent = "Clicks: " + ++n;\n<\/script>\n'],
    ];
    const templateLevel = () => ({ kind: "template", items: TEMPLATES.map(([label, name, code]) => ({ label, run: () => {
      if (files.length >= MAX_TABS) return;
      files.push({ id: newFileId(), name: uniqueName(name, -1), code, stdin: "" });
      switchTo(files.length - 1);
    } })) });
    function goLine(n) {
      const v = codeEl.value.split("\n");
      if (n < 1 || n > v.length) return;
      const pos = v.slice(0, n - 1).reduce((t, l) => t + l.length + 1, 0);
      codeEl.focus(); codeEl.setSelectionRange(pos, pos + v[n - 1].length); curEd.revealLine(n);
    }
    const findLevel = () => {
      const items = [];
      files.forEach((f, i) => f.code.split("\n").forEach((l, k) => {
        if (l.trim() && items.length < 3000) items.push({ label: f.name + ":" + (k + 1) + "  " + l.trim().slice(0, 90), run: () => { switchTo(i); goLine(k + 1); } });
      }));
      return { kind: "find", items };
    };
    const LKEY = "cronoff-time-limit";
    // A missing or broken saved value means the default (60 s), never Off.
    const limitNow = () => { try { const v = localStorage.getItem(LKEY), n = v === null || !v.trim() ? NaN : Number(v); return n >= 0 && n < Infinity ? n : 60; } catch { return 60; } };
    window.CronoffLimit = limitNow;
    const limitLevel = () => ({ kind: "limit", items: [0, 10, 30, 60, 300].map((n) => ({ label: n ? n + " seconds" : "Off", current: limitNow() === n, run: () => { try { localStorage.setItem(LKEY, String(n)); } catch {} } })) });
    let clock = 0;
    // Only time the program really runs: not queueing, loading, downloads or waiting for input.
    // JavaScript draws straight on the canvas, so the page cannot see its frames: it is exempt while the window is open.
    const counts = (id, r) => !(r.cap || r.dbg || r.ctl || !r.t0 || r.input || r.loading || ((r.key === "js" || r.key === "ts") && gfxOwner === id && gfxWrap.style.display === "block"));
    const tickRuns = () => {   // real elapsed time, so a background tab (slow timers) does not stretch the limit
      if (!Object.keys(runs).length) { clearInterval(clock); clock = 0; return; }
      const now = performance.now(), max = limitNow();
      for (const id in runs) {
        const r = runs[id];
        if (r.counting) r.ran = (r.ran || 0) + (now - r.seen);
        r.seen = now;
        r.counting = counts(id, r);
        if (max && r.counting && r.ran > max * 1000) { write(window.t("run.time_limit", "[Stopped: time limit of {n} s exceeded]", { n: max }) + "\n", "info", id); stopRun(id, true); updateUI(); markTabs(); }
      }
    };
    window.CronoffClock = () => { if (!clock && Object.keys(runs).length) { clock = setInterval(tickRuns, 250); tickRuns(); } };
    window.CronoffSettle = () => { window.CronoffClock(); if (clock) tickRuns(); };   // call after a run starts or stops waiting
    document.addEventListener("visibilitychange", window.CronoffSettle);
    window.CronoffClock();
    outEl.addEventListener("click", () => {
      const sel = getSelection();
      if (!sel.isCollapsed || !sel.anchorNode) return;
      const t = sel.anchorNode.textContent || "", at = sel.anchorOffset, re = /\bline (\d+)|\.[a-z]+:(\d+)/gi;
      for (let m; (m = re.exec(t)); ) if (at >= m.index && at <= m.index + m[0].length) { goLine(Number(m[1] || m[2])); return; }
    });

    /* ----- examples gallery (examples.json) ----- */
    // Audit B13c: titles are translated for display and search; file names stay English. FizzBuzz is a name.
    const EX_TITLES = {
      "Greet by name": () => window.t("ex.t.greet_by_name", "Greet by name"),
      "Word count": () => window.t("ex.t.word_count", "Word count"),
      "Array tools": () => window.t("ex.t.array_tools", "Array tools"),
      "Async countdown": () => window.t("ex.t.async_countdown", "Async countdown"),
      "Stack class": () => window.t("ex.t.stack_class", "Stack class"),
      "Typed shapes": () => window.t("ex.t.typed_shapes", "Typed shapes"),
      "Generic function": () => window.t("ex.t.generic_function", "Generic function"),
      "Union types": () => window.t("ex.t.union_types", "Union types"),
      "Click counter": () => window.t("ex.t.click_counter", "Click counter"),
      "To-do list": () => window.t("ex.t.to_do_list", "To-do list"),
      "Canvas circles": () => window.t("ex.t.canvas_circles", "Canvas circles"),
      "Card": () => window.t("ex.t.card", "Card"),
      "Flex centering": () => window.t("ex.t.flex_centering", "Flex centering"),
      "Pulse animation": () => window.t("ex.t.pulse_animation", "Pulse animation"),
      "Filter and sort": () => window.t("ex.t.filter_and_sort", "Filter and sort"),
      "Group totals": () => window.t("ex.t.group_totals", "Group totals"),
      "Join tables": () => window.t("ex.t.join_tables", "Join tables"),
      "Greet": () => window.t("ex.t.greet", "Greet"),
      "Table sum": () => window.t("ex.t.table_sum", "Table sum"),
      "Fibonacci": () => window.t("ex.t.fibonacci", "Fibonacci"),
      "Squares": () => window.t("ex.t.squares", "Squares"),
      "Letter frequency": () => window.t("ex.t.letter_frequency", "Letter frequency"),
      "Sum two numbers": () => window.t("ex.t.sum_two_numbers", "Sum two numbers"),
      "Times table": () => window.t("ex.t.times_table", "Times table"),
      "Array maximum": () => window.t("ex.t.array_maximum", "Array maximum"),
      "Factorial": () => window.t("ex.t.factorial", "Factorial"),
      "Map a list": () => window.t("ex.t.map_a_list", "Map a list"),
      "Count down": () => window.t("ex.t.count_down", "Count down"),
      "Family tree": () => window.t("ex.t.family_tree", "Family tree"),
      "List length": () => window.t("ex.t.list_length", "List length"),
      "Colors": () => window.t("ex.t.colors", "Colors"),
      "Hello": () => window.t("ex.t.hello", "Hello"),
      "Sum input": () => window.t("ex.t.sum_input", "Sum input"),
      "List loop": () => window.t("ex.t.list_loop", "List loop"),
      "LINQ squares": () => window.t("ex.t.linq_squares", "LINQ squares"),
      "Slice sum": () => window.t("ex.t.slice_sum", "Slice sum"),
      "Map lookup": () => window.t("ex.t.map_lookup", "Map lookup"),
      "Vector sum": () => window.t("ex.t.vector_sum", "Vector sum"),
      "Match numbers": () => window.t("ex.t.match_numbers", "Match numbers"),
      "List filter": () => window.t("ex.t.list_filter", "List filter"),
    };
    const exName = (ex) => Object.prototype.hasOwnProperty.call(EX_TITLES, ex.title) ? EX_TITLES[ex.title]() : ex.title;
    let examples = null;
    function drawExamples() {
      const q = $("exSearch").value.trim().toLowerCase(), only = $("exLang").value, list = $("exList");
      list.textContent = "";
      for (const k in LANGS) {
        if ((only && k !== only) || !usable(k)) continue;
        for (const ex of (examples && examples[k]) || []) {
          if (q && !(exName(ex) + " " + ex.title + " " + LANGS[k].name + " " + ex.code).toLowerCase().includes(q)) continue;
          const b = document.createElement("button"), t = document.createElement("span"), l = document.createElement("small");
          b.type = "button";
          t.textContent = exName(ex);
          l.textContent = LANGS[k].name + (LANGS[k].remote ? " " + window.t("ex.needs_internet", "(needs internet)") : "");
          b.append(t, l);
          b.onclick = () => openExample(k, ex);
          list.append(b);
        }
      }
      if (examples && !list.firstChild) list.textContent = t("ex.none", "No examples match. Try another search or language.");
    }
    function openExample(k, ex) {
      if (files.length >= MAX_TABS) { $("exMsg").textContent = t("ex.tabs_full", "All {n} tabs are in use. Close one, then try again.", { n: MAX_TABS }); return; }
      const ext = LANGS[k].exts[0], base = k === "java" ? "Main" : ex.title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      files.push({ id: newFileId(), name: uniqueName(base + "." + ext, -1), code: ex.code, stdin: ex.stdin || "" });
      $("exDlg").close();
      switchTo(files.length - 1);
    }
    async function openExamples() {
      const sel = $("exLang");
      const picked = sel.value;   // rebuilt each time: a server can be connected or dropped, and the interface language can change
      sel.length = 0;
      sel.add(new Option(t("ex.all_languages", "All languages"), ""));
      for (const k in LANGS) if (usable(k)) sel.add(new Option(LANGS[k].name, k));
      sel.value = usable(picked) ? picked : "";
      $("exMsg").textContent = "";
      $("exDlg").showModal();
      drawExamples();
      if (examples) return;
      try {
        const r = await fetch("/examples.json");
        if (!r.ok) throw new Error(r.status);
        examples = await r.json();
      } catch (e) { $("exMsg").textContent = window.t("ex.load_failed", "Could not load the examples. Connect once, then they work offline."); }
      drawExamples();
    }
    $("exBtn").onclick = openExamples;
    $("exClose").onclick = () => $("exDlg").close();
    $("exSearch").oninput = drawExamples;
    $("exLang").onchange = drawExamples;

    /* ----- format code (local formatters in vendor/) ----- */
    const FMT = { py: 1, js: 1, ts: 1, html: 1, css: 1, sql: 1 };
    const FMT_NO = t("fmt.unsupported", "Formatting supports Python, JavaScript, TypeScript, HTML, CSS and SQL only");
    const loadJs = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error(window.t("fmt.load_failed", "Could not load {name}. Connect once, then it works offline.", { name: src }))); document.head.append(s); });
    let ruff = null, pret = null, sqlf = null;
    async function formatText(k, code) {
      if (k === "py") {
        if (!ruff) {
          const m = await import("/vendor/ruff/ruff_wasm.js");
          await m.default({ module_or_path: "/vendor/ruff/ruff_wasm_bg.wasm" });
          ruff = new m.Workspace(m.Workspace.defaultSettings(), m.PositionEncoding.Utf16);
        }
        return ruff.format(code);
      }
      if (k === "sql") {
        if (!sqlf) { await loadJs("/vendor/sqlformatter/sql-formatter.min.js"); sqlf = window.sqlFormatter; }
        return sqlf.format(code, { language: "sqlite", tabWidth: 2, keywordCase: "upper" }) + "\n";
      }
      if (!pret) { for (const f of ["standalone", "babel", "estree", "html", "postcss"]) await loadJs("/vendor/prettier/" + f + ".js"); pret = true; }
      const parser = { js: "babel", ts: "babel-ts", html: "html", css: "css" }[k];
      return prettier.format(code, { parser, plugins: Object.values(prettierPlugins) });
    }
    const fmtBtn = $("fmtBtn");
    let fmtBusy = false;
    function syncFmt() {
      const k = curKey(), ok = !!(k && FMT[k]) && !files[active].ro;
      fmtBtn.disabled = !ok || fmtBusy;
      fmtBtn.title = ok ? window.t("fmt.hint", "Format this tab (one Undo restores the code)") : FMT_NO;
    }
    async function formatCode() {
      const k = curKey();
      if (!k || !FMT[k] || files[active].ro || fmtBusy) return;
      fmtBusy = true; syncFmt();
      fmtBtn.textContent = window.t("fmt.busy", "Formatting..."); fmtBtn.setAttribute("aria-busy", "true");
      const id = tid(), old = codeEl.value;
      try {
        const out = await formatText(k, old);
        if (tid() === id && codeEl.value === old && out !== old) {
          const v = curEd.view;
          if (v) v.dispatch({ changes: { from: 0, to: old.length, insert: out }, selection: { anchor: Math.min(v.state.selection.main.head, out.length) }, userEvent: "input.format", scrollIntoView: true });
          else { codeEl.setSelectionRange(0, old.length); codeEl.insertText(out); }
        }
      } catch (e) { write(window.t("fmt.failed", "[Format failed: {msg}]", { msg: String(e && e.message || e).split("\n")[0] }) + "\n", "info", id); }
      fmtBtn.textContent = window.t("ui.format", "Format"); fmtBtn.removeAttribute("aria-busy");
      fmtBusy = false; syncFmt();
    }
    fmtBtn.onclick = formatCode;
    window.CronoffFmt = syncFmt; syncFmt();

    /* ----- search and replace in all tabs ----- */
    // The matching runs in a worker with a time limit: a pattern such as (a+)+$ can take hours and would freeze the page.
    const SA_LIMIT = 3000, SA_SRC = `onmessage = (e) => {
      const { tabs, source, flags, rep, plain } = e.data, re = new RegExp(source, flags);
      const one = plain ? null : new RegExp(source, flags.replace("g", ""));
      const swap = (...a) => (plain ? rep : a[0].replace(one, rep));
      const hits = [];
      for (const f of tabs) {
        let n = 0;
        const out = f.from.replace(re, (...a) => { n++; return swap(...a); });
        if (n) hits.push({ id: f.id, name: f.name, from: f.from, n, out, lines: f.from.split("\\n").map((l, k) => [k + 1, l, l.replace(re, swap)]).filter((x) => x[1] !== x[2]) });
      }
      postMessage(hits);
    };`;
    let saHits = null, saSeq = 0, saStop = null;
    const saCode = (f) => (f === files[active] ? codeEl.value : f.code);
    function saReset() { saSeq++; if (saStop) saStop(); saHits = null; $("saGo").disabled = true; }
    function saRun(job) {
      return new Promise((resolve) => {
        const url = URL.createObjectURL(new Blob([SA_SRC], { type: "text/javascript" }));
        const w = new Worker(url);
        const done = (res) => { clearTimeout(timer); w.terminate(); URL.revokeObjectURL(url); saStop = null; resolve(res); };
        const timer = setTimeout(() => done({ err: t("sa.timeout", "The search took too long and was stopped. Try a simpler pattern.") }), SA_LIMIT);
        saStop = () => done({ err: "" });
        w.onmessage = (e) => done({ hits: e.data });
        w.onerror = (e) => { e.preventDefault(); done({ err: "Bad regex: " + e.message }); };
        w.postMessage(job);
      });
    }
    async function saPreview() {
      const list = $("saList"); list.textContent = ""; saReset();
      const q = $("saFind").value, rep = $("saRepl").value, plain = !$("saRe").checked;
      if (!q) { $("saMsg").textContent = t("sa.need_query", "Type what to find."); return; }
      let re;
      try { re = new RegExp(plain ? q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : q, "gm" + ($("saCase").checked ? "" : "i")); } catch (e) { $("saMsg").textContent = "Bad regex: " + e.message; return; }
      const seq = saSeq, tabs = files.filter((f) => !f.ro).map((f) => ({ id: f.id, name: f.name, from: saCode(f) }));
      $("saMsg").textContent = "…";
      const p = await saRun({ tabs, source: re.source, flags: re.flags, rep, plain });
      if (seq !== saSeq) return;   // the search fields changed, or a newer search started
      if (p.err) { $("saMsg").textContent = p.err; return; }
      const total = p.hits.reduce((n, h) => n + h.n, 0);
      $("saMsg").textContent = total ? t("sa.found", "Matches: {total} in {tabs} tabs. Check them, then click Replace all.", { total: total, tabs: p.hits.length }) : t("sa.none", "No matches.");
      let shown = 0;
      for (const h of p.hits) for (const [ln, a, b] of h.lines) { if (shown++ < 200) list.append(document.createTextNode(h.name + ":" + ln + "\n  - " + a.trim() + "\n  + " + b.trim() + "\n")); }
      if (shown > 200) list.append(document.createTextNode("...and " + (shown - 200) + " more lines"));
      if (total) { saHits = p.hits; $("saGo").disabled = false; }
    }
    // Replaces exactly what was previewed. If any of those tabs changed since, nothing is replaced and the preview is made again.
    async function saReplace() {
      if (!saHits) return;
      const hits = saHits, cur = files[active];
      const targets = hits.map((h) => files.find((f) => f.id === h.id));
      if (targets.some((f, i) => !f || f.ro || saCode(f) !== hits[i].from)) {
        await saPreview();
        $("saMsg").textContent = t("sa.stale", "The code changed after the preview. Nothing was replaced; check the new preview.");
        return;
      }
      let n = 0;
      hits.forEach((h, i) => {
        n += h.n;
        if (targets[i] === cur) {
          const v = curEd.view, old = codeEl.value;
          if (v) v.dispatch({ changes: { from: 0, to: old.length, insert: h.out }, selection: { anchor: 0 }, userEvent: "input.replace" });
          else { codeEl.setSelectionRange(0, old.length); codeEl.insertText(h.out); }
        } else targets[i].code = h.out;
      });
      saveFiles(); shown[0] = null; shown[1] = null; switchTo(files.indexOf(cur));
      $("saMsg").textContent = "Replaced " + n + ". In the open tab, Undo restores it.";
      $("saList").textContent = ""; $("saGo").disabled = true; saHits = null;
    }
    function openSearch() { saReset(); $("saMsg").textContent = ""; $("saList").textContent = ""; $("saDlg").showModal(); $("saFind").focus(); }
    $("saBtn").onclick = openSearch; $("saPrev").onclick = saPreview; $("saGo").onclick = saReplace; $("saClose").onclick = () => $("saDlg").close();
    for (const id of ["saFind", "saRepl", "saCase", "saRe"]) $(id).addEventListener("input", saReset);

    /* ----- Phase 3 + 4: test cases, challenges, lessons ----- */
    // Per tab: files[i].tests = { limit, cases: [{ input, expected, hidden? }], rules? }, saved with the tab on this device.
    // A test run is an ordinary run with its own hidden id: same workers, same stdin feeding, but its output is kept in run.cap
    // (see onMsg) instead of the console, so the console of the tab never changes. Lessons and challenges reuse it.
    const TESTS = (() => {
      const PKEY = "cronoff-progress", LIM = 5;
      // By design: lessons exist in every site language, challenges only in English and Hebrew, examples are English (README.md).
      const CONTENT_LANGS = { ls: ["he", "ar", "fa", "es", "fr", "de", "it", "pt", "nl", "pl", "ru", "uk", "tr", "hi", "id", "vi", "zh", "ja", "ko"], ch: ["he"] };   // languages with their own lesson (ls) and challenge (ch) text; any other falls back to English
      const contentLang = (kind) => { const l = window.CronoffI18n && window.CronoffI18n.lang; return CONTENT_LANGS[kind].includes(l) ? l : "en"; };
      const dirOf = (l) => (["he", "ar", "fa"].includes(l) ? "rtl" : "ltr");
      const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
      const progress = () => { try { const p = JSON.parse(localStorage.getItem(PKEY) || "null"); const o = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}); return { ch: o(p && p.ch), ls: o(p && p.ls) }; } catch { return { ch: {}, ls: {} }; } };
      const saveProgress = (p) => { try { localStorage.setItem(PKEY, JSON.stringify(p)); } catch {} };
      const markDone = (kind, id) => { const p = progress(); window.dispatchEvent(new CustomEvent("cronoff-solved", { detail: { kind, id } })); if (p[kind][id]) return false; p[kind][id] = Date.now(); saveProgress(p); return true; };
      const testable = () => { const k = curKey(); return !!(k && LANGS[k] && !LANGS[k].remote && !LANGS[k].preview && !LANGS[k].assets); };
      const norm = (s) => String(s || "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n+$/, "");
      const testsOf = (f, make) => { if (!f.tests && make) f.tests = { limit: LIM, cases: [] }; return f.tests; };
      const locked = (f) => !!(f.ch || f.ls);                    // lessons and challenges keep their own tests
      const codeOf = (f) => (f.id === tid() ? codeEl.value : f.code);
      let seq = 0, busy = false, abort = false;

      /* ---- the diff ---- */
      function lineDiff(exp, got) {
        const a = exp.split("\n"), b = got.split("\n");
        if (a.length > 300 || b.length > 300) {
          let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
          return [{ t: " ", s: t("tests.matching", "({n} matching lines)", { n: i }) }].concat(i < a.length ? [{ t: "-", s: a[i] }] : [], i < b.length ? [{ t: "+", s: b[i] }] : []);
        }
        const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
        for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
        const out = []; let i = 0, j = 0;
        while (i < n && j < m) {
          if (a[i] === b[j]) { out.push({ t: " ", s: a[i] }); i++; j++; }
          else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: "-", s: a[i++] });
          else out.push({ t: "+", s: b[j++] });
        }
        while (i < n) out.push({ t: "-", s: a[i++] });
        while (j < m) out.push({ t: "+", s: b[j++] });
        return out;
      }
      function drawDiff(box, exp, got) {
        const rows = lineDiff(exp, got), wrap = mk("div", "tDiff");
        wrap.append(mk("div", "tKey", t("tests.diff_key", "- expected     + your output")));
        let shown = 0;
        for (let i = 0; i < rows.length && shown < 60; i++) {
          if (rows[i].t === " " && i > 0 && i < rows.length - 1 && rows[i - 1].t === " " && rows[i + 1].t === " " && rows.length > 14) continue;   // long equal stretches are folded
          wrap.append(mk("div", "tRow tRow" + (rows[i].t === " " ? "S" : rows[i].t === "-" ? "M" : "P"), (rows[i].t === " " ? "  " : rows[i].t + " ") + (rows[i].s === "" ? t("tests.empty_line", "(empty line)") : rows[i].s))); shown++;
        }
        if (shown >= 60) wrap.append(mk("div", "tKey", t("tests.diff_more", "... more lines not shown")));
        box.append(wrap);
      }

      /* ---- one run ---- */
      function runOne(f, input, limit) {
        return new Promise((done) => {
          const id = "t" + (++seq), k = langOf(f.name), code = codeOf(f), cap = { out: [], err: [], n: 0, cut: false, done: false, ms: 0 };
          runs[id] = { startedAt: performance.now(), dbg: null, key: k, input: false, ctl: null, slot: null, err: false, errText: "", errLine: 0, errFile: "", code, cap,
                       stdinLines: stdinLinesOf(input) || [], stdinPos: 0, stdinWarned: false,
                       safe: !!f.un, project: linked(f).map((x) => ({ name: x.name, code: x.id === f.id ? code : x.code })) };
          queue.push(id); pump();
          const t0 = performance.now();
          const iv = setInterval(() => {
            const r = runs[id];
            let st = "";
            if (!r) st = cap.done ? "done" : "lost";
            else if (abort) st = "stopped";
            else if (r.t0 && Date.now() - r.t0 > limit * 1000) st = "timeout";
            else if (!r.t0 && performance.now() - t0 > 180000) st = "noload";
            if (!st) return;
            clearInterval(iv);
            const lost = st === "lost" ? bufOf(id).items.filter((x) => x.cls !== "info").map((x) => x.text).join("") : "";
            if (runs[id]) stopRun(id, true);
            delete bufs[id]; delete tabMark[id]; delete runErr[id];
            done({ st, out: cap.out.join(""), err: cap.err.join("") || lost, ms: cap.ms || Math.round(performance.now() - t0), cut: cap.cut });
          }, 40);
        });
      }
      function judge(c, r, limit) {
        const res = { ms: r.ms, got: norm(r.out), err: r.err, exp: norm(c.expected), hidden: !!c.hidden };
        if (r.st === "timeout") res.state = "timeout";
        else if (r.st === "stopped") res.state = "stopped";
        else if (r.st === "noload" || r.st === "lost") res.state = "noload";
        else if (res.got === res.exp) res.state = "pass";
        else if (/Traceback|Error|Exception/.test(r.err)) res.state = "error";
        else res.state = "fail";
        res.limit = limit;
        return res;
      }
      // What the lesson rules look at: Python code without comments; unless raw, without the text inside strings too (f-string {…} parts stay).
      const PYTOK = /([rRbBuUfF]{0,2})("""[\s\S]*?"""|\'\'\'[\s\S]*?\'\'\'|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|#.*$/gm;
      const bare = (k, code, raw) => (k !== "py" ? code : code.replace(PYTOK, (m, p, s) => {
        if (s === undefined) return "";
        if (raw) return m;
        const q = s.startsWith('"""') || s.startsWith("\'\'\'") ? s.slice(0, 3) : s[0];
        return p + q + (/f/i.test(p) ? (s.slice(q.length, -q.length).match(/\{[^{}]*\}/g) || []).join("") : "") + q;
      }));
      function ruleProblems(f) {
        const t = f.tests, bad = [];
        if (!t || !t.rules) return bad;
        const k = langOf(f.name), code = codeOf(f);
        for (const r of t.rules) { let hit = false; try { hit = new RegExp(r.re).test(bare(k, code, r.raw)); } catch {} if (r.not ? hit : !hit) bad.push(r.msg); }
        return bad;
      }
      // Runs every test of a tab one after the other. onStep(i, state) lets the screen follow along.
      async function runSuite(f, onStep) {
        const t = testsOf(f), limit = t.limit || LIM, results = [];
        busy = true; abort = false;
        try {
          for (let i = 0; i < t.cases.length; i++) {
            if (abort) { results.push({ state: "stopped", hidden: !!t.cases[i].hidden, ms: 0, limit }); continue; }
            if (onStep) onStep(i, "running");
            const r = await runOne(f, t.cases[i].input, limit), res = judge(t.cases[i], r, limit);
            results.push(res);
            if (onStep) onStep(i, res.state, res);
          }
        } finally { busy = false; }
        const rules = ruleProblems(f), all = results.length > 0 && results.every((x) => x.state === "pass") && !rules.length;
        return { results, rules, all, passed: results.filter((x) => x.state === "pass").length };
      }
      const label = (st) => ({ pass: t("tests.state_pass", "PASS"), fail: t("tests.state_fail", "FAIL"), error: t("tests.state_error", "ERROR"), timeout: t("tests.state_timeout", "TIME LIMIT"), stopped: t("tests.state_stopped", "STOPPED"), noload: t("tests.state_noload", "NOT RUN"), running: t("tests.state_running", "running...") }[st] || st);
      function detail(box, c, res) {
        box.textContent = "";
        if (!res || res.state === "running") return;
        if (res.state === "pass") return;
        if (res.state === "timeout") { box.append(mk("p", "tNote", t("tests.timeout", "The program ran for more than {n} seconds and was stopped. Is there a loop that never ends?", { n: res.limit }))); return; }
        if (res.state === "noload") { box.append(mk("p", "tNote", t("tests.noload", "The program could not start.") + " " + (res.err ? res.err.slice(0, 400) : t("tests.noload_hint", "Check your connection and try again.")))); return; }
        if (res.state === "stopped") return;
        if (res.hidden) { box.append(mk("p", "tNote", t("tests.hidden", "This hidden test failed. Check special cases: zero, one item, negative numbers, repeated values, big numbers."))); if (res.err) box.append(mk("pre", "tErr", res.err.slice(0, 600))); return; }
        drawDiff(box, res.exp, res.got);
        if (res.err) box.append(mk("pre", "tErr", res.err.slice(0, 800)));
      }

      /* ---- the Tests window ---- */
      const dlg = $("tpDlg"), listEl = $("tpList"), sumEl = $("tpSum");
      let last = {};   // tab id -> results of the last run (not saved)
      function drawCases() {
        const f = files[active], t = testsOf(f, true), lock = locked(f), R = last[f.id] || [];
        listEl.textContent = "";
        $("tpFor").textContent = f.name + (f.ch ? " \u00b7 " + t("tests.kind_ch", "challenge") : f.ls ? " \u00b7 " + t("tests.kind_ls", "lesson") : "");
        $("tpLimit").value = t.limit || LIM; $("tpLimit").disabled = lock;
        $("tpAdd").disabled = $("tpFromIn").disabled = lock || t.cases.length >= 50;
        if (!t.cases.length) listEl.append(mk("p", "tNote", window.t("tests.none", "No tests yet. Press Add test, type what the program should read (Input) and what it should print (Expected output), then Run all tests.")));
        t.cases.forEach((c, i) => {
          const row = mk("div", "tpCase"), head = mk("div", "tpHead"), badge = mk("span", "tpBadge"), res = mk("div", "tpRes");
          head.append(mk("strong", "", (c.hidden ? window.t("tests.hidden_n", "Hidden test {n}", { n: i + 1 }) : window.t("tests.test_n", "Test {n}", { n: i + 1 }))), badge);
          const st = R[i] && R[i].state; badge.textContent = st ? label(st) + (R[i].ms ? " \u00b7 " + R[i].ms + " ms" : "") : ""; badge.className = "tpBadge " + (st || "");
          const one = mk("button", "", window.t("ui.run", "Run")); one.type = "button"; one.title = window.t("tests.run_one_title", "Run only this test");
          one.onclick = () => runSome([i]);
          head.append(mk("span", "tGrow"), one);
          if (!lock) { const del = mk("button", "", window.t("dlg.delete", "Delete")); del.type = "button"; del.setAttribute("aria-label", window.t("tests.delete_n", "Delete test {n}", { n: i + 1 })); del.onclick = () => { t.cases.splice(i, 1); (last[f.id] || []).splice(i, 1); saveFiles(); drawCases(); }; head.append(del); }
          row.append(head);
          if (!c.hidden) {
            for (const [key, label] of [["input", window.t("tests.input_label", "Input (what the program reads)")], ["expected", window.t("tests.expected_label", "Expected output")]]) {
              const lab = mk("label", "", label), ta = mk("textarea"); ta.rows = 2; ta.value = c[key]; ta.spellcheck = false; ta.readOnly = lock;
              ta.oninput = () => { c[key] = ta.value.slice(0, 20000); saveSoon(); };
              lab.append(ta); row.append(lab);
            }
          }
          row.append(res); detail(res, c, R[i]); listEl.append(row);
        });
        const R2 = last[f.id];
        sumEl.textContent = R2 && R2.length ? window.t("tests.passed", "{n} of {total} tests passed", { n: R2.filter((x) => x && x.state === "pass").length, total: t.cases.length }) : "";
      }
      async function runSome(idx) {
        const f = files[active];
        if (busy) return;
        if (!testable()) { sumEl.textContent = window.t("tests.unsupported", "Tests work for languages that run in the browser (not HTML, CSS or server languages)."); return; }
        let t = testsOf(f, true);
        if (locked(f)) {   // lessons and challenges: always the current tests and rules
          const kind = f.ls ? "ls" : "ch", it = (await load(kind), find(kind, f.ls || f.ch));
          if (it) { const all = idx.length === t.cases.length; t = f.tests = tests4(kind, it, t.limit); if (all) idx = t.cases.map((_, i) => i); else idx = idx.filter((i) => i < t.cases.length); }
        }
        if (!t.cases.length) { sumEl.textContent = window.t("tests.add_first", "Add a test first."); return; }
        const keep = last[f.id] && last[f.id].length === t.cases.length ? last[f.id] : (last[f.id] = t.cases.map(() => null));
        $("tpRun").disabled = true; $("tpStop").disabled = false; sumEl.textContent = window.t("tests.running", "Running...");
        const sub = { tests: { limit: t.limit, cases: idx.map((i) => t.cases[i]), rules: t.rules }, id: f.id, name: f.name, code: f.code, ch: f.ch, ls: f.ls };
        const out = await runSuite(sub, (n, st, res) => { keep[idx[n]] = res || { state: st, ms: 0 }; if (dlg.open) drawCases(); });
        $("tpRun").disabled = false; $("tpStop").disabled = true;
        if (idx.length === t.cases.length) afterSuite(f, out);
        if (dlg.open) drawCases();
      }
      function openTests() {
        if (!testable()) return;
        testsOf(files[active], true);
        drawCases(); $("tpRun").disabled = busy; $("tpStop").disabled = !busy;
        if (!dlg.open) dlg.showModal();
      }
      $("tpBtn").onclick = openTests;
      $("tpClose").onclick = () => dlg.close();
      $("tpStop").onclick = () => { abort = true; };
      $("tpRun").onclick = () => runSome(testsOf(files[active], true).cases.map((_, i) => i));
      $("tpAdd").onclick = () => { const t = testsOf(files[active], true); if (t.cases.length < 50) { t.cases.push({ input: "", expected: "" }); saveFiles(); drawCases(); } };
      $("tpFromIn").onclick = () => { const t = testsOf(files[active], true); if (t.cases.length < 50) { t.cases.push({ input: files[active].stdin || "", expected: "" }); saveFiles(); drawCases(); } };
      $("tpLimit").onchange = () => { const t = testsOf(files[active], true), n = Math.max(1, Math.min(60, Math.round(Number($("tpLimit").value)) || LIM)); t.limit = n; $("tpLimit").value = n; saveFiles(); };
      dlg.addEventListener("close", () => { if (busy) abort = true; });

      /* ---- the lesson / challenge strip under the toolbar ---- */
      const coach = $("coach"), cBody = $("cBody"), cRes = $("cRes");
      const data = { ls: null, ch: null, lsT: null, chT: null };
      const FILES = { ls: ["lessons.json", "lessons.", "lessons"], ch: ["challenges.json", "challenges.", "challenges"] };   // relative, so a copy in a sub-folder works
      async function getJson(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }
      async function load(kind) {
        const lang = contentLang(kind);
        if (data[kind] && data[kind + "L"] === lang) return true;
        try {
          const f = FILES[kind];
          if (!data[kind]) {
            const list = (await getJson(f[0]))[f[2]], seen = new Set();
            const good = list.filter((it) => validItem(kind, it) && !seen.has(it.id) && seen.add(it.id));
            if (good.length !== list.length) console.warn(f[2] + ": skipped " + (list.length - good.length) + " damaged entries");
            data[kind + "Bad"] = list.length - good.length;
            data[kind] = good;
          }
          const en = await getJson(f[1] + "en.json");
          let loc = {}, failed = false;
          if (lang !== "en") try { loc = await getJson(f[1] + lang + ".json"); } catch { failed = true; }
          const out = {};
          for (const id of Object.keys(en)) out[id] = Object.assign({}, en[id], loc[id], { lang: loc[id] ? lang : "en" });
          data[kind + "T"] = out; data[kind + "L"] = failed ? "" : lang;   // "" = try the translation again next time
          return true;
        } catch { return false; }
      }
      const starterOf = (kind, it, ext) => { const s = kind === "ls" ? it.starter : it.starter && it.starter[ext]; return typeof s === "string" ? s : null; };   // lessons: a string. Challenges: { py, js }
      const validItem = (kind, it) => !!it && typeof it.id === "string" && /^[a-z0-9-]{1,40}$/.test(it.id) && starterOf(kind, it, "py") !== null && (kind === "ls" || starterOf(kind, it, "js") !== null) &&
        Array.isArray(it.tests) && it.tests.length > 0 && it.tests.every((c) => c && typeof c.input === "string" && typeof c.expected === "string") &&
        [].concat(it.require || [], it.forbid || [], it.forbidRaw || []).every((re) => { try { new RegExp(re); return true; } catch { return false; } });
      function setTabCode(f, code) {
        f.code = code;
        for (let n = 0; n < 2; n++) if (files[pane[n]] === f) loadPane(n, true);
        refresh(); saveFiles(); updateDots();
      }
      const find = (kind, id) => (data[kind] || []).find((x) => x.id === id);
      const text = (kind, id) => (data[kind + "T"] && data[kind + "T"][id]) || { title: id, text: "", body: "", task: "", hint: "" };
      function blocks(box, src) {   // tiny format: blank line between paragraphs, ``` fences for code, `x` for inline code
        box.textContent = "";
        const segs = String(src || "").split("```");
        segs.forEach((seg, i) => {
          if (i % 2 === 1) { box.append(mk("pre", "cCode", seg.replace(/^\n|\n$/g, ""))); return; }
          for (const p of seg.split(/\n\s*\n/)) {
            if (!p.trim()) continue;
            const para = mk("p");
            box.append(inline(para, p.trim()));
          }
        });
      }
      function inline(el, src) {   // `x` becomes <code>, so it stays left-to-right inside Hebrew text
        String(src || "").split("`").forEach((s, j) => el.append(j % 2 ? mk("code", "", s) : document.createTextNode(s)));
        return el;
      }
      const levelName = (l) => ({ easy: t("ui.easy", "Easy"), medium: t("ui.medium", "Medium"), hard: t("ui.hard", "Hard") }[l] || l);
      let shownFor = "", hintOn = false;
      function coachSync() {
        const f = files[active], kind = f.ls ? "ls" : f.ch ? "ch" : "";
        $("tpBtn").disabled = !testable();
        $("tpBtn").title = testable() ? t("ui.test_cases_expected_output_run", "Test cases: expected output, Run all, pass or fail with a diff") : t("tests.unsupported_short", "Tests work for languages that run in the browser (not HTML, CSS or server languages)");
        if (!kind) { coach.hidden = true; shownFor = ""; return; }
        coach.hidden = false;
        const key = f.id + kind + (f.ls || f.ch);
        if (key === shownFor) return;
        shownFor = key; hintOn = false;
        load(kind).then((ok) => {
          if (shownFor !== key) return;
          const id = f.ls || f.ch, it = find(kind, id), tx = text(kind, id);
          const list = data[kind] || [], n = list.findIndex((x) => x.id === id) + 1;
          $("cTitle").textContent = (kind === "ls" ? t("coach.lesson_n", "Lesson {n} of {total}: ", { n: n, total: list.length }) : t("coach.challenge", "Challenge: ")) + (ok ? tx.title : id);
          $("cMeta").textContent = kind === "ch" && it ? levelName(it.level) : "";
          cBody.textContent = "";
          if (!ok) { cBody.append(mk("p", "", t("coach.no_text", "Could not load the text. Connect once, then it works offline."))); }
          else {
            const b = mk("div", "cText"); b.dir = dirOf(tx.lang); b.lang = tx.lang;
            blocks(b, kind === "ls" ? tx.body : tx.text); cBody.append(b);
            if (kind === "ls") { const task = mk("p", "cTask"); task.append(mk("strong", "", t("coach.task", "Your task: ")), inline(mk("bdi"), tx.task)); b.append(task); }
            if (tx.hint) { const hint = inline(mk("p", "cHint"), t("coach.hint_text", "Hint: {hint}", { hint: tx.hint })); hint.id = "cHintP"; hint.hidden = true; b.append(hint); }
            if (kind === "ch") {
              const how = mk("div", "cText"); how.dir = window.CronoffI18n ? window.CronoffI18n.dir() : "ltr";
              blocks(how, langOf(f.name) === "js" ? t("coach.read_js", "Read the input with `prompt()` and print with `console.log`. Print only the answer, no extra words. The first two tests are shown; the others are hidden.")
                : t("coach.read_py", "Read the input with `input()` and print with `print`. Print only the answer, no extra words. The first two tests are shown; the others are hidden."));
              cBody.append(how);
            }
          }
          $("cHint").hidden = !ok || !tx.hint;
          $("cReset").hidden = !ok || !it || !!f.ro;
          if (it && !f.ro && f.code.trim() === "undefined") setTabCode(f, starterOf(kind, it, langOf(f.name) === "js" ? "js" : "py"));   // repairs tabs broken by the old bug
          $("cNext").hidden = true;
          coachResult(f);
        });
      }
      function coachResult(f) {
        const o = last["c:" + f.id]; cRes.textContent = "";
        const kind = f.ls ? "ls" : "ch", id = f.ls || f.ch;
        const done = !!progress()[kind][id];
        $("cNext").hidden = !done;
        if (done) cRes.append(mk("p", "cOk", kind === "ls" ? t("coach.lesson_done", "Lesson complete.") : t("coach.solved", "Solved.")));
        if (!o) return;
        const bad = o.results.filter((x) => x.state !== "pass");
        cRes.append(mk("p", o.all ? "cOk" : "cBad", t("tests.passed", "{n} of {total} tests passed", { n: o.passed, total: o.results.length }) + "."));
        o.rules.forEach((m) => { const p = inline(mk("p", "cBad"), m); p.dir = "auto"; cRes.append(p); });
        const first = bad[0];
        if (first) { const c = f.tests.cases[o.results.indexOf(first)], box = mk("div"); cRes.append(box); if (c) { cRes.insertBefore(mk("p", "cNote", t("coach.first_fail", "First failing test: ") + (first.hidden ? t("coach.hidden_test", "a hidden test") : t("coach.input", "Input") + " \u2066" + JSON.stringify(c.input) + "\u2069")), box); } detail(box, c || {}, first); }
      }
      async function check() {
        const f = files[active], kind = f.ls ? "ls" : f.ch ? "ch" : "";
        if (!kind || busy || !testable()) return;
        $("cCheck").disabled = true; cRes.textContent = ""; cRes.append(mk("p", "cNote", t("tests.checking", "Checking...")));
        const it = (await load(kind), find(kind, f.ls || f.ch));
        if (it) f.tests = tests4(kind, it, f.tests && f.tests.limit);   // always the current tests, not an old saved copy
        const out = await runSuite(f);
        last["c:" + f.id] = out; last[f.id] = out.results;
        if (out.all) markDone(kind, f.ls || f.ch);
        saveFiles(); $("cCheck").disabled = false; coachResult(f);
        if (dlg.open) drawCases();
      }
      function afterSuite(f, out) {
        if (f.ls || f.ch) { last["c:" + f.id] = out; if (out.all) markDone(f.ls ? "ls" : "ch", f.ls || f.ch); coachResult(f); }
      }
      $("cCheck").onclick = check;
      $("cReset").onclick = async () => {
        const f = files[active], kind = f.ls ? "ls" : f.ch ? "ch" : "";
        if (!kind || f.ro || !(await load(kind))) return;
        const it = find(kind, f.ls || f.ch);
        if (!it || !(await uiConfirm(t("coach.reset_text", "Replace the code in this tab with the starter code? Your current code will be lost."), t("coach.reset", "Reset to starter"), t("coach.reset", "Reset to starter"), true))) return;
        setTabCode(f, starterOf(kind, it, langOf(f.name) === "js" ? "js" : "py"));
      };
      $("cTests").onclick = openTests;
      $("cHint").onclick = () => { const p = $("cHintP"); if (p) p.hidden = !p.hidden; };
      $("cToggle").onclick = () => { const open = cBody.hidden; cBody.hidden = cRes.hidden = !open; $("cToggle").textContent = open ? t("ui.hide", "Hide") : t("coach.show", "Show"); $("cToggle").setAttribute("aria-expanded", String(open)); };
      $("cNext").onclick = () => { const f = files[active], kind = f.ls ? "ls" : "ch", list = data[kind] || [], i = list.findIndex((x) => x.id === (f.ls || f.ch)); const nx = list[i + 1]; if (nx) (kind === "ls" ? openLesson(nx.id) : openChallenge(nx.id, langOf(f.name) === "js" ? "js" : "py")); else { cRes.append(mk("p", "cOk", t("coach.last", "That was the last one. Well done!"))); } };
      new MutationObserver(coachSync).observe(tabsEl, { childList: true, subtree: true });

      /* ---- open a lesson / challenge in a NEW tab (an existing tab of the same one is reused, never overwritten) ---- */
      const tests4 = (kind, it, limit) => {
        const tx = text(kind, it.id);
        const rules = (list, msgs, extra, fallback) => (list || []).map((re, i) => Object.assign({ re, msg: (msgs || [])[i] || fallback }, extra));
        const missing = t("rules.missing", "Your code is missing something this lesson asks for.");
        const banned = t("rules.banned", "Your code uses something this lesson asks you not to use.");
        return { limit: limit || LIM, cases: it.tests.map((c) => ({ input: c.input, expected: c.expected, hidden: c.hidden ? true : undefined })),
          rules: [].concat(rules(it.require, tx.needs, {}, missing), rules(it.forbid, tx.avoid, { not: true }, banned), rules(it.forbidRaw, tx.avoidRaw, { not: true, raw: true }, banned)) };
      };
      function openLesson(id) {
        load("ls").then((ok) => {
          const it = find("ls", id); if (!ok || !it) return;
          let i = files.findIndex((f) => f.ls === id);
          if (i < 0) {
            if (files.length >= MAX_TABS) { $("lsMsg").textContent = t("ex.tabs_full", "All {n} tabs are in use. Close one, then try again.", { n: MAX_TABS }); return; }
            files.push({ id: newFileId(), name: uniqueName(id.replace(/-/g, "_") + ".py", -1), code: starterOf("ls", it), stdin: "", ls: id, tests: tests4("ls", it) });
            i = files.length - 1;
          }
          $("lsDlg").open && $("lsDlg").close();
          shownFor = ""; switchTo(i);
          // L5: a lesson tab that is already open but empty gets the starter code (a tab with code in it is never overwritten)
          if (!files[i].ro && !files[i].code.trim()) setTabCode(files[i], starterOf("ls", it));
          coachSync();
        });
      }
      function openChallenge(id, lang) {
        load("ch").then((ok) => {
          const it = find("ch", id); if (!ok || !it) return;
          const ext = lang === "js" ? "js" : "py";
          let i = files.findIndex((f) => f.ch === id && langOf(f.name) === ext);
          if (i < 0) {
            if (files.length >= MAX_TABS) { $("chMsg").textContent = t("ex.tabs_full", "All {n} tabs are in use. Close one, then try again.", { n: MAX_TABS }); return; }
            files.push({ id: newFileId(), name: uniqueName(id.replace(/-/g, "_") + "." + ext, -1), code: starterOf("ch", it, ext), stdin: "", ch: id, tests: tests4("ch", it) });
            i = files.length - 1;
          }
          $("chDlg").open && $("chDlg").close();
          shownFor = ""; switchTo(i); coachSync();
        });
      }
      if (window.CronoffI18n) window.CronoffI18n.onChange(() => { shownFor = ""; coachSync(); if ($("tpDlg").open) $("tpDlg").close(); if ($("lsDlg").open) load("ls").then((ok) => ok && drawLessons()); if ($("chDlg").open) load("ch").then((ok) => ok && drawChallenges()); });
      function drawLessons() {
        const box = $("lsList"), p = progress().ls, list = data.ls || [];
        box.textContent = "";
        let nextId = "";
        list.forEach((it, i) => {
          const b = mk("button"), tx = text("ls", it.id); b.type = "button";
          b.dir = dirOf(tx.lang); b.append(mk("span", "", (i + 1) + ". " + tx.title), mk("small", "", p[it.id] ? t("ls.done_mark", "\u2713 done") : ""));
          if (!p[it.id] && !nextId) nextId = it.id;
          b.onclick = () => openLesson(it.id); box.append(b);
        });
        $("lsProg").textContent = list.length ? window.t("ls.progress", "{n} of {total} lessons done", { n: Object.keys(p).filter((x) => list.some((l) => l.id === x)).length, total: list.length }) : "";
        $("lsGo").hidden = !nextId; $("lsGo").onclick = () => openLesson(nextId);
        $("lsGo").textContent = list.length && nextId !== list[0].id ? t("ls.continue", "Continue with the next lesson") : t("ui.start_lesson_1", "Start lesson 1");
      }
      async function openLessons() {
        $("lsMsg").textContent = window.t("ui.loading", "Loading..."); $("lsDlg").showModal();
        if (!(await load("ls"))) { $("lsMsg").textContent = window.t("ls.load_failed", "Could not load the lessons. Connect once, then they work offline."); return; }
        $("lsMsg").textContent = "";
        if (data.lsBad) $("lsMsg").textContent = t("ls.damaged", "{n} damaged entries were skipped.", { n: data.lsBad });
        drawLessons();
      }
      function drawChallenges() {
        const box = $("chList"), p = progress().ch, q = $("chSearch").value.trim().toLowerCase(), lv = $("chLevel").value, hide = $("chHide").checked, list = data.ch || [];
        box.textContent = "";
        for (const it of list) {
          const tx = text("ch", it.id);
          if (lv && it.level !== lv) continue;
          if (hide && p[it.id]) continue;
          if (q && !(tx.title + " " + tx.text + " " + it.level + " " + levelName(it.level)).toLowerCase().includes(q)) continue;
          const b = mk("button"); b.type = "button";
          b.dir = dirOf(tx.lang); b.append(mk("span", "", (p[it.id] ? "\u2713 " : "") + tx.title), mk("small", "", levelName(it.level)));
          b.onclick = () => openChallenge(it.id, $("chLang").value); box.append(b);
        }
        if (list.length && !box.firstChild) box.textContent = t("ch.none", "No challenges match. Change the search or the filters.");
        $("chProg").textContent = list.length ? window.t("ch.progress", "{n} of {total} solved", { n: Object.keys(p).filter((x) => list.some((l) => l.id === x)).length, total: list.length }) : "";
      }
      async function openChallenges() {
        $("chMsg").textContent = window.t("ui.loading", "Loading..."); $("chLangNote").hidden = ["en", "he"].includes((window.CronoffI18n && window.CronoffI18n.lang) || "en"); $("chDlg").showModal();
        if (!(await load("ch"))) { $("chMsg").textContent = window.t("ch.load_failed", "Could not load the challenges. Connect once, then they work offline."); return; }
        $("chMsg").textContent = "";
        if (data.chBad) $("chMsg").textContent = t("ls.damaged", "{n} damaged entries were skipped.", { n: data.chBad });
        drawChallenges();
      }
      $("lsBtn").onclick = openLessons; $("lsClose").onclick = () => $("lsDlg").close();
      $("chBtn").onclick = openChallenges; $("chClose").onclick = () => $("chDlg").close();
      for (const id of ["chSearch", "chLevel", "chHide"]) $(id).addEventListener("input", drawChallenges);
      $("chReset").onclick = async () => {
        const ok = typeof uiConfirm === "function" ? await uiConfirm(t("ch.reset_text", "Your solved challenges and finished lessons on this device will be forgotten."), t("ch.reset_title", "Reset progress?"), t("ui.reset", "Reset"), true) : true;
        if (!ok) return; saveProgress({ ch: {}, ls: {} }); try { localStorage.removeItem("cronoff-meta"); } catch {} drawChallenges(); if ($("lsDlg").open) drawLessons(); coachSync(); const f = files[active]; if (f.ls || f.ch) coachResult(f);
      };
      coachSync();
      return window.CronoffTests = { openLesson, openChallenge, openTests, runAll: () => $("tpRun").click(), openLessons, openChallenges, check, testable, inCoach: () => { const f = files[active]; return !!(f.ls || f.ch); }, hasCases: () => { const t = files[active].tests; return !!(t && t.cases.length); }, run: () => { openTests(); setTimeout(() => $("tpRun").click(), 0); } };
    })();

    /* ----- the commands ----- */
    // def = default shortcut, aliases = extra shortcuts that always work (not changeable), enabled() greys a command out.
    const CMDS = [
      { id: "format", label: "Format code", title: "Format code", group: "Editor", def: "", kw: "prettier beautify indent tidy", enabled: () => !fmtBtn.disabled, run: () => formatCode() },
      { id: "replaceAll", label: "Search and replace in all tabs", title: "Search and replace in all tabs", group: "Editor", def: "", kw: "find replace regex case files", run: () => openSearch() },
      { id: "tests", label: "Open tests", title: "Open tests", group: "Run", def: "", kw: "test cases expected output pass fail check diff", enabled: () => TESTS.testable(), run: () => TESTS.openTests() },
      { id: "runTests", label: "Run all tests", title: "Run all tests", group: "Run", def: "", kw: "check pass fail expected", enabled: () => TESTS.testable() && TESTS.hasCases(), run: () => TESTS.run() },
      { id: "challenges", label: "Challenges", title: "Challenges", group: "Tabs", def: "", kw: "practice puzzles easy medium hard exercise solve", run: () => TESTS.openChallenges() },
      { id: "lessons", label: "Python lessons", title: "Python lessons", group: "Tabs", def: "", kw: "learn tutorial course beginner teach", run: () => TESTS.openLessons() },
      { id: "checkLesson", label: "Check my code (lesson or challenge)", title: "Check my code", group: "Run", def: "", kw: "lesson challenge tests pass", enabled: () => TESTS.inCoach() && TESTS.testable(), run: () => TESTS.check() },
      { id: "examples", label: "Examples gallery", title: "Examples gallery", group: "Tabs", def: "", kw: "sample demo learn", run: () => openExamples() },
      { id: "templates", label: "New from template", title: "New from template", group: "Tabs", def: "", kw: "example starter gallery game", enabled: () => files.length < MAX_TABS, level: templateLevel },
      { id: "findAll", label: "Search all tabs", title: "Search all tabs", group: "Editor", def: "", kw: "find files project text", level: findLevel },
      { id: "timeLimit", label: "Run time limit", title: "Run time limit", group: "Run", def: "", kw: "timeout infinite loop stop", level: limitLevel },
      { id: "palette", label: "Command palette", title: "Command palette", group: "General", def: "Mod+K", aliases: ["F1"], hidden: true, run: () => openPalette() },
      { id: "run", label: "Run", title: "Run", group: "Run", def: "Mod+Enter", aliases: IS_MAC ? ["Ctrl+Enter"] : [], kw: "execute start play", enabled: () => !runBtn.disabled, run: () => run() },
      { id: "stop", label: "Stop", title: "Stop", group: "Run", def: "Mod+.", kw: "halt cancel kill", enabled: () => !stopBtn.disabled, run: () => stopRun(tid()) },
      { id: "debug", label: "Debug", title: "Debug", group: "Debug", def: "F5", kw: "start breakpoints step python javascript run inspect", passWhenOff: true, enabled: () => CD().canStart() || CD().isPaused(), run: () => (CD().isPaused() ? CD().resume("continue") : CD().start(false)) },
      { id: "dbgContinue", label: "Continue", title: "Continue (debugger)", group: "Debug", def: "F8", kw: "resume run breakpoint", passWhenOff: true, enabled: () => CD().isPaused(), run: () => CD().resume("continue") },
      { id: "dbgOver", label: "Step over", title: "Step over (debugger)", group: "Debug", def: "F10", kw: "next line", passWhenOff: true, enabled: () => CD().isPaused(), run: () => CD().resume("over") },
      { id: "dbgIn", label: "Step in", title: "Step in (debugger)", group: "Debug", def: "F11", kw: "into call start first line", passWhenOff: true, enabled: () => CD().canStart() || CD().isPaused(), run: () => (CD().isPaused() ? CD().resume("in") : CD().start(true)) },
      { id: "dbgOut", label: "Step out", title: "Step out (debugger)", group: "Debug", def: "Shift+F11", kw: "return finish function", passWhenOff: true, enabled: () => CD().isPaused(), run: () => CD().resume("out") },
      { id: "dbgStop", label: "Stop debugging", title: "Stop debugging", group: "Debug", def: "Shift+F5", kw: "end halt kill", passWhenOff: true, enabled: () => CD().isActive(), run: () => CD().stop(false) },
      { id: "dbgRestart", label: "Restart debugging", title: "Restart debugging", group: "Debug", def: "Mod+Shift+F5", kw: "again", passWhenOff: true, enabled: () => CD().isActive(), run: () => CD().stop(true) },
      { id: "toggleBp", label: "Toggle Breakpoint", title: "Toggle Breakpoint", group: "Debug", def: "F9", kw: "line stop dot", passWhenOff: true, enabled: () => !!curEd.toggleBp, run: () => CD().toggleAtCursor() },
      { id: "clearBps", label: "Clear All Breakpoints", title: "Clear All Breakpoints", group: "Debug", def: "", kw: "remove delete every dots", enabled: () => CD().hasBps(), run: () => CD().clearAll() },
      { id: "newTab", label: "New tab", title: "New tab", group: "Tabs", def: "Alt+N", kw: "file create add", run: () => addTab() },
      { id: "closeTab", label: "Close tab", title: "Close tab", group: "Tabs", def: "Alt+Shift+W", kw: "file remove delete", enabled: () => files.length > 1, run: () => closeTab(active) },
      { id: "language", label: "Switch language", title: "Switch language", group: "Editor", def: "Alt+Shift+L", kw: "python javascript sql lua ruby c++", enabled: () => !langSel.disabled, level: langLevel },
      { id: "theme", label: "Change theme", title: "Change theme", group: "Look", def: "Alt+T", kw: "colors dark light", level: themeLevel },
      { id: "fontSize", label: "Change font size", title: "Change font size", group: "Look", def: "Alt+Z", kw: "text zoom bigger smaller", level: fontLevel },
      { id: "split", label: "Toggle split", title: "Toggle split", group: "Layout", def: "Mod+\\", kw: "panes side by side two editors", enabled: () => !isNarrow(), run: () => { toggleSplit(); codeEl.focus(); } },
      { id: "dock", label: "Dock console", title: () => (dockNow() === "right" ? t("cmd.dock.bottom", "Dock console at the bottom") : t("cmd.dock.right", "Dock console on the right")), group: "Layout", def: "Alt+Shift+D", kw: "output move rotate", enabled: () => !isNarrow(),
        run: () => { window.CronoffLayout.toggleDock(); applyLayout(); } },
      { id: "layDefault", label: "Layout: Default", title: "Layout: Default", group: "Layout", def: "", kw: "preset panels editor output", enabled: () => !isNarrow(), run: () => window.CronoffLayout.preset("default") },
      { id: "layFocus", label: "Layout: Focus", title: "Layout: Focus", group: "Layout", def: "", kw: "preset editor only zen", run: () => window.CronoffLayout.preset("focus") },
      { id: "laySide", label: "Layout: Side-by-side", title: "Layout: Side-by-side", group: "Layout", def: "", kw: "preset editor output columns", enabled: () => !isNarrow(), run: () => window.CronoffLayout.preset("side") },
      { id: "layDebug", label: "Layout: Debug", title: "Layout: Debug", group: "Layout", def: "", kw: "preset variables call stack", enabled: () => !isNarrow(), run: () => window.CronoffLayout.preset("debug") },
      { id: "layStacked", label: "Layout: Stacked", title: "Layout: Stacked", group: "Layout", def: "", kw: "preset phone column tabs", run: () => window.CronoffLayout.preset("stacked") },
      { id: "layReset", label: "Layout: Reset", title: "Layout: Reset", group: "Layout", def: "", kw: "preset default restore panels", run: () => window.CronoffLayout.reset() },
      { id: "togSidebar", label: "Toggle Sidebar", title: "Toggle Sidebar", group: "Layout", def: "Mod+B", kw: "files explorer panel", run: () => window.CronoffLayout.toggle("sidebar") },
      { id: "togOutput", label: "Toggle Output", title: "Toggle Output", group: "Layout", def: "", kw: "preview graphics panel", run: () => window.CronoffLayout.toggle("output") },
      { id: "togTerminal", label: "Toggle Terminal", title: "Toggle Terminal", group: "Layout", def: "Mod+J", kw: "console bottom panel text", run: () => window.CronoffLayout.toggle("terminal") },
      { id: "togStdin", label: "Toggle Stdin", title: "Toggle Stdin", group: "Layout", def: "", kw: "input panel", run: () => window.CronoffLayout.toggle("stdin") },
      { id: "packages", label: "Open Packages", title: "Open Packages", group: "Open", def: "Alt+P", kw: "pip micropip npm install modules", run: () => $("pkgBtn").click() },
      { id: "settings", label: "Open Settings", title: "Open Settings", group: "Open", def: "Mod+,", kw: "options preferences keymap vim emacs", run: () => { setPanelOpen(true); $("setClose").focus(); } },
      { id: "clear", label: "Clear console", title: "Clear console", group: "Output", def: "Alt+C", kw: "output empty wipe", run: () => clearOut(tid()) },
      { id: "save", label: "Save", title: "Save", group: "File", def: "Mod+S", kw: "download store write disk", run: () => saveCmd() },
      { id: "saveAll", label: "Save All", title: () => (window.CronoffFS.hasFolder() ? t("cmd.saveAll", "Save All") : t("cmd.saveAll.zip", "Save All (download as zip)")), group: "File", def: "Mod+Shift+S", kw: "every tabs files write disk zip", run: () => window.CronoffFS.saveAll() },
      { id: "openFolder", label: "Open Folder", title: () => (window.CronoffFS.canFolder() ? t("cmd.openFolder", "Open Folder") : t("cmd.openFolder.files", "Open Files (this browser cannot open folders)")), group: "File", def: "", kw: "directory project files sidebar disk computer", run: () => window.CronoffFS.openFolder() },
      { id: "closeFolder", label: "Close Folder", title: "Close Folder", group: "File", def: "", kw: "directory project forget sidebar", enabled: () => window.CronoffFS.hasFolder(), run: () => window.CronoffFS.closeFolder() },
      { id: "share", label: "Share", title: "Share", group: "File", def: "", kw: "link url copy fork read-only send tab code", run: () => window.CronoffShare.open() },
      { id: "live", label: "Live pair coding", title: "Live pair coding", group: "File", def: "", kw: "together collaborate room cursor invite friend share edit realtime", run: () => $("liveBtn").click() },
      { id: "liveLeave", label: "Leave live session", title: "Leave live session", group: "File", def: "", kw: "stop end disconnect together", enabled: () => !!(window.CronoffLive && window.CronoffLive.active()), run: () => window.CronoffLive.leave() },
      { id: "backupSave", label: "Back up all tabs", title: "Back up all tabs", group: "File", def: "", kw: "export download file transfer device domain sync", enabled: () => !!window.CronoffBackup, run: () => window.CronoffBackup.save() },
      { id: "backupLoad", label: "Restore from backup", title: "Restore from backup", group: "File", def: "", kw: "import upload file transfer device domain sync", enabled: () => !!window.CronoffBackup, run: () => window.CronoffBackup.restore() },
      { id: "ghConnect", label: "Connect GitHub", title: "Connect GitHub", group: "GitHub", def: "", kw: "git account token sign in login oauth disconnect", enabled: () => !!window.CronoffGitHub, run: () => window.CronoffGitHub.open("connect") },
      { id: "ghGist", label: "Push to Gist", title: "Push to Gist", group: "GitHub", def: "", kw: "github upload save secret public share tab", enabled: () => !!window.CronoffGitHub, run: () => window.CronoffGitHub.open("gist") },
      { id: "ghRepo", label: "Push to Repo", title: "Push to Repo", group: "GitHub", def: "", kw: "github repository commit branch pull request upload", enabled: () => !!window.CronoffGitHub, run: () => window.CronoffGitHub.open("repo") },
      { id: "ghLoad", label: "Load Gist", title: "Load Gist", group: "GitHub", def: "", kw: "github open import url id download tabs", enabled: () => !!window.CronoffGitHub, run: () => window.CronoffGitHub.open("load") },
      { id: "saveVersion", label: "Save Version", title: "Save Version", group: "History", def: "", kw: "snapshot checkpoint label history version", enabled: () => !files[active].ro, run: () => window.CronoffSync.saveVersion() },
      { id: "history", label: "Open History", title: "Open History", group: "History", def: "", kw: "versions restore diff compare older snapshots", enabled: () => !files[active].ro, run: () => window.CronoffSync.openHistory() },
      { id: "syncNow", label: "Sync Now", title: "Sync Now", group: "History", def: "", kw: "cloud account upload download save online", run: () => window.CronoffSync.syncNow({ manual: true }) },
      { id: "files", label: "Toggle Files sidebar", title: "Toggle Files sidebar", group: "Open", def: "", kw: "explorer tree folder panel", run: () => window.CronoffFS.toggle() },
    ];
    const CD = () => window.CronoffDebug;
    const byId = Object.create(null);
    CMDS.forEach((c) => { byId[c.id] = c; });
    const titleOf = (c) => (typeof c.title === "function" ? c.title() : t("cmd." + c.id, c.title));
    const labelOf = (c) => (typeof c.title === "function" ? t("cmd." + c.id + ".label", c.label) : c.label === c.title ? t("cmd." + c.id, c.title) : t("cmd." + c.id + ".label", c.label));
    const groupOf = (c) => t("group." + c.group, c.group);
    const bindOf = (c) => (Object.prototype.hasOwnProperty.call(custom, c.id) ? custom[c.id] : c.def) || "";
    let byCombo = new Map();
    function rebuild() {
      byCombo = new Map();
      for (const c of CMDS) { for (const a of c.aliases || []) if (!byCombo.has(a)) byCombo.set(a, c); }
      for (const c of CMDS) { const b = bindOf(c); if (b && !byCombo.has(b)) byCombo.set(b, c); }
      palBtn.title = t("palette.button", "Command palette ({keys})", { keys: fmtCombo(bindOf(byId.palette)) || "F1" });
    }
    function remember(id) { recent = [id].concat(recent.filter((x) => x !== id)).slice(0, 8); saveJson(RKEY, recent); }
    function runCmd(c) {                          // from a shortcut
      if (c.level) { openPalette(c); return; }
      remember(c.id); c.run();
    }

    /* ----- fuzzy search ----- */
    const isBound = (ch) => ch === undefined || /[\s\-_/]/.test(ch);
    function fuzzy1(q, text) {                    // one word against one text: { score, idx } or null
      const t = text.toLowerCase();
      const at = t.indexOf(q);
      if (at >= 0) { const idx = []; for (let i = 0; i < q.length; i++) idx.push(at + i); return { score: 200 - at + (isBound(t[at - 1]) ? 60 : 0) - (t.length - q.length) * 0.5, idx }; }
      for (const wordsFirst of [true, false]) {   // letters in order: first try to land them on the starts of words, then anywhere
        const idx = []; let ti = 0, ok = true;
        for (const ch of q) {
          let f = -1;
          for (let j = ti; j < t.length; j++) if (t[j] === ch && (!wordsFirst || isBound(t[j - 1]))) { f = j; break; }
          if (f < 0) { ok = false; break; }
          idx.push(f); ti = f + 1;
        }
        if (!ok) continue;
        let score = 0;
        idx.forEach((j, n) => { score += 10 + (n && j === idx[n - 1] + 1 ? 15 : 0) + (isBound(t[j - 1]) ? 12 : 0) - (n ? Math.min(10, j - idx[n - 1] - 1) : 0); });
        return { score, idx };
      }
      return null;
    }
    function match(query, title, extra) {         // every word of the query must match the title (or the group and keywords)
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return { score: 0, idx: [] };
      let score = 0; const idx = new Set();
      for (const w of words) {
        const m = fuzzy1(w, title);
        if (m) { score += m.score; m.idx.forEach((i) => idx.add(i)); continue; }
        const x = extra ? fuzzy1(w, extra) : null;
        if (!x) return null;
        score += x.score * 0.4;
      }
      return { score, idx };
    }

    /* ----- the palette ----- */
    let pal = { level: null, rows: [], sel: -1, chosen: false };
    const rootItems = () => CMDS.filter((c) => !c.hidden).map((c) => ({
      cmd: c, label: titleOf(c), extra: c.group + " " + (c.kw || ""), group: groupOf(c), combo: bindOf(c), more: !!c.level, enabled: c.enabled ? !!c.enabled() : true,
    }));
    function rowsFor(query) {
      const items = pal.level ? pal.level.items.map((it, n) => ({ it, label: it.label, extra: "", enabled: true, current: !!it.current, order: n })) : rootItems().map((r, n) => Object.assign(r, { order: n }));
      const rank = (r) => { const k = r.cmd ? recent.indexOf(r.cmd.id) : -1; return k < 0 ? 99 : k; };
      let out;
      if (!query.trim()) {
        out = items.map((r) => Object.assign(r, { idx: new Set(), score: 0 }));
        if (!pal.level) out.sort((a, b) => rank(a) - rank(b) || a.order - b.order);     // recently used first
      } else {
        out = [];
        for (const r of items) { const m = match(query, r.label, r.extra); if (m) out.push(Object.assign(r, { idx: m.idx, score: m.score + (r.cmd && recent.includes(r.cmd.id) ? 20 - rank(r) * 2 : 0) })); }
        out.sort((a, b) => b.score - a.score || a.order - b.order);
      }
      return out;
    }
    const hilite = (text, idx) => {
      const f = document.createDocumentFragment();
      let run = "", on = false;
      const flush = () => { if (!run) return; if (on) { const b = document.createElement("b"); b.textContent = run; f.appendChild(b); } else f.appendChild(document.createTextNode(run)); run = ""; };
      for (let i = 0; i < text.length; i++) { const h = idx.has(i); if (h !== on) { flush(); on = h; } run += text[i]; }
      flush();
      return f;
    };
    function render(keepSel) {
      const q = palIn.value;
      const prev = keepSel && pal.rows[pal.sel] ? pal.rows[pal.sel] : null;
      pal.rows = rowsFor(q);
      palList.textContent = "";
      pal.rows.forEach((r, n) => {
        const li = document.createElement("li");
        li.id = "palOpt" + n; li.setAttribute("role", "option"); li.dataset.n = String(n);
        if (!r.enabled) li.setAttribute("aria-disabled", "true");
        const t = document.createElement("span"); t.className = "palT"; t.appendChild(hilite(r.label, r.idx)); li.appendChild(t);
        if (r.current) { const c = document.createElement("span"); c.className = "palCur"; c.textContent = "\u2713"; c.title = "In use"; li.appendChild(c); }
        if (r.group && !pal.level) { const g = document.createElement("span"); g.className = "palG"; g.textContent = r.group; li.appendChild(g); }
        if (r.more) { const m = document.createElement("span"); m.className = "palMore"; m.setAttribute("aria-hidden", "true"); m.textContent = "\u203A"; li.appendChild(m); }
        if (r.combo) { const k = document.createElement("kbd"); k.textContent = fmtCombo(r.combo); li.appendChild(k); }
        palList.appendChild(li);
      });
      palEmpty.hidden = pal.rows.length > 0;
      palCount.textContent = pal.rows.length ? t("pal.results", "Results: {n}", { n: pal.rows.length }) : t("ui.no_matching_command", "No matching command");
      let first = prev ? pal.rows.indexOf(prev) : -1;
      if (first < 0) first = pal.rows.findIndex((r) => r.enabled);
      if (pal.level && !palIn.value.trim()) { const c = pal.rows.findIndex((r) => r.current); if (c >= 0) first = c; }   // a sub-list starts on what is in use now
      setSel(first, true);
    }
    function setSel(n, scroll) {
      pal.sel = n;
      Array.from(palList.children).forEach((li, i) => li.setAttribute("aria-selected", String(i === n)));
      const li = palList.children[n];
      if (li) { palIn.setAttribute("aria-activedescendant", li.id); if (scroll !== false) li.scrollIntoView({ block: "nearest" }); } else palIn.removeAttribute("aria-activedescendant");
      const r = pal.rows[n];
      if (pal.level && pal.level.kind === "theme") { if (r && r.it && r.it.preview) r.it.preview(); else look.preview(null); }   // see the theme while you move over it
    }
    function move(d) {
      const ok = pal.rows.map((r, i) => (r.enabled ? i : -1)).filter((i) => i >= 0);
      if (!ok.length) return;
      let at = ok.indexOf(pal.sel);
      at = at < 0 ? (d > 0 ? 0 : ok.length - 1) : (at + d + ok.length) % ok.length;
      setSel(ok[at]);
    }
    function crumb() {
      palCrumb.hidden = !pal.level;
      palCrumb.textContent = pal.level ? pal.level.title + " \u203A" : "";
      palIn.placeholder = pal.level ? t("pal.filter", "Type to filter...") : t("ui.type_a_command", "Type a command...");
      palIn.setAttribute("aria-label", pal.level ? t("pal.filter_aria", "{title}: type to filter", { title: pal.level.title }) : t("pal.command_aria", "Type a command"));
    }
    function openLevel(cmd) {
      pal.level = Object.assign({ cmd, title: titleOf(cmd) }, cmd.level());
      palIn.value = ""; crumb(); render(false);
    }
    function backToRoot() {
      if (pal.level && pal.level.kind === "theme") look.preview(null);
      pal.level = null; palIn.value = ""; crumb(); render(false);
    }
    function choose(r) {
      if (!r || !r.enabled) return;
      if (r.cmd && r.cmd.level) { openLevel(r.cmd); return; }
      pal.chosen = true;
      const cmd = r.cmd || (pal.level && pal.level.cmd), fn = r.cmd ? r.cmd.run : r.it.run;
      palDlg.close();                              // closing gives the focus back to where you were; then the command runs
      if (cmd) remember(cmd.id);
      fn();
    }
    function openPalette(startCmd) {
      if (palDlg.open) return;
      pal = { level: null, rows: [], sel: -1, chosen: false };
      palIn.value = "";
      if (startCmd && startCmd.level) pal.level = Object.assign({ cmd: startCmd, title: titleOf(startCmd) }, startCmd.level());
      crumb();
      palDlg.showModal();
      render(false);
      palIn.focus();
    }
    palIn.addEventListener("input", () => render(false));
    palIn.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      const k = e.key;
      if (k === "ArrowDown") { e.preventDefault(); move(1); }
      else if (k === "ArrowUp") { e.preventDefault(); move(-1); }
      else if (k === "PageDown") { e.preventDefault(); move(5); }
      else if (k === "PageUp") { e.preventDefault(); move(-5); }
      else if (k === "Enter") { e.preventDefault(); choose(pal.rows[pal.sel]); }
      else if (k === "Backspace" && !palIn.value && pal.level) { e.preventDefault(); backToRoot(); }
    });
    palList.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) choose(pal.rows[+li.dataset.n]); });
    palList.addEventListener("pointermove", (e) => { if (e.pointerType !== "mouse") return; const li = e.target.closest("li"); if (li && +li.dataset.n !== pal.sel && pal.rows[+li.dataset.n].enabled) setSel(+li.dataset.n, false); });
    palDlg.addEventListener("click", (e) => { if (e.target === palDlg) palDlg.close(); });       // the dark area around the box
    $("palClose").addEventListener("click", () => palDlg.close());
    palDlg.addEventListener("close", () => { look.preview(null); palList.textContent = ""; });
    palBtn.addEventListener("click", () => openPalette());

    /* ----- keyboard: one handler for every shortcut ----- */
    const keyRec = { on: false };                  // true while a shortcut button in Settings waits for new keys
    document.addEventListener("keydown", (e) => {
      if (keyRec.on || e.isComposing) return;
      const combo = comboOf(e);
      if (!combo) return;
      const cmd = byCombo.get(combo);
      if (!cmd) return;
      if (palDlg.open) { if (cmd.id === "palette") { e.preventDefault(); e.stopPropagation(); palDlg.close(); } return; }
      if (document.querySelector("dialog[open]")) return;
      const ed = eds.find((x) => x.hasFocus);       // Vim and Emacs keep the keys they use while you type in the editor (Ctrl+K is kill-line in Emacs: F1 opens the palette there)
      if (ed && ed.keymapOwns(e) && !(cmd.aliases || []).includes(combo)) return;
      const off = cmd.enabled && !cmd.enabled();
      if (off && cmd.passWhenOff) return;     // Phase 11: F5 / F10 / F11 keep their browser meaning when the debugger cannot use them
      e.preventDefault(); e.stopPropagation();
      if (e.repeat) return;
      if (off) {   // say why Run does nothing (no code server, offline, still loading); a running program needs no note
        if (cmd.id === "run" && !runs[tid()]) write(statusEl.textContent + "\n", "info", tid());
        return;
      }
      runCmd(cmd);
    }, true);
    window.CronoffKeys = { run: (id) => { const c = byId[id]; if (c && (!c.enabled || c.enabled())) runCmd(c); }, open: () => openPalette() };

    /* ----- keymap choice ----- */
    const HINTS = {
      get default() { return t("keymap.hint_default", "The editor as it always was."); },
      get vim() { return t("keymap.hint_vim", "Starts in NORMAL mode: press i to type, Esc to leave INSERT. :w saves, :run runs. Ctrl+letter keys that Vim uses stay with Vim in NORMAL mode."); },
      get emacs() { return t("keymap.hint_emacs", "Ctrl and Alt keys that Emacs uses (such as Ctrl+K kill-line and Ctrl+S search) belong to Emacs while you type; the palette still opens with F1."); },
    };
    const hasEngines = !!(window.CM && window.CM.vim && window.CM.emacs);
    function applyKeymap() {
      eds.forEach((x) => x.setKeymap(settings.keymap));
      kmSel.value = eds[0].keymapMode;
      let h = hasEngines ? HINTS[eds[0].keymapMode] : t("keymap.no_engines", "Vim and Emacs need the editor file vendor/codemirror/cm.js, which did not load.");
      if (hasEngines && coarseMq.matches && eds[0].keymapMode !== "default") h += " They work best with a physical keyboard.";
      kmHint.textContent = h;
      document.body.dataset.keymap = eds[0].keymapMode;
    }
    if (!["default", "vim", "emacs"].includes(settings.keymap)) settings.keymap = "default";
    kmSel.disabled = !hasEngines;
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => { applyKeymap(); renderKeys(); });
    kmSel.addEventListener("change", () => { settings.keymap = kmSel.value; persist(); applyKeymap(); });

    /* ----- Settings > Keys: change a shortcut ----- */
    const RESERVED = new Set(["Mod+T", "Mod+N", "Mod+W", "Mod+Shift+T", "Mod+Shift+N", "Mod+Shift+W", "Mod+Tab", "Mod+L", "Mod+R", "Mod+Shift+R", "Mod+Q", "Mod+Shift+Q", "Alt+F4", "Mod+Shift+Delete"]);
    const warnText = (id, msg, ok) => { keyWarn.hidden = !msg; keyWarn.className = ok ? "ok" : ""; keyWarn.textContent = msg || ""; return keyWarn; };
    let rec = null;                                // { cmd, btn, pending }
    function shown(c) { const b = bindOf(c); return b ? fmtCombo(b) : window.t("keys.none_shown", "None"); }
    function renderKeys() {
      keysList.textContent = "";
      for (const c of CMDS) {
        const li = document.createElement("li");
        const nm = document.createElement("span"); nm.textContent = labelOf(c);
        const b = document.createElement("button"); b.type = "button"; b.className = "keyBtn" + (bindOf(c) ? "" : " none"); b.dataset.id = c.id;
        b.textContent = shown(c);
        b.setAttribute("aria-label", t("keys.shortcut_aria", "{name} shortcut: {keys}. Press to change.", { name: labelOf(c), keys: bindOf(c) ? fmtCombo(bindOf(c)) : t("keys.none", "none") }));
        b.addEventListener("click", () => startRec(c, b));
        b.addEventListener("keydown", (e) => onRecKey(e, c, b));
        b.addEventListener("blur", (e) => { if (rec && rec.btn === b && !(keyWarn.contains(e.relatedTarget))) endRec(); });
        li.append(nm, b); keysList.appendChild(li);
      }
    }
    function endRec() { rec = null; keyRec.on = false; renderKeys(); }
    function startRec(c, b) {
      if (rec) { renderKeys(); b = keysList.querySelector('[data-id="' + c.id + '"]'); }
      rec = { cmd: c, btn: b }; keyRec.on = true;
      warnText("", ""); b.textContent = window.t("keys.press", "Press keys..."); b.classList.add("rec"); b.focus();
    }
    function setBinding(c, combo) {
      if (combo === c.def) delete custom[c.id]; else custom[c.id] = combo;
      saveJson(BKEY, custom); rebuild();
    }
    function notes(combo, c) {                     // things worth knowing about a shortcut, shown after it is saved
      const out = [];
      const k = combo.split("+").pop();
      if (RESERVED.has(combo)) out.push(window.t("keys.browser_keeps", "The browser may keep {keys} for itself (the installed app can use it).", { keys: fmtCombo(combo) }));
      const km = eds[0].keymapMode;
      if (km === "emacs" || km === "vim") {
        const fake = { ctrlKey: !IS_MAC ? combo.includes("Mod") : combo.includes("Ctrl"), altKey: combo.includes("Alt"), shiftKey: combo.includes("Shift"), metaKey: false, code: /^[A-Z]$/.test(k) ? "Key" + k : /^\d$/.test(k) ? "Digit" + k : "" };
        if (fake.code && fake.ctrlKey && km === "vim" && "abcdefhijmnoprtuvwxyz".includes(k.toLowerCase())) out.push(window.t("keys.vim_uses", "Vim uses {keys} in NORMAL mode: Vim wins there.", { keys: fmtCombo(combo) }));
        if (fake.code && km === "emacs" && (fake.ctrlKey || fake.altKey) && eds[0].keymapOwns(fake)) out.push(window.t("keys.emacs_uses", "Emacs uses {keys}: Emacs wins while you type in the editor.", { keys: fmtCombo(combo) }));
      }
      return out.join(" ");
    }
    function apply(c, combo) {
      setBinding(c, combo);
      const n = notes(combo, c);
      endRec();
      warnText("", (combo ? t("keys.saved_for", "{keys} saved for {name}.", { keys: fmtCombo(combo), name: labelOf(c) }) : t("keys.no_shortcut", "{name} has no shortcut now.", { name: labelOf(c) })) + (n ? " " + n : ""), true);
      const b = keysList.querySelector('[data-id="' + c.id + '"]'); if (b) b.focus();
    }
    function onRecKey(e, c, b) {
      if (!rec || rec.btn !== b) return;
      if (e.key === "Tab" && !e.ctrlKey && !e.altKey && !e.metaKey) return;               // moving on: the blur ends it
      if (e.isComposing) return;
      const k = keyNameOf(e);
      if (!k) return;                                                                        // only Ctrl / Shift / Alt so far
      e.preventDefault(); e.stopPropagation();
      const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
      if (plain && k === "Esc") { endRec(); warnText("", ""); b = keysList.querySelector('[data-id="' + c.id + '"]'); if (b) b.focus(); return; }
      if (plain && (k === "Backspace" || k === "Delete")) { apply(c, ""); return; }
      const combo = comboOf(e);
      if (!combo) return;
      const ok = /^F\d+$/.test(k) || /(^|\+)(Mod|Ctrl|Alt)\+/.test(combo);
      if (!ok) { warnText("", window.t("keys.use_modifier", "Use Ctrl, Alt or {mod} with a key (or a function key), so typing is never hijacked.", { mod: IS_MAC ? "Cmd" : "Ctrl" })); return; }
      const other = CMDS.find((x) => x !== c && (bindOf(x) === combo || (x.aliases || []).includes(combo)));
      if (other) {
        const fixed = (other.aliases || []).includes(combo);
        const who = { keys: fmtCombo(combo), name: labelOf(other) };
        const w = warnText("", fixed ? window.t("keys.used_fixed", "{keys} is already used by {name} and cannot be taken from it.", who) : window.t("keys.used_by", "{keys} is already used by {name}.", who));
        if (!fixed) {
          const rep = document.createElement("button"); rep.type = "button"; rep.textContent = t("keys.use_it_for", "Use it for {name}", { name: labelOf(c) });
          rep.title = window.t("keys.take_from", "Take it from {name} (which then has no shortcut)", { name: labelOf(other) });
          const no = document.createElement("button"); no.type = "button"; no.textContent = window.t("live.cancel", "Cancel");
          rep.addEventListener("pointerdown", (ev) => ev.preventDefault()); no.addEventListener("pointerdown", (ev) => ev.preventDefault());
          rep.addEventListener("click", () => { setBinding(other, ""); apply(c, combo); });
          no.addEventListener("click", () => { endRec(); warnText("", ""); const bb = keysList.querySelector('[data-id="' + c.id + '"]'); if (bb) bb.focus(); });
          w.append(" ", rep, no);
        }
        return;
      }
      apply(c, combo);
    }
    $("keysReset").addEventListener("click", async () => {
      if (!(await uiConfirm(window.t("keys.reset_msg", "Every shortcut goes back to its default."), window.t("keys.reset_title", "Reset shortcuts?"), window.t("ui.reset", "Reset"), true))) return;
      custom = {}; saveJson(BKEY, custom); rebuild(); renderKeys(); warnText("", window.t("keys.reset_done", "All shortcuts are back to the defaults."), true);
    });

    rebuild(); renderKeys(); applyKeymap();
  })();

  /* ---------- Phase 7: share links (code, language and Input in the address, no server, no account) ---------- */
  // A link looks like  https://site/#share=v1.z.<payload>   (z = deflate-compressed, r = plain: used only when compressing would make it longer).
  // The payload is JSON ({v, m: "r" read-only | "f" forkable, a: active tab, t: [{n name, l language, c code, i Input}]}), compressed with the
  // browser's CompressionStream ("deflate" = zlib) and written as base64url. Browsers without CompressionStream use the small deflate / inflate
  // below (no library). Everything after the # stays in the browser: it is never sent to any server. Opening a link never runs the code.
  // SHARE_CODEC_START
  const SHARE_CODEC = (() => {
    const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
    const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
    const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
    const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    const err = (code) => { const e = new Error(code); e.shareCode = code; return e; };   // code: short | damaged | chars | big
    let nativeOn = true;

    function adler32(u8) {
      let a = 1, b = 0;
      for (let i = 0; i < u8.length;) {
        const end = Math.min(i + 3800, u8.length);
        for (; i < end; i++) { a += u8[i]; b += a; }
        a %= 65521; b %= 65521;
      }
      return ((b << 16) | a) >>> 0;
    }

    /* ----- inflate (raw deflate -> bytes) ----- */
    const build = (lens, n) => {                  // canonical Huffman table: counts per length + symbols in code order
      const count = new Uint16Array(16), symbol = new Uint16Array(n), offs = new Uint16Array(16);
      for (let i = 0; i < n; i++) count[lens[i]]++;
      for (let i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
      for (let i = 0; i < n; i++) if (lens[i]) symbol[offs[lens[i]]++] = i;
      return { count, symbol };
    };
    let FIXED = null;
    const fixed = () => {
      if (FIXED) return FIXED;
      const l = new Uint8Array(288);
      for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      return (FIXED = { l: build(l, 288), d: build(new Uint8Array(30).fill(5), 30) });
    };
    function inflateRaw(src, max) {
      let pos = 0, bitBuf = 0, bitCnt = 0, n = 0, out = new Uint8Array(Math.min(Math.max(src.length * 4, 1024), max));
      const need = (k) => {
        if (n + k <= out.length) return;
        if (n + k > max) throw err("big");
        let sz = out.length * 2; while (sz < n + k) sz *= 2;
        const o = new Uint8Array(Math.min(sz, max)); o.set(out.subarray(0, n)); out = o;
      };
      const bits = (k) => {
        let v = bitBuf;
        while (bitCnt < k) { if (pos >= src.length) throw err("short"); v |= src[pos++] << bitCnt; bitCnt += 8; }
        bitBuf = v >>> k; bitCnt -= k;
        return v & ((1 << k) - 1);
      };
      const decode = (h) => {
        let code = 0, first = 0, index = 0;
        for (let len = 1; len <= 15; len++) {
          code |= bits(1);
          const c = h.count[len];
          if (code - c < first) return h.symbol[index + (code - first)];
          index += c; first += c; first <<= 1; code <<= 1;
        }
        throw err("damaged");
      };
      let last;
      do {
        last = bits(1);
        const type = bits(2);
        if (type === 0) {                                                  // stored
          bitBuf = 0; bitCnt = 0;
          if (pos + 4 > src.length) throw err("short");
          const len = src[pos] | (src[pos + 1] << 8), nlen = src[pos + 2] | (src[pos + 3] << 8);
          if ((len ^ 0xffff) !== nlen) throw err("damaged");
          pos += 4;
          if (pos + len > src.length) throw err("short");
          need(len); out.set(src.subarray(pos, pos + len), n); n += len; pos += len;
        } else if (type === 1 || type === 2) {                             // fixed or dynamic Huffman codes
          let lc, dc;
          if (type === 1) { const f = fixed(); lc = f.l; dc = f.d; }
          else {
            const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
            if (nlen > 286 || ndist > 30) throw err("damaged");
            const cll = new Uint8Array(19);
            for (let i = 0; i < ncode; i++) cll[ORDER[i]] = bits(3);
            const cl = build(cll, 19), all = new Uint8Array(nlen + ndist);
            for (let i = 0; i < nlen + ndist;) {
              const sym = decode(cl);
              if (sym < 16) all[i++] = sym;
              else {
                let rep, val = 0;
                if (sym === 16) { if (i === 0) throw err("damaged"); val = all[i - 1]; rep = 3 + bits(2); }
                else if (sym === 17) rep = 3 + bits(3);
                else rep = 11 + bits(7);
                if (i + rep > nlen + ndist) throw err("damaged");
                while (rep--) all[i++] = val;
              }
            }
            if (!all[256]) throw err("damaged");
            lc = build(all.subarray(0, nlen), nlen); dc = build(all.subarray(nlen), ndist);
          }
          for (;;) {
            let sym = decode(lc);
            if (sym < 256) { need(1); out[n++] = sym; }
            else if (sym === 256) break;
            else {
              sym -= 257;
              if (sym >= 29) throw err("damaged");
              const len = LBASE[sym] + bits(LEXT[sym]), ds = decode(dc);
              if (ds >= 30) throw err("damaged");
              const dist = DBASE[ds] + bits(DEXT[ds]);
              if (dist > n) throw err("damaged");
              need(len);
              for (let k = 0; k < len; k++) { out[n] = out[n - dist]; n++; }
            }
          }
        } else throw err("damaged");
      } while (!last);
      return { data: out.subarray(0, n), end: pos };
    }
    function zlibInflate(src, max) {
      if (src.length < 6) throw err("short");
      const cmf = src[0], flg = src[1];
      if ((cmf & 15) !== 8 || ((cmf << 8) | flg) % 31 !== 0 || (flg & 32)) throw err("damaged");
      const r = inflateRaw(src.subarray(2), max), end = 2 + r.end;
      if (end + 4 > src.length) throw err("short");
      const want = ((src[end] << 24) | (src[end + 1] << 16) | (src[end + 2] << 8) | src[end + 3]) >>> 0;
      if (adler32(r.data) !== want) throw err("damaged");
      return r.data;
    }

    /* ----- deflate (bytes -> zlib): LZ77 with hash chains + the fixed Huffman code (smaller than stored, simple, and every inflater reads it) ----- */
    function zlibDeflate(data) {
      const bytes = [0x78, 0x9c];
      let bb = 0, bn = 0;
      const put = (v, k) => { bb |= v << bn; bn += k; while (bn >= 8) { bytes.push(bb & 255); bb >>>= 8; bn -= 8; } };
      const rev = (c, k) => { let r = 0; for (let i = 0; i < k; i++) { r = (r << 1) | (c & 1); c >>= 1; } return r; };
      const lit = (s) => {
        if (s < 144) put(rev(0x30 + s, 8), 8);
        else if (s < 256) put(rev(0x190 + s - 144, 9), 9);
        else if (s < 280) put(rev(s - 256, 7), 7);
        else put(rev(0xc0 + s - 280, 8), 8);
      };
      const n = data.length, head = new Int32Array(1 << 15).fill(-1), prev = new Int32Array(n);
      const hash = (i) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 32767;
      put(1, 1); put(1, 2);                                                 // last block, fixed Huffman codes
      for (let i = 0; i < n;) {
        let bl = 0, bd = 0;
        if (i + 2 < n) {
          const h = hash(i), lim = Math.min(258, n - i);
          let c = head[h], tries = 48;
          while (c >= 0 && i - c <= 32768 && tries-- > 0) {
            let l = 0;
            while (l < lim && data[c + l] === data[i + l]) l++;
            if (l > bl) { bl = l; bd = i - c; if (l === lim) break; }
            c = prev[c];
          }
          prev[i] = head[h]; head[h] = i;
        }
        if (bl >= 3) {
          let ls = 28;
          if (bl < 258) { ls = 27; while (LBASE[ls] > bl) ls--; }
          lit(257 + ls); if (LEXT[ls]) put(bl - LBASE[ls], LEXT[ls]);
          let ds = 29; while (DBASE[ds] > bd) ds--;
          put(rev(ds, 5), 5); if (DEXT[ds]) put(bd - DBASE[ds], DEXT[ds]);
          for (let k = 1; k < bl; k++) { const p = i + k; if (p + 2 < n) { const h2 = hash(p); prev[p] = head[h2]; head[h2] = p; } }
          i += bl;
        } else { lit(data[i]); i++; }
      }
      lit(256);
      if (bn > 0) bytes.push(bb & 255);
      const ad = adler32(data);
      bytes.push((ad >>> 24) & 255, (ad >>> 16) & 255, (ad >>> 8) & 255, ad & 255);
      return Uint8Array.from(bytes);
    }

    /* ----- the browser's own streams (preferred) ----- */
    const hasNative = () => nativeOn && typeof CompressionStream === "function" && typeof DecompressionStream === "function" && typeof Blob === "function" && !!Blob.prototype.stream && typeof Response === "function";
    async function nativeDeflate(u8) {
      return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
    }
    async function nativeInflate(u8, max) {
      const rd = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate")).getReader(), parts = [];
      let total = 0;
      for (;;) {
        let r;
        try { r = await rd.read(); }
        catch (e) {                                   // the browser only says "failed": our own reader tells cut off from damaged
          let own = null; try { own = zlibInflate(u8, max); } catch (e2) { throw err(e2.shareCode || "damaged"); }
          return own;
        }
        if (r.done) break;
        total += r.value.length;
        if (total > max) { try { rd.cancel(); } catch {} throw err("big"); }
        parts.push(r.value);
      }
      const out = new Uint8Array(total);
      let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
      return out;
    }
    const deflate = async (u8) => { if (hasNative()) { try { return await nativeDeflate(u8); } catch {} } return zlibDeflate(u8); };
    const inflate = async (u8, max) => (hasNative() ? nativeInflate(u8, max) : zlibInflate(u8, max));

    /* ----- base64url ----- */
    const b64u = (u8) => {
      let s = "";
      for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
      return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    const unb64u = (s) => {
      if (!/^[A-Za-z0-9_-]*$/.test(s)) throw err("chars");
      if (s.length % 4 === 1) throw err("short");
      s = s.replace(/-/g, "+").replace(/_/g, "/");
      while (s.length % 4) s += "=";
      let b; try { b = atob(s); } catch { throw err("chars"); }
      const u = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
      return u;
    };
    return { b64u, unb64u, deflate, inflate, zlibDeflate, zlibInflate, adler32, setNative: (on) => { nativeOn = !!on; }, hasNative };
  })();
  // SHARE_CODEC_END

  window.CronoffShare = (() => {
    const K = SHARE_CODEC;
    const MAX_LINK = 8000;                          // longer links are warned about (chat apps and email cut them)
    const MAX_JSON = 2 * 1024 * 1024;               // the most a link may unpack to (a tiny link must not be able to fill the memory)
    const MODE_KEY = "cronoff-share-mode";
    const PUBLIC_SITE = "https://cronoff.vercel.app";   // links made inside the desktop or Android app point here: the address those apps run on means nothing to other people
    const MSG = {
      get empty() { return t("share.err_empty", "The link has no code in it. It was probably cut off. Ask for the whole link again."); },
      get short() { return t("share.err_short", "The link looks cut off: the end of it is missing. Copy the whole link and open it again."); },
      get chars() { return t("share.err_chars", "The link has characters in it that do not belong there, so a chat or email app probably changed it. Ask for the link again, or ask for the code as a file."); },
      get damaged() { return t("share.err_damaged", "The link is damaged, so the code inside could not be unpacked. Ask for a new link."); },
      get version() { return t("share.err_version", "This link was made by a newer version of Cronoff. Reload the page to update, then open the link again."); },
      get big() { return t("share.err_big", "The code inside this link is too big to open (more than 2 MB)."); },
      get shape() { return t("share.err_shape", "The link opened, but it does not hold code that Cronoff understands."); },
      get format() { return t("share.err_format", "This is not a Cronoff share link."); },
      get generic() { return t("share.err_generic", "Something went wrong while opening it. Ask for a new link."); },
    };
    const fail = (code) => { const e = new Error(code); e.shareCode = code; return e; };
    let problem = null;                             // { kind: "err" | "warn", text }: shown in the bar instead of the notice

    const bar = $("shareBar"), msgEl = $("shMsg"), btnRun = $("shRun"), btnFork = $("shFork"), btnX = $("shDismiss");
    const btnTrust = document.createElement("button");
    btnTrust.type = "button"; btnTrust.id = "shTrust"; btnTrust.hidden = true;
    btnX.parentNode.insertBefore(btnTrust, btnX);
    const liveTab = (f) => !!(window.CronoffLive && window.CronoffLive.isLive(f.id));
    const dlg = $("shareDlg"), sizeEl = $("shSize"), warnEl = $("shWarn"), urlEl = $("shUrl");
    const btnCopy = $("shCopy"), btnNative = $("shNative"), btnDl = $("shDownload");

    /* ----- the small "Copied" message (a plain element: the dialog is closed by then) ----- */
    const toastEl = $("toast");
    let toastT = 0;
    function toast(text) {
      toastEl.textContent = text; toastEl.classList.add("show");
      clearTimeout(toastT);
      toastT = setTimeout(() => { toastEl.classList.remove("show"); toastT = setTimeout(() => { toastEl.textContent = ""; }, 300); }, 2200);
    }

    /* ----- building a link ----- */
    const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
    function baseUrl() {
      const web = location.protocol === "http:" || location.protocol === "https:";
      const app = !!(window.cronoffAndroid || window.cronoffDesktop || /Electron\/|CronoffAndroid\//.test(navigator.userAgent || ""));
      return !web || app ? PUBLIC_SITE + "/" : location.origin + location.pathname.replace(/index\.html$/i, "");
    }
    function collect(scope) {
      const list = scope === "all" ? files.map((f, i) => i) : [active];
      return list.map((i) => {
        const f = files[i], l = langOf(f.name), o = { n: f.name };
        if (l) o.l = l;
        o.c = i === active ? codeEl.value : f.code;
        const si = i === active ? stdinBox.value : f.stdin;
        if (si) o.i = si;
        return o;
      });
    }
    async function pack(obj) {
      const json = new TextEncoder().encode(JSON.stringify(obj));
      if (json.length > MAX_JSON) throw fail("big");   // the receiver could not open it
      let z = null;
      try { z = await K.deflate(json); } catch {}
      const plain = K.b64u(json), packed = z ? K.b64u(z) : null;
      return packed && packed.length < plain.length ? "v1.z." + packed : "v1.r." + plain;
    }
    const makeLink = async (scope, mode) => baseUrl() + "#share=" + (await pack({ v: 1, m: mode, a: scope === "all" ? active : 0, t: collect(scope) }));

    /* ----- reading a link ----- */
    async function unpack(text) {
      text = String(text || "");
      const m = /^v(\d+)\.([zr])\.([^]*)$/.exec(text);
      if (!m) throw fail(text.trim() ? "format" : "empty");
      if (+m[1] !== 1) throw fail("version");
      const payload = m[3].replace(/[\s.,;:!?)\]}>"']+$/, "");        // a chat app may add a full stop or a bracket after the link
      if (!payload) throw fail("empty");
      const raw = K.unb64u(payload);
      let bytes;
      if (m[2] === "r") { if (raw.length > MAX_JSON) throw fail("big"); bytes = raw; }
      else bytes = await K.inflate(raw, MAX_JSON);
      let s, data;
      try { s = new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw fail("damaged"); }
      try { data = JSON.parse(s); } catch { throw fail(/\}\s*$/.test(s) ? "damaged" : "short"); }
      const ok = data && typeof data === "object" && data.v === 1 && (data.m === "r" || data.m === "f") && Array.isArray(data.t) && data.t.length >= 1;
      if (!ok) throw fail("shape");
      for (const t of data.t) if (!t || typeof t !== "object" || typeof t.n !== "string" || typeof t.c !== "string" || (t.i != null && typeof t.i !== "string") || (t.l != null && typeof t.l !== "string")) throw fail("shape");
      return data;
    }
    function tabName(n, l) {                         // a name from a link is never trusted: no slashes or odd characters, the language decides the extension
      let s = String(n || "").replace(/[\\/]/g, "_").replace(/[:*?"<>|\x00-\x1f]/g, "").trim().replace(/\s+/g, "_");
      s = fitName(s);
      if (l && LANGS[l] && langOf(s) !== l) s = fitName((splitExt(s)[0] || "shared") + "." + LANGS[l].exts[0]);
      return s || "shared." + (l && LANGS[l] ? LANGS[l].exts[0] : "txt");
    }
    function add(data, sid) {                        // true when every shared tab is now open
      const codeAt = (i) => (i === active ? codeEl.value : files[i].code);
      let shown = -1, fresh = 0, missing = 0;
      const want = Math.min(Math.max(0, data.a | 0), data.t.length - 1);
      data.t.forEach((x, i) => {
        // the same link again: reuse the tab only if its code is the same too (two links can have the same short id)
        let at = files.findIndex((f, n) => f.sid === sid + ":" + i && codeAt(n) === x.c);
        if (at < 0) {
          if (files.length >= MAX_TABS) { missing++; return; }
          const l = typeof x.l === "string" && LANGS[x.l] ? x.l : null;
          const o = { id: newFileId(), name: uniqueName(tabName(x.n, l), -1), code: x.c, stdin: x.i || "", sid: sid + ":" + i, chk: true, un: true, ns: true };
          if (data.m === "r") o.ro = true;
          at = files.push(o) - 1;
          fresh++;
        } else { files[at].chk = true; files[at].un = true; files[at].ns = true; }
        if (shown < 0 || i === want) shown = at;
      });
      if (shown < 0) problem = { kind: "err", text: openFailed(t("share.tabs_full", "{n} tabs are already open. Close one, then open the link again.", { n: MAX_TABS })) };
      else {
        problem = missing ? { kind: "warn", text: t("share.partial", "Only {got} of {all} shared tabs were opened ({n} tabs at most). Close some tabs and open the link again for the rest.", { got: data.t.length - missing, all: data.t.length, n: MAX_TABS }) } : null;
        switchTo(shown);
        saveFiles();
        if (!fresh && !missing) toast(t("share.already_open", "That shared code is already open."));
      }
      sync();
      return !missing;
    }
    const openFailed = (why) => t("share.open_failed", "Could not open the shared link. {why}", { why });
    const isShare = (h) => /^#share(=|%3d|%253d)/i.test(h);
    const unpercent = (s) => { for (let n = 0; n < 2; n++) s = s.replace(/%([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))); return s; };   // some chat apps %-encode links, a few twice
    const clearHash = () => { try { history.replaceState(null, "", location.pathname + location.search); } catch {} };
    let opening = Promise.resolve();
    async function openFromHash() {
      const h = location.hash;
      if (!isShare(h)) return;
      const body = unpercent(h.slice(6)).replace(/^=/, "");
      try {
        // once every tab is open the code leaves the address bar, so a reload or a copied address does not carry it
        if (add(await unpack(body), fnv(body)) && location.hash === h) clearHash();
      } catch (e) {
        problem = { kind: "err", text: openFailed(MSG[e && e.shareCode] || MSG.generic) };
        if (!(e && e.shareCode)) console.error(e);
        sync();
      }
    }

    /* ----- the bar above the tabs, and the read-only state ----- */
    let sig = "";
    function sync() {
      const f = files[active], ro = !!(f && f.ro);
      eds.forEach((ed, n) => { const g = files[pane[n]]; if (ed.setReadOnly) ed.setReadOnly(!!(g && g.ro)); });
      stdinBox.readOnly = ro; $("stdinClear").disabled = ro; $("reset").disabled = ro;
      if (ro) langSel.disabled = true;
      // While the tab is live its own bar is above it: a second bar would squeeze the editor away on a phone.
      const live = !!f && liveTab(f), un = !!(f && f.un) && !live, trustable = un;
      const note = !!(f && f.chk) && !live, kind = problem ? problem.kind : note || ro || un ? "info" : "";
      let text = problem ? problem.text : [note ? t("share.check_first", "Shared code. Check it before you run it.") : "", ro ? (note ? t("share.ro_short", "Read-only: you can run it but not change it. Fork to edit.") : t("share.ro_long", "Read-only shared code: you can run it but not change it. Fork to edit it.")) : ""].filter(Boolean).join(" ");
      if (!text && un) text = t("share.safe_mode", "Safe mode: shared code cannot read your saved data or your other tabs. It can still use the internet, so do not type passwords or secrets into it.");
      btnTrust.textContent = t("share.trust", "Trust this code");
      const off = runBtn.disabled, s = [kind, text, note, ro, off, trustable, btnTrust.textContent].join("|");
      if (s === sig) return;
      sig = s;
      bar.hidden = !kind;
      bar.classList.toggle("err", kind === "err" || kind === "warn");
      bar.setAttribute("role", kind === "err" ? "alert" : "status");
      msgEl.textContent = text;
      btnRun.hidden = !(note && !problem); btnRun.disabled = off; btnRun.title = off ? t("share.wait_lang", "Waiting for the language to load") : t("share.run_this", "Run this code");
      btnFork.hidden = !(ro && !problem);
      btnX.hidden = !(problem || note);
      btnTrust.hidden = !(trustable && !problem);
    }
    // The only way out of safe mode: the person says so. Not offered while others can still change the tab.
    async function trust() {
      const f = files[active];
      if (!f || !f.un || liveTab(f)) return;
      const yes = await uiConfirm(t("share.trust_text", "Trusted code can read your other tabs, your saved data and your open folder. Only trust code you have read."), t("share.trust_title", "Trust this code?"), t("share.trust", "Trust this code"), true);
      if (!yes || liveTab(f)) return;
      const g = shareOf(f), group = g ? files.filter((x) => shareOf(x) === g) : [f];
      for (const x of group) if (!liveTab(x)) { delete x.un; delete x.lv; delete x.chk; delete x.sid; }
      saveFiles(); updateUI();
      codeEl.focus();
    }
    btnTrust.addEventListener("click", trust);
    function fork() {
      const f = files[active];
      if (!f || !f.ro) return;
      delete f.ro; delete f.chk;
      saveFiles(); updateUI();                        // updateUI also calls sync() (language list, Reset and the bar come back)
      toast(window.t("share.forked", "Forked: this tab is now yours to edit."));
      codeEl.focus();
    }
    btnFork.addEventListener("click", fork);
    btnRun.addEventListener("click", () => { run(); });
    btnX.addEventListener("click", () => {
      if (problem) { problem = null; if (isShare(location.hash)) clearHash(); }
      else if (files[active]) { delete files[active].chk; saveFiles(); }
      sync();
    });
    window.addEventListener("hashchange", () => { opening = opening.then(openFromHash); });

    /* ----- the Share dialog ----- */
    const st = { scope: "one", mode: "r" };
    let link = "", seq = 0;
    try { const m = localStorage.getItem(MODE_KEY); if (m === "r" || m === "f") st.mode = m; } catch {}
    const nativeShare = () => typeof navigator.share === "function" && matchMedia("(pointer: coarse)").matches;
    const HINT = { get r() { return t("share.hint_ro", "Opens in a viewer. They can run the code but not change it, and can press Fork to get their own editable copy."); }, get f() { return t("share.hint_fork", "Opens as a normal editable tab for them. Nothing they change reaches you."); } };
    const press = (id, on) => { const b = $(id); b.setAttribute("aria-pressed", on ? "true" : "false"); };
    async function refreshDlg() {
      const my = ++seq;
      press("shScopeOne", st.scope === "one"); press("shScopeAll", st.scope === "all");
      press("shModeRo", st.mode === "r"); press("shModeFork", st.mode === "f");
      $("shModeHint").textContent = HINT[st.mode];
      urlEl.hidden = $("shUrlLbl").hidden = true; warnEl.hidden = true; btnDl.hidden = true;
      $("shStdin").hidden = !collect(st.scope).some((x) => x.i);
      link = ""; btnCopy.disabled = btnNative.disabled = true;
      sizeEl.textContent = t("share.building", "Building the link...");
      let url;
      try { url = await makeLink(st.scope, st.mode); }
      catch (e) {
        if (my !== seq) return;
        sizeEl.textContent = t("share.build_failed", "Could not build the link.");
        if (e && e.shareCode === "big") {
          warnEl.textContent = t("share.too_big", "This code is too big for a link (more than 2 MB). Download it as a file instead.");
          btnDl.textContent = st.scope === "all" ? t("ui.download_all_as_zip", "Download all as zip") : t("ui.download_as_file", "Download as file");
          warnEl.hidden = btnDl.hidden = false; btnDl.classList.add("primary");
        } else console.error(e);
        return;
      }
      if (my !== seq) return;
      link = url;
      urlEl.value = url; urlEl.hidden = $("shUrlLbl").hidden = false;   // L8: always readable and selectable
      const n = url.length, long = n > MAX_LINK;
      sizeEl.textContent = t("share.length", "Link length: {n} characters.", { n: n.toLocaleString(window.CronoffI18n.lang) }) + (st.scope === "all" ? " " + t("share.tabs_count", "({n} tabs)", { n: files.length }) : "");
      warnEl.hidden = !long;
      if (long) warnEl.textContent = t("share.too_long", "This link is over {n} characters. Chat apps, email and some browsers cut links that long. Download the code as a file instead.", { n: MAX_LINK.toLocaleString(window.CronoffI18n.lang) });
      btnDl.hidden = !long;
      btnDl.textContent = st.scope === "all" ? t("ui.download_all_as_zip", "Download all as zip") : t("ui.download_as_file", "Download as file");
      btnCopy.textContent = long ? t("share.copy_anyway", "Copy link anyway") : t("ui.copy_link", "Copy link");
      btnNative.hidden = !nativeShare();
      btnCopy.disabled = btnNative.disabled = false;
      btnDl.classList.toggle("primary", long);
      btnNative.classList.toggle("primary", !long && nativeShare());
      btnCopy.classList.toggle("primary", !long && !nativeShare());
    }
    async function copyText(text) {
      try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch {}
      const ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
      (dlg.open ? dlg : document.body).appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      let ok = false;
      try { ok = document.execCommand("copy"); } catch {}
      ta.remove();
      return ok;
    }
    function manual() {                              // copying was refused: show the link so it can be copied by hand
      urlEl.value = link; urlEl.hidden = $("shUrlLbl").hidden = false; urlEl.focus(); urlEl.select();
      sizeEl.textContent = t("share.copy_blocked", "Your browser did not allow copying. Copy the link below by hand.");
    }
    function openDlg() {
      if (dlg.open) return;
      st.scope = "one";
      $("shScope").hidden = files.length < 2;
      dlg.showModal();
      refreshDlg();
      (nativeShare() ? btnNative : btnCopy).focus();
    }
    $("shScopeOne").addEventListener("click", () => { st.scope = "one"; refreshDlg(); });
    $("shScopeAll").addEventListener("click", () => { st.scope = "all"; refreshDlg(); });
    $("shModeRo").addEventListener("click", () => { st.mode = "r"; try { localStorage.setItem(MODE_KEY, "r"); } catch {} refreshDlg(); });
    $("shModeFork").addEventListener("click", () => { st.mode = "f"; try { localStorage.setItem(MODE_KEY, "f"); } catch {} refreshDlg(); });
    btnCopy.addEventListener("click", async () => {
      if (!link) return;
      if (await copyText(link)) { dlg.close(); toast(window.t("out.copied", "Copied")); } else manual();
    });
    btnNative.addEventListener("click", async () => {
      if (!link) return;
      try { await navigator.share({ title: t("share.native_title", "Cronoff - shared code"), text: t("share.native_text", "Code shared from Cronoff. Check it before you run it."), url: link }); dlg.close(); }
      catch (e) { if (e && e.name === "AbortError") return; if (await copyText(link)) { dlg.close(); toast(window.t("out.copied", "Copied")); } else manual(); }
    });
    urlEl.addEventListener("focus", () => urlEl.select());
    btnDl.addEventListener("click", () => {
      dlg.close();
      if (st.scope === "all" && window.CronoffFS) window.CronoffFS.downloadZip(); else $("download").click();
    });
    $("shClose").addEventListener("click", () => dlg.close());
    dlg.addEventListener("click", (e) => { const r = dlg.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close(); });
    $("shareBtn").addEventListener("click", openDlg);

    setTimeout(() => { opening = opening.then(openFromHash); }, 0);   // after window.CronoffShare exists
    return {
      open: openDlg, sync, toast,
      ran: (id) => { const f = files.find((x) => x.id === id); if (f && f.chk) { delete f.chk; saveFiles(); sync(); } },   // the tab was run: the "check it first" notice has done its job
      // Phase 9: tabs that come from outside (a loaded Gist) open the way a shared link does, so they carry the "check it before you run it" notice. The same content again shows the tab that is already open.
      openTabs: (list) => { const t = list.map((x) => ({ n: x.name, c: x.code })); add({ v: 1, m: "f", a: 0, t }, fnv(JSON.stringify(t))); },
      _t: { codec: K, pack, unpack, makeLink, baseUrl },
    };
  })();

  /* ---------- Phase 6: what collab.js (live pair coding) needs from the editor ---------- */
  window.CronoffLiveHost = {
    S: () => ({
      connecting: t("live.connecting", "Connecting..."),
      s_offline: t("live.s_offline", "You are offline. Your changes stay on this device and are shared again when you are back online."),
      s_people: (n) => t("live.s_people", "People here: {n}", { n }),
      s_waiting_host: t("live.s_waiting_host", "Waiting for others. Send them the link."),
      s_waiting_guest: t("live.s_waiting_guest", "Looking for the person who invited you. They need to keep Cronoff open."),
      err_relays: t("live.err_relays", "Could not reach the free connection servers. They may be blocked on this network, or down. Try another network or try again later."),
      err_peer: t("live.err_peer", "Found the other person but could not connect directly. Press Retry. If it still fails, switch network on one device (for example from Wi-Fi to phone data)."),
      err_nobody: t("live.err_nobody", "Nobody answered. The link may be wrong or old, or the other person closed Cronoff. Press Retry, or ask for a new link."),
      err_flood: t("live.err_flood", "Someone sent too much too fast and was disconnected from you."),
      stopped: t("live.stopped", "Stopped joining."),
      err_offline_start: t("live.err_offline_start", "You are offline. Live editing needs the internet to find the other person. Connect and try again."),
      err_nowebrtc: t("live.err_nowebrtc", "This browser cannot do live editing (it needs WebRTC and a secure page)."),
      err_lib: t("live.err_lib", "Could not load the live editing code. Check your connection and try again."),
      err_busy: t("live.err_busy", "You are already in a live session. Leave it first."),
      err_ro: t("live.err_ro", "A read-only tab cannot be shared live. Press Fork first."),
      err_big: t("live.err_big", "The shared code is too big for live editing. Live editing stopped; this tab keeps what you have."),
      paste_big: (max) => t("live.paste_big", "Not added: the shared text can hold at most {max} characters. Nobody was disconnected.", { max }),
      over_copy: (max) => t("live.over_copy", "Too big to share (limit {max} characters). Your full text is kept in a new tab.", { max }),
      msg_big: t("live.msg_big", "An update was too big to send. The others have not received it."),
      msg_big_in: t("live.msg_big_in", "An update from another person was too big and was not applied."),
      err_tabs: t("live.err_tabs", "There is no room for a new tab. Close a tab and try again."),
      err_full: t("live.err_full", "This live session is full."),
      err_link: t("live.err_link", "This live link is not valid. Ask for a new one."),
      guest: (n) => t("live.guest", "Guest {n}", { n }),
      you: t("live.you", "You"),
      relays: (n) => t("live.relays", "Connection servers reachable: {n}", { n }),
      joined: (name) => t("live.joined", "{name} joined", { name }),
      left: (name) => t("live.left", "{name} left", { name }),
      left_you: t("live.left_you", "You left the live session. This tab is now only yours."),
      copied: t("live.copied", "Link copied"),
      copy_blocked: t("share.copy_blocked", "Your browser did not allow copying. Copy the link below by hand."),
    }),
    find: (id) => files.find((f) => f.id === id) || null,
    all: () => files.map((f, i) => ({ name: f.name, code: i === active ? codeEl.value : f.code })),
    // Backup and restore (backup.js). A restored tab is checked like a saved one; a tab that ran in safe mode still does.
    backupTabs: () => files.map((f, i) => {
      const o = { name: f.name, code: i === active ? codeEl.value : f.code, stdin: f.stdin || "" };
      if (f.tests) o.tests = f.tests;
      if (f.bps && f.bps.length) o.bps = f.bps;
      if (f.ch) o.ch = f.ch;
      if (f.ls) o.ls = f.ls;
      if (f.un) o.un = true;
      if (f.ns) o.ns = true;
      return o;
    }),
    openTabs: (list) => {
      const add = list.map((x) => readTab({ name: x.name, code: x.code, stdin: x.stdin, tests: x.tests, bps: x.bps, ch: x.ch, ls: x.ls, un: x.un === true, ns: x.ns === true })).filter(Boolean);
      if (!add.length) return false;
      if (files.length + add.length > MAX_TABS) { window.CronoffShare.toast(t("live.err_tabs", "There is no room for a new tab. Close a tab and try again.")); return false; }
      for (const o of add) files.push(Object.assign(o, { id: newFileId(), name: uniqueName(cleanName(o.name, "main.py") || "main.py", -1) }));
      switchTo(files.length - add.length);
      saveFiles();
      return true;
    },
    active: () => (files[active] ? { id: files[active].id, name: files[active].name, ro: !!files[active].ro, code: codeEl.value } : null),
    editors: () => eds.map((ed, n) => ({ ed, id: shown[n] })),
    newTab: (name, code) => {
      if (files.length >= MAX_TABS) return null;
      const f = { id: newFileId(), name: uniqueName(cleanName(name, "x.py") || "live.py", -1), code: code || "", stdin: "", un: true, lv: true, chk: true, ns: true };
      files.push(f);
      switchTo(files.length - 1);
      safeNote(f.id);
      return f.id;
    },
    guard: (id) => {                               // someone else changed this tab: safe mode from now on
      const f = files.find((x) => x.id === id);
      if (!f || (f.un && f.lv)) return;
      f.un = true; f.lv = true; f.chk = true; f.ns = true;
      saveFiles(); updateUI(); safeNote(id);
    },
    setCode: (id, text) => {                      // the tab's saved text follows what the shared text says
      const i = files.findIndex((f) => f.id === id);
      if (i < 0) return;
      files[i].code = text;
      saveSoon(); updateDots();
      if (i === active) refresh();
    },
    renameTab: (id, name) => {
      const i = files.findIndex((f) => f.id === id);
      if (i < 0) return;
      const n = cleanName(String(name), files[i].name);
      if (!n || n === files[i].name) return;
      files[i].name = uniqueName(n, i);
      saveFiles(); renderTabs(); refresh(); syncLang(); updatePaneHeads();
    },
    dropEmptyTab: (id) => {                        // the tab made for a join that never happened
      const i = files.findIndex((f) => f.id === id);
      if (i < 0 || files.length < 2 || files[i].code) return;
      delete bufs[id];
      files.splice(i, 1);
      if (i < active) active -= 1;
      active = Math.min(active, files.length - 1);
      if (curSplit() !== "none" && (pane[0] === i || pane[1] === i)) { L.split = "none"; pane[0] = active; pane[1] = -1; focus = 0; }
      else for (let n = 0; n < 2; n++) if (pane[n] > i) pane[n] -= 1;
      shown[0] = null; shown[1] = null;
      switchTo(active); saveFiles();
    },
    renderTabs: () => { renderTabs(); window.CronoffShare.sync(); },
    setLiveExt: (ext) => eds.forEach((ed) => ed.setLiveExt(ext)),
    toast: (m) => window.CronoffShare.toast(m),
    baseUrl: () => window.CronoffShare._t.baseUrl(),
  };
  $("liveBtn").addEventListener("click", () => { if (window.CronoffLive) window.CronoffLive.open(); else window.CronoffShare.toast(t("live.err_lib", "Could not load the live editing code. Check your connection and try again.")); });

  /* ---------- Phase 9: what github.js (GitHub: Gist and repository push) needs from the editor ---------- */
  window.CronoffHost = {
    tabCount: () => files.length,
    room: () => MAX_TABS - files.length,
    // the tabs to push: this one, or all. The active tab's code is read from the editor (the saved copy can be a moment behind). Tabs from an opened folder keep their path.
    tabs: (scope) => (scope === "all" ? files.map((f, i) => i) : [active]).map((i) => { const f = files[i], o = { name: f.name, code: i === active ? codeEl.value : f.code }; if (f.src === "folder" && f.path) o.path = f.path; return o; }),
    openTabs: (list) => window.CronoffShare.openTabs(list),
    save: () => saveFiles(),
    toast: (m) => window.CronoffShare.toast(m),
  };

  /* ---------- offline support ---------- */
  // Part 7e: the indicators. warm: "" unknown, "saving", "ready", "part" (something is missing), "saver" (data saver). store: null unknown, true protected, false not.
  const ALL_MB = 22;   // size of everything the button saves
  const net = { warm: "", store: null, update: false, slow: false, done: false, asked: false, wantAll: false, all: false };
  const offlineAll = () => { try { return localStorage.getItem("cronoff-offline-all") === "1"; } catch (e) { return false; } };
  const paintNet = () => {
    const off = navigator.onLine === false;
    $("netOff").hidden = !off;
    $("netOff").textContent = t("offline.now", "You are offline");
    const saving = net.warm === "saving" && net.slow, part = net.warm === "part", done = net.warm === "ready" && net.done;
    const ready = $("netReady");
    ready.hidden = !(saving || part || done);
    ready.textContent = part ? t("offline.partial", "Offline download incomplete") : done ? t("offline.ready", "Ready for offline") : t("offline.saving", "Saving for offline…");
    const hint = net.all ? t("offline.ready_hint", "Ruby is saved after its first use.") : t("offline.base_hint", "Python is saved. Other languages are saved after first use.");
    ready.title = part ? t("offline.retry", "Not everything was saved. Click to try again.") : done ? hint : "";
    $("netUpd").hidden = !net.update;
    $("netUpd").textContent = t("offline.update", "Update ready: reload");
    $("offReady").textContent =
      net.warm === "ready" ? t("offline.ready", "Ready for offline") + ". " + hint
      : net.warm === "part" ? t("offline.retry", "Not everything was saved. Click to try again.")
      : net.warm === "saver" ? t("offline.saver", "Slow connection or data saver: files are saved only as you use them.")
      : net.warm === "saving" ? t("offline.saving", "Saving for offline…")
      : t("offline.checking", "Checking offline files…");
    $("offAll").hidden = net.all || net.warm === "saving" || !("serviceWorker" in navigator);
    $("offAll").textContent = t("offline.all_btn", "Save all languages for offline (about {n} MB)", { n: ALL_MB });
    $("offStore").textContent = net.store === null ? "" : net.store
      ? t("offline.store_ok", "Saved files are protected: the browser will not delete them on its own.")
      : t("offline.store_no", "The browser may delete saved files if space runs low. Installing the app can help.");
  };
  window.addEventListener("online", paintNet);
  window.addEventListener("offline", paintNet);
  if (window.CronoffI18n) window.CronoffI18n.onChange(paintNet);
  $("netUpd").addEventListener("click", () => { saveFiles(); location.reload(); });
  paintNet();

  if ("serviceWorker" in navigator) {
    // A page that already had a worker and gets a new one is running old code: offer a reload.
    let hadWorker = !!navigator.serviceWorker.controller, slowTimer = 0, doneTimer = 0;
    const askWarm = async () => {
      const sw = (await navigator.serviceWorker.ready).active;
      if (!sw) return;
      const c = navigator.connection;
      // Data saver or a slow connection: nothing is downloaded unless the visitor asked for it in this visit.
      if (!net.asked && c && (c.saveData || /2g|3g/.test(c.effectiveType || ""))) { net.warm = "saver"; paintNet(); return; }
      net.wantAll = offlineAll();
      net.warm = "saving"; net.done = false;
      clearTimeout(slowTimer);
      slowTimer = setTimeout(() => { net.slow = true; paintNet(); }, 1500);
      paintNet();
      sw.postMessage({ type: "cronoff-warm", all: net.wantAll, langs: [(window.CronoffI18n && window.CronoffI18n.lang) || "en"] });
    };
    const warmDone = (ok) => {
      clearTimeout(slowTimer);
      let seen = false;
      try { seen = localStorage.getItem("cronoff-ready-seen") === "1"; if (ok) localStorage.setItem("cronoff-ready-seen", "1"); } catch (e) {}
      net.warm = ok ? "ready" : "part";
      net.done = ok && (net.slow || !seen);   // announce it only the first time, or after a real download
      net.slow = false;
      clearTimeout(doneTimer);
      if (net.done) doneTimer = setTimeout(() => { net.done = false; paintNet(); }, 6000);
      paintNet();
    };
    $("netReady").addEventListener("click", () => { if (net.warm === "part") askWarm(); });
    $("offAll").addEventListener("click", () => {
      try { localStorage.setItem("cronoff-offline-all", "1"); } catch (e) {}
      net.asked = true; askWarm();
    });
    if (window.CronoffI18n) window.CronoffI18n.onChange(() => { if (navigator.serviceWorker.controller) askWarm(); });   // save the new language
    window.addEventListener("online", () => { if (net.warm === "part") askWarm(); });
    navigator.serviceWorker.register("/sw.js")
      .then((reg) => {
        // An app left open for days still hears about updates (at most once an hour).
        let asked = Date.now();
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState !== "visible" || !navigator.onLine || Date.now() - asked < 3600000) return;
          asked = Date.now();
          reg.update().catch(() => {});
        });
        return navigator.serviceWorker.ready;
      })
      .then(async () => {
        // The server sent no isolation headers: the service worker adds them, so reload once.
        if (!crossOriginIsolated && window.isSecureContext) {
          try {
            if (!sessionStorage.getItem("cronoff-coi")) { sessionStorage.setItem("cronoff-coi", "1"); location.reload(); return; }
          } catch (e) {}
        }
        const probe = async () => {
          for (const k of Object.keys(LANGS)) if (LANGS[k].probe) offline[k] = !!(await caches.match(LANGS[k].probe));
          offlineReady = true;
          updateUI();
        };
        await probe();
        // Download the rest for offline use now that the page is up (not when the phone asks to save data).
        navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.type === "cronoff-warm-done") { if (net.wantAll && !e.data.all) return; net.all = !!e.data.all && !!e.data.ok; warmDone(!!e.data.ok); probe(); } });
        navigator.serviceWorker.startMessages();
        await askWarm();
      })
      .catch(() => {});
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadWorker) { net.update = true; paintNet(); askWarm(); }
      hadWorker = true;
    });
  }
  // persist(): ask the browser to keep the saved files, and say what it answered.
  if (navigator.storage && navigator.storage.persist) {
    (async () => {
      try {
        net.store = (navigator.storage.persisted && (await navigator.storage.persisted())) || (await navigator.storage.persist());
        paintNet();
      } catch (e) {}
    })();
  }
