/**
 * Kavach AI — scoped styles for the assistant page (classes `ca-` / `kv-`).
 * Paytm-inspired light theme: navy for headings and primary actions, cyan for
 * highlights, active states and AI/voice interactions, mostly white surfaces.
 */
export const assistantStyles = `
.ca-root {
  /* design tokens */
  --kv-navy: #002970; --kv-navy-2: #0A3D8F; --kv-deep: #002E6E;
  --kv-cyan: #00BAF2; --kv-cyan-ink: #0072BC; --kv-sky: #E8F8FF; --kv-sky-2: #F2FBFF;
  --kv-bg: #F5F9FC; --kv-surface: #FFFFFF; --kv-text: #101828; --kv-muted: #667085; --kv-dim: #8A94A6;
  --kv-border: #E4EAF0; --kv-border-2: #D5DEE8;
  --kv-ok: #129E69; --kv-ok-bg: #E8F7F0; --kv-warn: #B26A00; --kv-warn-bg: #FFF4E0; --kv-warn-line: #E99A19;
  --kv-bad: #D93036; --kv-bad-bg: #FDEDEE; --kv-info-bg: #EAF3FF;
  --kv-shadow-sm: 0 1px 2px rgba(16, 24, 40, .05);
  --kv-shadow-md: 0 6px 20px rgba(0, 41, 112, .07);
  --kv-radius: 16px;
  /* legacy aliases (used by a few inline styles) */
  --ca-text: var(--kv-text); --ca-muted: var(--kv-muted); --ca-dim: var(--kv-dim);
  --ca-border: var(--kv-border); --ca-panel: var(--kv-surface);

  position: relative; z-index: 1; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column;
  color: var(--kv-text);
  font-family: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', 'Nirmala UI', sans-serif;
  font-size: 15px; line-height: 1.6;
  background:
    radial-gradient(1100px 420px at 50% -180px, rgba(0, 186, 242, .10), transparent 70%),
    var(--kv-bg);
  overflow-x: clip;
}
.ca-root button { font: inherit; cursor: pointer; }
.ca-root button:disabled { cursor: not-allowed; opacity: .5; }
.ca-root :focus-visible { outline: 2px solid var(--kv-cyan); outline-offset: 2px; }
.ca-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }

/* ── brand ────────────────────────────────────────────────────────── */
.kv-mark { display: block; flex: none; }
.kv-wordmark { display: flex; flex-direction: column; line-height: 1.15; }
.kv-name { font-size: 18px; font-weight: 750; letter-spacing: -.01em; color: var(--kv-navy); }
.kv-ai { color: var(--kv-cyan-ink); margin-left: 3px; }
.kv-tagline { font-size: 12px; color: var(--kv-muted); font-weight: 500; }
.kv-proto { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: var(--kv-muted); }
.kv-proto::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--kv-cyan); }

/* ── header ───────────────────────────────────────────────────────── */
.ca-header { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 10px 12px; flex-wrap: wrap;
  padding: 10px 24px; min-height: 64px; background: rgba(255,255,255,.92); backdrop-filter: saturate(1.4) blur(10px);
  border-bottom: 1px solid var(--kv-border); }
.ca-brand { display: flex; align-items: center; gap: 10px; margin-right: auto; min-width: 0; text-decoration: none; }
.ca-status { display: inline-flex; align-items: center; gap: 7px; padding: 4px 10px 4px 9px; border-radius: 999px; font-size: 12px; font-weight: 600;
  color: var(--kv-ok); background: var(--kv-ok-bg); white-space: nowrap; transition: background .2s, color .2s; }
.ca-status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.ca-status.busy { color: var(--kv-cyan-ink); background: var(--kv-sky); }
.ca-status.busy::before { animation: ca-blink 1.1s ease-in-out infinite; }
.ca-status.voice { color: #fff; background: var(--kv-cyan-ink); }
@keyframes ca-blink { 50% { opacity: .3; } }

.ca-modes { display: inline-flex; padding: 3px; border-radius: 999px; background: #EEF3F8; border: 1px solid var(--kv-border); }
.ca-modes a { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 600;
  color: var(--kv-muted); text-decoration: none; transition: background .2s, color .2s, box-shadow .2s; }
.ca-modes a:hover { color: var(--kv-navy); }
.ca-modes a.on { background: var(--kv-surface); color: var(--kv-navy); box-shadow: 0 1px 3px rgba(16,24,40,.12); }
.ca-modes a.on svg { color: var(--kv-cyan-ink); }

.ca-chip { display: inline-flex; align-items: center; gap: 9px; padding: 3px 12px 3px 3px; border-radius: 999px;
  background: var(--kv-surface); border: 1px solid var(--kv-border); font-size: 13px; color: var(--kv-muted); max-width: 100%; }
.ca-chip strong { color: var(--kv-text); font-weight: 600; }
.ca-chip-text { display: flex; flex-direction: column; line-height: 1.2; min-width: 0; }
.ca-chip-text strong { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ca-chip-text small { font-size: 11px; color: var(--kv-muted); white-space: nowrap; }
.ca-initials { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; flex: none;
  font-size: 12px; font-weight: 700; color: var(--kv-navy); background: var(--kv-sky); border: 1px solid #CDEFFC; }
.ca-ghost { display: inline-flex; align-items: center; gap: 6px; background: var(--kv-surface); border: 1px solid var(--kv-border);
  color: var(--kv-navy); border-radius: 10px; padding: 7px 11px; font-size: 13px; font-weight: 500; line-height: 1.2; text-decoration: none; height: 34px;
  transition: background .15s, border-color .15s, color .15s, transform .15s; }
.ca-ghost:hover:not(:disabled) { border-color: var(--kv-border-2); background: var(--kv-sky-2); }
.ca-ghost:active:not(:disabled) { transform: translateY(1px); }
.ca-ghost[aria-pressed="true"] { color: var(--kv-cyan-ink); border-color: #9FDDF6; background: var(--kv-sky); }
.ca-ghost svg { flex: none; }
.ca-ghost.ca-icon-only { width: 34px; padding: 0; justify-content: center; }
select.ca-ghost { appearance: none; padding-right: 26px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23667085' stroke-width='2.2' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 9px center; }
.ca-link { display: inline-flex; align-items: center; gap: 6px; color: var(--kv-muted); font-size: 13px; text-decoration: none; padding: 7px 4px; }
.ca-link:hover { color: var(--kv-navy); }

/* urgent mode */
.ca-saved { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; padding: 4px 11px; border-radius: 999px; font-size: 12.5px; font-weight: 500;
  color: var(--kv-ok); background: var(--kv-ok-bg); border: 1px solid #BFE8D6; animation: ca-in .25s ease-out; }
.ca-bubble.urgent { border-color: #F5C2C4 !important; background: #FFF6F6 !important; }
.ca-urgent-badge { padding: 4px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  color: var(--kv-bad); background: var(--kv-bad-bg); border: 1px solid #F5C2C4; animation: ca-urgent-pulse 1.8s ease-in-out infinite; }
@keyframes ca-urgent-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(217,48,54,.28); } 50% { box-shadow: 0 0 0 5px rgba(217,48,54,0); } }
.ca-urgent-banner { flex-basis: 100%; display: flex; align-items: center; gap: 12px;
  padding: 10px 12px 10px 14px; border-radius: 12px; font-size: 13.5px; color: #7A1F23; line-height: 1.45;
  background: #FFF1F1; border: 1px solid #F5C2C4; animation: ca-in .3s ease-out; }
.ca-urgent-banner > span:first-child { font-size: 18px; }
.ca-urgent-banner b { color: #5C1215; }
.ca-call { margin-left: auto; flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 10px;
  font-weight: 700; color: #fff; text-decoration: none; background: var(--kv-bad); transition: background .15s; }
.ca-call:hover { background: #B8252A; }

/* ── stepper ──────────────────────────────────────────────────────── */
.ca-steps { display: flex; gap: 4px; justify-content: center; padding: 14px 16px 2px; flex-wrap: wrap; }
.ca-step { display: flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 500; color: var(--kv-dim); padding: 5px 12px 5px 6px;
  border-radius: 999px; border: 1px solid transparent; transition: background .2s, color .2s; }
.ca-step i { width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 11px; font-weight: 700;
  background: var(--kv-surface); border: 1px solid var(--kv-border-2); color: var(--kv-muted); transition: all .2s; }
.ca-step.active { color: var(--kv-navy); background: var(--kv-surface); box-shadow: var(--kv-shadow-sm); border-color: var(--kv-border); }
.ca-step.active i { background: var(--kv-navy); border-color: var(--kv-navy); color: #fff; }
.ca-step.done { color: var(--kv-ok); }
.ca-step.done i { background: var(--kv-ok-bg); border-color: #BFE8D6; color: var(--kv-ok); }

/* ── conversation ─────────────────────────────────────────────────── */
.ca-main { flex: 1; width: 100%; max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; min-height: 0; padding: 4px 20px 0; }
.ca-thread { flex: 1; display: flex; flex-direction: column; gap: 18px; padding: 18px 0 28px; }
.ca-row { display: flex; gap: 10px; align-items: flex-start; animation: ca-in .22s ease-out; }
.ca-row.user { justify-content: flex-end; }
@keyframes ca-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.ca-avatar { flex-shrink: 0; width: 32px; height: 32px; border-radius: 50%; display: grid; place-items: center;
  background: var(--kv-surface); border: 1px solid var(--kv-border); box-shadow: var(--kv-shadow-sm); margin-top: 2px; }
.ca-bubble-wrap { display: flex; flex-direction: column; gap: 10px; max-width: min(640px, 86%); min-width: 0; }
.ca-bubble { padding: 11px 15px; border-radius: 18px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 1.62; }
.ca-row.assistant .ca-bubble { background: var(--kv-surface); border: 1px solid var(--kv-border); border-top-left-radius: 6px; box-shadow: var(--kv-shadow-sm); }
.ca-row.user .ca-bubble { background: var(--kv-navy); color: #fff; border-top-right-radius: 6px; }
.ca-attach-line { display: inline-flex; align-items: center; gap: 7px; }
.ca-attach-line svg { flex: none; opacity: .85; }
.ca-bubble.error { border-color: #F5C2C4 !important; background: var(--kv-bad-bg) !important; color: #8A1C21; }
.ca-bubble.success { border-color: #BFE8D6 !important; background: #F4FBF8 !important; }

/* ── cards ────────────────────────────────────────────────────────── */
.ca-card { background: var(--kv-surface); border: 1px solid var(--kv-border); border-radius: var(--kv-radius); padding: 18px; box-shadow: var(--kv-shadow-md);
  animation: ca-card-in .28s cubic-bezier(.2,.8,.2,1); overflow: hidden; }
@keyframes ca-card-in { from { opacity: 0; transform: translateY(8px) scale(.99); } to { opacity: 1; transform: none; } }
.ca-card h3 { margin: 0 0 14px; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--kv-muted); font-weight: 700;
  display: flex; align-items: center; gap: 8px; }
.ca-card h3 svg { color: var(--kv-cyan-ink); }

/* categories */
.ca-cats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ca-cat { text-align: left; display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; column-gap: 12px; row-gap: 1px; align-items: center;
  padding: 13px 14px; border-radius: 14px; color: var(--kv-text); background: var(--kv-surface); border: 1px solid var(--kv-border);
  box-shadow: var(--kv-shadow-sm); transition: border-color .18s, box-shadow .18s, transform .18s, background .18s; }
.ca-cat:hover:not(:disabled) { border-color: #8AD8F7; box-shadow: 0 6px 18px rgba(0, 114, 188, .12); transform: translateY(-1px); }
.ca-cat:active:not(:disabled) { transform: translateY(0); }
.ca-cat .ico { grid-row: span 2; width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center;
  color: var(--kv-navy); background: var(--kv-sky); transition: background .18s, color .18s; }
.ca-cat:hover:not(:disabled) .ico { background: var(--kv-navy); color: #fff; }
.ca-cat b { font-size: 14.5px; font-weight: 600; color: var(--kv-navy); line-height: 1.3; }
.ca-cat > span:last-child { font-size: 12px; color: var(--kv-muted); line-height: 1.35; }
.ca-cat:disabled { opacity: .55; }

/* key-value summary */
.ca-kv { display: grid; grid-template-columns: minmax(110px, auto) 1fr; margin: 0; font-size: 14px; }
.ca-kv dt, .ca-kv dd { padding: 9px 0; border-bottom: 1px dashed var(--kv-border); }
.ca-kv dt { color: var(--kv-muted); }
.ca-kv dd { margin: 0; font-weight: 600; color: var(--kv-text); overflow-wrap: anywhere; text-align: right; }
.ca-kv dt:last-of-type, .ca-kv dd:last-of-type { border-bottom: 0; }
.ca-src { font-weight: 500; font-size: 11.5px; color: var(--kv-muted); margin-left: 6px; }
.ca-total { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin: 6px -18px 0; padding: 14px 18px;
  background: var(--kv-sky-2); border-top: 1px solid #D7EFFA; border-bottom: 1px solid #D7EFFA; }
.ca-total > span { font-size: 13px; color: var(--kv-muted); font-weight: 600; }
.ca-total strong { display: block; font-size: 24px; font-weight: 750; color: var(--kv-navy); letter-spacing: -.01em; text-align: right; font-variant-numeric: tabular-nums; }
.ca-total .ca-src { display: block; text-align: right; margin: 0; }
.ca-doclist { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }
.ca-doclist span { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 2px 8px; border-radius: 6px; font-size: 12.5px; font-weight: 500;
  background: #F2F5F9; color: var(--kv-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ca-doclist svg { color: var(--kv-cyan-ink); flex: none; }

/* documents read */
.ca-docs { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ca-doc { display: flex; gap: 12px; align-items: center; padding: 11px 12px; border-radius: 12px; background: #FAFCFE; border: 1px solid var(--kv-border); font-size: 14px; }
.ca-doc-ico { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex: none; color: var(--kv-navy); background: var(--kv-sky); }
.ca-doc b { color: var(--kv-text); font-weight: 600; }
.ca-doc small { display: block; color: var(--kv-muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
.ca-badge { flex-shrink: 0; display: inline-flex; align-items: center; gap: 4px; font-size: 11.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; margin-left: auto; }
.ca-badge.ok { background: var(--kv-ok-bg); color: var(--kv-ok); }
.ca-badge.bad { background: var(--kv-bad-bg); color: var(--kv-bad); }
.ca-badge.info { background: var(--kv-info-bg); color: var(--kv-cyan-ink); }

.ca-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 16px; align-items: center; }
.ca-primary { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 12px; padding: 12px 20px;
  font-weight: 650; font-size: 15px; color: #fff; background: var(--kv-navy); box-shadow: 0 4px 12px rgba(0, 41, 112, .22);
  transition: background .15s, transform .15s, box-shadow .15s; }
.ca-primary:hover:not(:disabled) { background: var(--kv-deep); box-shadow: 0 6px 16px rgba(0, 41, 112, .28); }
.ca-primary:active:not(:disabled) { transform: translateY(1px); }
.ca-card .ca-actions .ca-primary { flex: 1 1 auto; }
.ca-limit { padding: 14px; border-radius: 14px; background: var(--kv-sky-2); border: 1px solid #CDEFFC; margin-bottom: 12px; }
.ca-limit-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.ca-limit-top span { font-size: 13px; color: var(--kv-muted); font-weight: 600; }
.ca-limit-top strong { font-size: 26px; font-weight: 750; color: var(--kv-navy); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.ca-meter { height: 8px; border-radius: 999px; background: #DCEBF5; overflow: hidden; margin: 10px 0 8px; }
.ca-meter i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--kv-cyan), var(--kv-navy)); transition: width .4s ease; }
.ca-limit-sub { font-size: 12.5px; color: var(--kv-muted); }
.ca-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 12px; }
.ca-stats > div { padding: 10px; border-radius: 12px; background: #F7F9FC; border: 1px solid var(--kv-border); text-align: center; }
.ca-stats strong { display: block; font-size: 20px; font-weight: 750; color: var(--kv-navy); line-height: 1.2; }
.ca-stats span { display: block; font-size: 11.5px; color: var(--kv-muted); line-height: 1.3; }
.ca-recent { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ca-recent li { display: flex; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 12px; background: #FAFCFE; border: 1px solid var(--kv-border); }
.ca-recent b { display: block; font-size: 13.5px; color: var(--kv-text); font-weight: 600; }
.ca-recent small { display: block; font-size: 12px; color: var(--kv-muted); }
.ca-recent .ca-decision { margin-left: auto; font-size: 11.5px; padding: 4px 10px; white-space: nowrap; }
@media (max-width: 640px) { .ca-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ca-recent .ca-decision::before { display: none; } }
.ca-note { font-size: 12.5px; color: var(--kv-muted); margin: 12px 0 0; }

/* result */
.ca-result-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.ca-result-head b { font-size: 15px; color: var(--kv-navy); font-variant-numeric: tabular-nums; }
.ca-decision { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 700; padding: 5px 12px; border-radius: 999px; }
.ca-decision::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
.ca-decision.APPROVED { background: var(--kv-ok-bg); color: var(--kv-ok); }
.ca-decision.PARTIAL { background: var(--kv-info-bg); color: var(--kv-cyan-ink); }
.ca-decision.REJECTED { background: var(--kv-bad-bg); color: var(--kv-bad); }
.ca-decision.MANUAL_REVIEW, .ca-decision.PENDING { background: var(--kv-warn-bg); color: var(--kv-warn); }
.ca-amounts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0 0 12px; }
.ca-amounts > div { padding: 12px 14px; border-radius: 12px; background: #F7F9FC; border: 1px solid var(--kv-border); }
.ca-amounts > div.main { background: var(--kv-sky-2); border-color: #CDEFFC; }
.ca-amounts > div.main.APPROVED, .ca-amounts > div.main.PARTIAL { background: #F1FAF6; border-color: #BFE8D6; }
.ca-amounts > div.main.APPROVED strong, .ca-amounts > div.main.PARTIAL strong { color: var(--kv-ok); }
.ca-amounts > div.main.MANUAL_REVIEW { background: #FFF9EE; border-color: #F6D9A6; }
.ca-amounts span { display: block; font-size: 12px; color: var(--kv-muted); font-weight: 600; }
.ca-amounts strong { font-size: 24px; font-weight: 750; color: var(--kv-navy); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.ca-reasons { margin: 4px 0 0; padding: 0; list-style: none; display: grid; gap: 7px; font-size: 14px; color: #344054; }
.ca-reasons li { display: flex; gap: 8px; align-items: flex-start; }
.ca-reasons li::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--kv-cyan); margin-top: 8px; }

/* typing / working indicator */
.ca-typing { display: inline-flex; gap: 6px; align-items: center; padding: 11px 15px; border-radius: 18px; border-top-left-radius: 6px;
  background: var(--kv-surface); border: 1px solid var(--kv-border); color: var(--kv-muted); font-size: 13.5px; box-shadow: var(--kv-shadow-sm); }
.ca-typing span { width: 6px; height: 6px; border-radius: 50%; background: var(--kv-cyan); animation: ca-bounce 1.2s infinite; }
.ca-typing span:nth-child(2) { animation-delay: .15s; } .ca-typing span:nth-child(3) { animation-delay: .3s; margin-right: 4px; }
@keyframes ca-bounce { 0%, 80%, 100% { opacity: .35; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

/* ── composer ─────────────────────────────────────────────────────── */
.ca-composer { position: sticky; bottom: 0; z-index: 5; padding: 14px 0 calc(16px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, rgba(245,249,252,0), var(--kv-bg) 26%); }
.ca-tray { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ca-file { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 6px 6px 6px 8px; border-radius: 12px; font-size: 13px;
  background: var(--kv-surface); border: 1px solid var(--kv-border); box-shadow: var(--kv-shadow-sm); animation: ca-in .2s ease-out; }
.ca-file-ico { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; flex: none; color: var(--kv-navy); background: var(--kv-sky); }
.ca-file-meta { display: flex; flex-direction: column; min-width: 0; line-height: 1.25; }
.ca-file-meta span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 190px; font-weight: 500; color: var(--kv-text); }
.ca-file-meta small { font-size: 11px; color: var(--kv-muted); }
.ca-x { width: 26px; height: 26px; border-radius: 8px; border: 0; background: transparent; color: var(--kv-muted); display: grid; place-items: center; }
.ca-x:hover:not(:disabled) { background: #F2F5F9; color: var(--kv-bad); }
.ca-bar { display: flex; align-items: flex-end; gap: 6px; padding: 7px; border-radius: 20px; background: var(--kv-surface); border: 1px solid var(--kv-border);
  box-shadow: 0 10px 30px rgba(0, 41, 112, .09), 0 1px 2px rgba(16,24,40,.04); transition: border-color .15s, box-shadow .15s; }
.ca-bar:focus-within { border-color: #8AD8F7; box-shadow: 0 10px 30px rgba(0, 41, 112, .10), 0 0 0 4px rgba(0, 186, 242, .12); }
.ca-bar textarea { flex: 1; min-width: 0; resize: none; border: 0; outline: none; background: transparent; color: var(--kv-text);
  font: inherit; font-size: 15px; padding: 10px 6px; max-height: 120px; }
.ca-bar textarea::placeholder { color: var(--kv-dim); }
.ca-icon { flex-shrink: 0; width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; border: 0;
  background: transparent; color: var(--kv-muted); transition: background .15s, color .15s, transform .15s, box-shadow .2s; }
.ca-icon:hover:not(:disabled) { color: var(--kv-navy); background: #F2F5F9; }
.ca-icon:active:not(:disabled) { transform: scale(.96); }
.ca-icon.send { background: var(--kv-navy); color: #fff; }
.ca-icon.send:hover:not(:disabled) { background: var(--kv-deep); color: #fff; }
.ca-icon.send:disabled { background: #C9D3E0; opacity: 1; }
.ca-icon.ca-mic { color: var(--kv-cyan-ink); background: var(--kv-sky); }
.ca-icon.ca-mic:hover:not(:disabled) { color: #fff; background: var(--kv-cyan-ink); box-shadow: 0 0 0 5px rgba(0, 186, 242, .16); }
.ca-continue { display: flex; justify-content: center; margin-bottom: 10px; }
.ca-continue .ca-primary { padding: 10px 18px; font-size: 14px; animation: ca-in .25s ease-out; }
.ca-hint { font-size: 12px; color: var(--kv-muted); text-align: center; margin-top: 8px; }
.ca-err { font-size: 12.5px; color: var(--kv-bad); text-align: center; margin-top: 6px; }
.ca-note-line { text-align: center; font-size: 11.5px; color: var(--kv-dim); margin-top: 8px; }

/* ── login ────────────────────────────────────────────────────────── */
.ca-login { flex: 1; display: grid; place-items: center; padding: 40px 16px; }
.ca-login-card { width: 100%; max-width: 440px; text-align: center; padding: 36px 32px 26px; border-radius: 24px; background: var(--kv-surface);
  border: 1px solid var(--kv-border); box-shadow: 0 20px 50px rgba(0, 41, 112, .08), 0 1px 2px rgba(16,24,40,.04); animation: ca-card-in .35s ease-out; }
.ca-login-brand { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-bottom: 22px; }
.ca-login-brand .kv-wordmark { align-items: center; }
.ca-login-brand .kv-name { font-size: 22px; }
.ca-login-card h1 { font-size: 26px; line-height: 1.25; margin: 0 0 8px; color: var(--kv-navy); font-weight: 750; letter-spacing: -.015em; }
.ca-login-card > p { color: var(--kv-muted); margin: 0 0 24px; font-size: 14.5px; }
.ca-field { display: grid; gap: 6px; text-align: left; margin-bottom: 14px; }
.ca-field label { font-size: 13px; color: #344054; font-weight: 600; }
.ca-field input { font: inherit; font-size: 16px; letter-spacing: .04em; text-transform: uppercase; padding: 13px 14px; border-radius: 12px;
  color: var(--kv-text); background: var(--kv-surface); border: 1px solid var(--kv-border-2); transition: border-color .15s, box-shadow .15s; }
.ca-field input::placeholder { text-transform: none; letter-spacing: 0; color: var(--kv-dim); }
.ca-field input:hover { border-color: #B8C6D6; }
.ca-field input:focus { border-color: var(--kv-cyan); outline: none; box-shadow: 0 0 0 4px rgba(0, 186, 242, .15); }
.ca-login-card .ca-primary { width: 100%; padding: 13px 20px; }
.ca-privacy { display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 12.5px; color: var(--kv-muted); margin: 16px 0 0; }
.ca-login-foot { margin-top: 22px; padding-top: 16px; border-top: 1px solid var(--kv-border); display: flex; justify-content: center; }

/* ── voice conversation (real states from voiceConversation.ts) ───── */
.ca-voice { flex: 1; display: flex; align-items: center; gap: 14px; min-height: 58px; padding: 2px 4px 2px 2px; min-width: 0;
  animation: ca-voice-in .25s cubic-bezier(.2,.8,.2,1); }
@keyframes ca-voice-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.ca-orb { position: relative; flex: none; width: 54px; height: 54px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; }
.ca-orb-core { --lvl: 0; position: absolute; inset: 7px; border-radius: 50%;
  background: radial-gradient(circle at 34% 30%, #7FDDFB 0%, #00BAF2 42%, #0072BC 78%, #002970 100%);
  box-shadow: 0 0 calc(8px + var(--lvl) * 26px) rgba(0, 186, 242, calc(.35 + var(--lvl) * .45));
  transform: scale(calc(1 + var(--lvl) * .22)); transition: transform .08s linear, box-shadow .12s linear; }
.ca-ring { position: absolute; inset: 0; border-radius: 50%; border: 2px solid rgba(0, 186, 242, .55); opacity: 0; pointer-events: none; }
.ca-eq { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 3px; opacity: 0; transition: opacity .2s; }
.ca-eq i { width: 3px; height: 7px; border-radius: 2px; background: #fff; }
.ca-voice[data-phase="listening"] .ca-ring { animation: ca-ripple 2.2s cubic-bezier(.2,.6,.3,1) infinite; }
.ca-voice[data-phase="listening"] .ca-ring.r2 { animation-delay: .73s; }
.ca-voice[data-phase="listening"] .ca-ring.r3 { animation-delay: 1.46s; }
@keyframes ca-ripple { 0% { transform: scale(.9); opacity: .65; } 100% { transform: scale(1.75); opacity: 0; } }
.ca-voice[data-phase="thinking"] .ca-orb-core { animation: ca-breathe 1.6s ease-in-out infinite; filter: saturate(.85); }
.ca-voice[data-phase="thinking"] .ca-ring.r1 { opacity: 1; inset: -3px; border: 2px solid transparent;
  background: conic-gradient(from 0deg, transparent 0 60%, #00BAF2 85%, #002970 100%) border-box;
  -webkit-mask: linear-gradient(#000 0 0) padding-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
  animation: ca-spin 1s linear infinite; }
@keyframes ca-breathe { 0%,100% { transform: scale(.94); } 50% { transform: scale(1.03); } }
@keyframes ca-spin { to { transform: rotate(360deg); } }
.ca-voice[data-phase="speaking"] .ca-orb-core { background: radial-gradient(circle at 34% 30%, #3A7BD5 0%, #0A3D8F 55%, #002970 100%);
  box-shadow: 0 0 22px rgba(0, 41, 112, .35); }
.ca-voice[data-phase="speaking"] .ca-eq { opacity: 1; }
.ca-voice[data-phase="speaking"] .ca-eq i { animation: ca-eq .9s ease-in-out infinite; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(2) { animation-delay: .15s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(3) { animation-delay: .3s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(4) { animation-delay: .45s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(5) { animation-delay: .6s; }
@keyframes ca-eq { 0%,100% { height: 5px; } 50% { height: 18px; } }
.ca-voice-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ca-voice-text b { font-size: 14px; font-weight: 650; color: var(--kv-navy); }
.ca-voice[data-phase="listening"] .ca-voice-text b { color: var(--kv-cyan-ink); }
.ca-voice-text span { font-size: 13.5px; color: var(--kv-muted); overflow: hidden; text-overflow: ellipsis; display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.ca-voice-end { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 999px;
  border: 1px solid #F5C2C4; background: var(--kv-bad-bg); color: var(--kv-bad); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  transition: background .15s, transform .15s; }
.ca-voice-end:hover { background: #FBDADC; }
.ca-voice-end:active { transform: translateY(1px); }

/* ── responsive ───────────────────────────────────────────────────── */
@media (max-width: 1180px) { .kv-tagline { display: none; } }
@media (max-width: 1024px) {
  .ca-header { padding: 10px 16px; }
  .ca-hide-md { display: none !important; }
}
@media (max-width: 640px) {
  .ca-header { padding: 8px 12px; gap: 8px; min-height: 56px; }
  .ca-hide-sm, .kv-tagline { display: none !important; }
  /* two-row header: brand · member · logout / mode switch · voice controls */
  .ca-brand { order: 0; }
  .ca-chip, .ca-switch, .ca-urgent-badge { order: 1; }
  .ca-modes { order: 2; margin-right: auto; }
  .ca-header > select, .ca-header > .ca-ghost:not(.ca-switch) { order: 3; }
  .ca-urgent-banner { order: 4; }
  .ca-chip { padding: 3px; }
  .ca-chip-text { display: none; }
  .ca-modes a { padding: 6px 11px; }
  .ca-modes a svg { display: none; }
  .ca-ghost { padding: 7px 9px; }
  .ca-main { padding: 4px 14px 0; }
  /* full-width conversation: no avatar column, so cards sit centred */
  .ca-row.assistant .ca-avatar { display: none; }
  .ca-row.assistant .ca-bubble-wrap { max-width: 100%; width: 100%; }
  .ca-row.assistant .ca-bubble, .ca-row.assistant .ca-typing { align-self: flex-start; max-width: 94%; }
  .ca-row.user .ca-bubble-wrap { max-width: 86%; }
  .ca-thread { gap: 14px; }
  .ca-cats { grid-template-columns: 1fr 1fr; }
  .ca-cat { grid-template-columns: 1fr; row-gap: 6px; padding: 12px; }
  .ca-cat .ico { grid-row: auto; width: 36px; height: 36px; }
  /* compact stepper: numbers only, the current step keeps its label */
  .ca-steps { justify-content: center; flex-wrap: nowrap; gap: 6px; padding: 12px 12px 0; }
  .ca-step { flex: none; }
  .ca-step:not(.active) { font-size: 0; gap: 0; padding: 3px; }
  .ca-step i { font-size: 11px; }
  .ca-note-line { font-size: 11px; line-height: 1.45; }
  .ca-login-card { padding: 28px 20px 22px; border-radius: 20px; }
  .ca-login-card h1 { font-size: 23px; }
  .ca-kv { grid-template-columns: 1fr 1.4fr; }
  .ca-amounts strong, .ca-total strong { font-size: 21px; }
  .ca-urgent-banner { flex-wrap: wrap; }
}
@media (prefers-reduced-motion: reduce) {
  .ca-root *, .ca-root *::before, .ca-root *::after { animation: none !important; transition: none !important; }
  .ca-voice[data-phase="speaking"] .ca-eq i { height: 12px; }
}
`
