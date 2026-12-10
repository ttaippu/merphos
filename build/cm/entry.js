import {EditorView, keymap, lineNumbers, drawSelection, highlightActiveLine, placeholder} from "@codemirror/view"
import {EditorState, Prec} from "@codemirror/state"
import {defaultKeymap, history, historyKeymap, indentWithTab} from "@codemirror/commands"
import {python} from "@codemirror/lang-python"
import {syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching} from "@codemirror/language"
import {closeBrackets, closeBracketsKeymap} from "@codemirror/autocomplete"
import {tags as t} from "@lezer/highlight"

// VS Code "Dark+" colours
const dark = HighlightStyle.define([
  {tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.moduleKeyword, t.definitionKeyword], color: "#c586c0"},
  {tag: [t.bool, t.null, t.self, t.atom], color: "#569cd6"},
  {tag: [t.number, t.integer, t.float], color: "#b5cea8"},
  {tag: [t.string, t.special(t.string)], color: "#ce9178"},
  {tag: [t.comment, t.lineComment], color: "#6a9955", fontStyle: "italic"},
  {tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#dcdcaa"},
  {tag: [t.definition(t.variableName), t.definition(t.function(t.variableName))], color: "#dcdcaa"},
  {tag: [t.className, t.typeName], color: "#4ec9b0"},
  {tag: [t.variableName, t.propertyName], color: "#9cdcfe"},
  {tag: [t.operator, t.punctuation, t.bracket], color: "#d4d4d4"},
  {tag: t.meta, color: "#c586c0"},
])

const theme = EditorView.theme({
  "&": {color: "#d4d4d4", backgroundColor: "transparent", fontSize: "13px"},
  ".cm-content": {caretColor: "#aeafad", fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", padding: "6px 0"},
  ".cm-scroller": {fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", lineHeight: "1.55"},
  "&.cm-focused": {outline: "none"},
  ".cm-gutters": {backgroundColor: "transparent", color: "#6e7681", border: "none"},
  ".cm-activeLine": {backgroundColor: "rgba(255,255,255,0.04)"},
  ".cm-cursor": {borderLeftColor: "#aeafad"},
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {backgroundColor: "#264f78"},
  ".cm-matchingBracket": {backgroundColor: "rgba(255,255,255,0.12)", outline: "none"},
  ".cm-placeholder": {color: "#5a5a5a"},
}, {dark: true})

// opts: {doc, onChange, onUpAtTop, onDownAtBottom}
export function createEditor(parent, opts) {
  const edge = (dir) => (view) => {
    const sel = view.state.selection.main
    if (!sel.empty) return false
    const line = view.state.doc.lineAt(sel.head)
    if (dir < 0 && line.number === 1) return opts.onUpAtTop?.() ?? false
    if (dir > 0 && line.number === view.state.doc.lines) return opts.onDownAtBottom?.() ?? false
    return false
  }
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: opts.doc,
      extensions: [
        lineNumbers(), history(), drawSelection(), indentOnInput(), bracketMatching(), closeBrackets(),
        highlightActiveLine(), python(), syntaxHighlighting(dark), theme, EditorView.lineWrapping,
        placeholder("Python"),
        Prec.highest(keymap.of([{key: "ArrowUp", run: edge(-1)}, {key: "ArrowDown", run: edge(1)}])),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.updateListener.of(u => { if (u.docChanged) opts.onChange?.(u.state.doc.toString()) }),
        EditorView.domEventHandlers({blur: () => opts.onBlur?.()}),
      ],
    }),
  })
  return {
    view,
    getDoc: () => view.state.doc.toString(),
    setDoc: (s) => view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: s}}),
    focus: (where) => {
      view.focus()
      const pos = where === "end" ? view.state.doc.length : 0
      view.dispatch({selection: {anchor: pos}, scrollIntoView: true})
    },
    destroy: () => view.destroy(),
  }
}
