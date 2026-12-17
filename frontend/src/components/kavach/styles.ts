/**
 * Scoped styles for the Kavach page (all classes prefixed `kv-`), so the
 * existing dark console UI is untouched. Navy / cyan / white palette with
 * WCAG AA contrast for text and controls.
 */
export const kavachStyles = `
.kv-root {
  --kv-navy: #0b1f3a; --kv-navy-2: #14335e; --kv-cyan: #0e7490; --kv-cyan-strong: #155e75;
  --kv-cyan-soft: #e3f5f9; --kv-bg: #f3f6fa; --kv-surface: #ffffff; --kv-border: #d7e0ea;
  --kv-text: #0b1f3a; --kv-muted: #46586f; --kv-ok: #047857; --kv-ok-soft: #e7f6ef;
  --kv-warn: #92400e; --kv-warn-soft: #fdf3e2; --kv-bad: #b91c1c; --kv-bad-soft: #fdecec;
  --kv-radius: 14px; --kv-focus: 0 0 0 3px rgba(14,116,144,.45);
  position: relative; z-index: 1; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column;
  background: var(--kv-bg); color: var(--kv-text); font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 15px; line-height: 1.5; overflow-x: clip;
}
.kv-root *:focus-visible { outline: none; box-shadow: var(--kv-focus); }
.kv-root button { font: inherit; cursor: pointer; }
.kv-root button:disabled { cursor: not-allowed; }
.kv-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); border: 0; }

.kv-header { position: sticky; top: 0; z-index: 20; background: var(--kv-navy); color: #fff;
  padding: 10px max(16px, env(safe-area-inset-left)); display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.kv-brand { display: flex; align-items: center; gap: 10px; margin-right: auto; min-width: 0; }
.kv-brand svg { flex-shrink: 0; }
.kv-brand-name { font-weight: 700; font-size: 17px; letter-spacing: .01em; }
.kv-brand-by { font-size: 12px; color: #b9cbe0; }
.kv-header-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.kv-select { background: var(--kv-navy-2); color: #fff; border: 1px solid #3a5a86; border-radius: 10px; padding: 7px 10px; font: inherit; font-size: 14px; }
.kv-toggle { display: inline-flex; align-items: center; gap: 6px; background: transparent; color: #fff;
  border: 1px solid #3a5a86; border-radius: 10px; padding: 7px 10px; font-size: 14px; }
.kv-toggle[aria-pressed="true"] { background: var(--kv-cyan); border-color: var(--kv-cyan); }
.kv-header a.kv-link-light { color: #d5e4f5; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; }

.kv-demo { background: var(--kv-cyan-soft); color: var(--kv-navy); border-bottom: 1px solid #c3e6ee;
  padding: 8px 16px; font-size: 13px; display: flex; gap: 8px 16px; flex-wrap: wrap; align-items: center; }
.kv-demo strong { font-weight: 600; }
.kv-pill { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 600; }
.kv-pill-mode { background: var(--kv-navy); color: #fff; }

.kv-main { flex: 1; width: 100%; max-width: 1240px; margin: 0 auto; padding: 20px 24px; display: grid;
  grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
.kv-chat { background: var(--kv-surface); border: 1px solid var(--kv-border); border-radius: var(--kv-radius);
  display: flex; flex-direction: column; height: calc(100dvh - 150px); min-height: 480px; overflow: hidden; }
.kv-messages { flex: 1; overflow-y: auto; padding: 20px 20px 8px; display: flex; flex-direction: column; gap: 14px;
  overscroll-behavior: contain; scroll-padding-bottom: 24px; }
.kv-welcome { margin: auto 0; text-align: center; padding: 24px 8px; }
.kv-welcome h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; color: var(--kv-navy); }
.kv-welcome p { color: var(--kv-muted); margin: 0 auto 18px; max-width: 460px; }
.kv-chips { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
.kv-chip { background: #fff; border: 1px solid var(--kv-cyan); color: var(--kv-cyan-strong); border-radius: 999px;
  padding: 8px 14px; font-weight: 500; font-size: 14px; }
.kv-chip:hover:not(:disabled) { background: var(--kv-cyan-soft); }

.kv-msg { display: flex; flex-direction: column; max-width: 82%; gap: 6px; }
.kv-msg-user { align-self: flex-end; align-items: flex-end; }
.kv-msg-assistant { align-self: flex-start; }
.kv-bubble { border-radius: 16px; padding: 10px 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
.kv-msg-user .kv-bubble { background: var(--kv-navy); color: #fff; border-bottom-right-radius: 6px; }
.kv-msg-assistant .kv-bubble { background: #f2f6fb; border: 1px solid var(--kv-border); border-bottom-left-radius: 6px; }
.kv-msg-error .kv-bubble { background: var(--kv-bad-soft); border-color: #f1b7b7; }
.kv-msg-notice .kv-bubble { background: #fff; border-style: dashed; }
.kv-msg-meta { font-size: 12px; color: var(--kv-muted); display: flex; gap: 8px; align-items: center; }
.kv-linkbtn { background: none; border: none; padding: 0; color: var(--kv-cyan-strong); text-decoration: underline; font-size: 13px; }
.kv-typing { align-self: flex-start; color: var(--kv-muted); font-size: 14px; display: flex; gap: 8px; align-items: center;
  background: #f2f6fb; border: 1px solid var(--kv-border); border-radius: 16px; padding: 8px 14px; }
.kv-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--kv-cyan); animation: kv-pulse 1s infinite ease-in-out; }
@keyframes kv-pulse { 0%,100% { opacity: .3 } 50% { opacity: 1 } }
@media (prefers-reduced-motion: reduce) { .kv-dot { animation: none; } }

.kv-facts { background: #fff; border: 1px solid #b8dfe8; border-left: 4px solid var(--kv-cyan); border-radius: 10px; padding: 10px 12px; }
.kv-facts h3 { font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: var(--kv-cyan-strong); margin: 0 0 6px; }
.kv-facts dl { margin: 0; display: grid; gap: 6px; }
.kv-facts dt { font-weight: 600; font-size: 14px; }
.kv-facts dd { margin: 0; font-size: 14px; }
.kv-source { display: block; font-family: ui-monospace, 'SFMono-Regular', Consolas, monospace; font-size: 11px; color: var(--kv-muted); overflow-wrap: anywhere; }

.kv-composer-wrap { border-top: 1px solid var(--kv-border); background: #fff; padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); }
.kv-inline-files { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 8px; }
.kv-file-chip { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; background: var(--kv-bg);
  border: 1px solid var(--kv-border); border-radius: 999px; padding: 4px 6px 4px 10px; max-width: 100%; }
.kv-file-chip span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 180px; }
.kv-x { background: none; border: none; border-radius: 50%; width: 26px; height: 26px; color: var(--kv-muted); line-height: 1; font-size: 18px; }
.kv-x:hover { background: #e3e9f1; }
.kv-composer { display: flex; align-items: flex-end; gap: 8px; }
.kv-textarea { flex: 1; min-width: 0; resize: none; border: 1px solid var(--kv-border); border-radius: 12px; padding: 10px 12px;
  font: inherit; color: var(--kv-text); max-height: 140px; min-height: 44px; background: #fff; }
.kv-iconbtn { flex-shrink: 0; width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--kv-border); background: #fff;
  color: var(--kv-navy); display: inline-flex; align-items: center; justify-content: center; }
.kv-iconbtn:hover:not(:disabled) { background: var(--kv-cyan-soft); }
.kv-iconbtn:disabled { opacity: .45; }
.kv-iconbtn[aria-pressed="true"] { background: var(--kv-bad); color: #fff; border-color: var(--kv-bad); }
.kv-send { background: var(--kv-cyan); color: #fff; border-color: var(--kv-cyan); }
.kv-send:hover:not(:disabled) { background: var(--kv-cyan-strong); }
.kv-composer-note { font-size: 12px; color: var(--kv-muted); margin-top: 6px; }
.kv-inline-error { color: var(--kv-bad); font-size: 13px; margin-top: 6px; }

.kv-aside { position: sticky; top: 76px; display: flex; flex-direction: column; gap: 14px; }
.kv-card { background: var(--kv-surface); border: 1px solid var(--kv-border); border-radius: var(--kv-radius); padding: 16px; }
.kv-card h2 { font-size: 16px; margin: 0 0 10px; color: var(--kv-navy); }
.kv-fields { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; margin: 0; font-size: 14px; }
.kv-fields dt { color: var(--kv-muted); }
.kv-fields dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.kv-said { font-weight: 400; color: var(--kv-muted); font-size: 12px; }
.kv-doclist { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.kv-doc { display: flex; gap: 8px; align-items: flex-start; justify-content: space-between; border: 1px solid var(--kv-border); border-radius: 10px; padding: 8px 10px; }
.kv-doc-name { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.kv-doc-sub { font-size: 12px; color: var(--kv-muted); }
.kv-badge { font-size: 12px; font-weight: 600; border-radius: 999px; padding: 2px 8px; white-space: nowrap; }
.kv-tone-ok { background: var(--kv-ok-soft); color: var(--kv-ok); }
.kv-tone-warn { background: var(--kv-warn-soft); color: var(--kv-warn); }
.kv-tone-bad { background: var(--kv-bad-soft); color: var(--kv-bad); }
.kv-tone-info { background: var(--kv-cyan-soft); color: var(--kv-cyan-strong); }
.kv-missing { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; font-size: 14px; }
.kv-missing li::before { content: '○'; color: var(--kv-warn); margin-right: 8px; }
.kv-done { color: var(--kv-ok); font-size: 14px; font-weight: 600; }
.kv-actions { display: grid; gap: 8px; }
.kv-btn { border-radius: 12px; padding: 11px 14px; font-weight: 600; border: 1px solid var(--kv-border); background: #fff; color: var(--kv-navy); text-align: center; }
.kv-btn:hover:not(:disabled) { background: var(--kv-bg); }
.kv-btn-primary { background: var(--kv-cyan); border-color: var(--kv-cyan); color: #fff; }
.kv-btn-primary:hover:not(:disabled) { background: var(--kv-cyan-strong); }
.kv-btn:disabled { opacity: .5; }
.kv-mobile-summary { display: none; }
.kv-checklist { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 6px; font-size: 14px; }
.kv-checklist span[aria-hidden] { display: inline-block; width: 18px; font-weight: 700; }
.kv-check-done { color: var(--kv-ok); }
.kv-check-todo span[aria-hidden] { color: var(--kv-warn); }
.kv-check-optional { color: var(--kv-muted); }
.kv-pick { margin-top: 18px; text-align: left; }
.kv-pick h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: var(--kv-muted); margin: 0 0 10px; text-align: center; }
.kv-cats { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.kv-cat { text-align: left; background: #fff; border: 1px solid var(--kv-border); border-radius: 12px; padding: 12px 14px; display: grid; gap: 4px; color: var(--kv-text); }
.kv-cat:hover:not(:disabled) { border-color: var(--kv-cyan); background: var(--kv-cyan-soft); }
.kv-cat strong { font-size: 15px; color: var(--kv-navy); }
.kv-cat span { font-size: 12px; color: var(--kv-muted); }

.kv-result { border: 1px solid var(--kv-border); border-radius: var(--kv-radius); background: #fff; padding: 14px; display: grid; gap: 10px; }
.kv-result-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; }
.kv-decision { font-size: 13px; font-weight: 700; border-radius: 999px; padding: 4px 12px; }
.kv-amounts { display: flex; gap: 20px; flex-wrap: wrap; }
.kv-amounts div { display: grid; }
.kv-amounts span { font-size: 12px; color: var(--kv-muted); }
.kv-amounts strong { font-size: 20px; }
.kv-small { font-size: 13px; color: var(--kv-muted); }
.kv-list { margin: 0; padding-left: 18px; font-size: 14px; }

.kv-overlay { position: fixed; inset: 0; background: rgba(11,31,58,.55); z-index: 50; display: flex; align-items: center; justify-content: center; padding: 16px; }
.kv-sheet { background: #fff; border-radius: 18px; width: 100%; max-width: 620px; max-height: calc(100dvh - 32px); overflow-y: auto; padding: 20px; display: grid; gap: 16px; }
.kv-sheet h2 { margin: 0; font-size: 20px; }
.kv-form { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.kv-form label { display: grid; gap: 4px; font-size: 13px; font-weight: 600; color: var(--kv-muted); }
.kv-form input, .kv-form select { font: inherit; font-weight: 500; color: var(--kv-text); border: 1px solid var(--kv-border); border-radius: 10px; padding: 9px 10px; background: #fff; min-width: 0; }
.kv-estimate { background: var(--kv-cyan-soft); border-radius: 12px; padding: 12px 14px; }
.kv-estimate strong { font-size: 22px; }
.kv-warning { background: var(--kv-warn-soft); color: var(--kv-warn); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
.kv-error-box { background: var(--kv-bad-soft); color: var(--kv-bad); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
.kv-sheet-actions { display: flex; gap: 10px; justify-content: flex-end; flex-wrap: wrap; }
.kv-center { margin: 15vh auto; max-width: 440px; text-align: center; padding: 0 16px; }

@media (max-width: 1023px) {
  .kv-main { grid-template-columns: minmax(0, 1fr); padding: 0; gap: 0; }
  .kv-aside { display: none; }
  .kv-mobile-summary { display: block; background: #fff; border-bottom: 1px solid var(--kv-border); }
  .kv-mobile-summary > summary { list-style: none; padding: 10px 16px; font-weight: 600; display: flex; justify-content: space-between; gap: 8px; cursor: pointer; }
  .kv-mobile-summary > summary::-webkit-details-marker { display: none; }
  .kv-mobile-summary .kv-aside-inner { padding: 0 16px 16px; display: grid; gap: 12px; }
  .kv-chat { border-radius: 0; border-left: 0; border-right: 0; height: auto; min-height: calc(100dvh - 160px); overflow: visible; }
  .kv-messages { overflow: visible; padding: 16px; }
  .kv-composer-wrap { position: sticky; bottom: 0; z-index: 10; }
  .kv-msg { max-width: 92%; }
}
@media (max-width: 480px) {
  .kv-brand-by { display: none; }
  .kv-header { gap: 8px; }
  .kv-form { grid-template-columns: 1fr; }
  .kv-welcome h1 { font-size: 22px; }
  .kv-iconbtn { width: 42px; height: 42px; }
}
`
