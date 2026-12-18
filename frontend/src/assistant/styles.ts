/** Scoped styles for the assistant page (all classes `ca-`). Matches the app's indigo/violet dark theme. */
export const assistantStyles = `
.ca-root {
  --ca-bg: #070b18; --ca-panel: rgba(15, 23, 42, 0.78); --ca-panel-2: rgba(30, 41, 59, 0.6);
  --ca-border: rgba(99, 102, 241, 0.18); --ca-border-2: rgba(148, 163, 184, 0.14);
  --ca-text: #e2e8f0; --ca-muted: #94a3b8; --ca-dim: #64748b;
  --ca-primary: #6366f1; --ca-primary-2: #8b5cf6; --ca-glow: rgba(99, 102, 241, 0.35);
  --ca-ok: #34d399; --ca-ok-bg: rgba(16, 185, 129, 0.12); --ca-warn: #fbbf24; --ca-warn-bg: rgba(245, 158, 11, 0.12);
  --ca-bad: #f87171; --ca-bad-bg: rgba(239, 68, 68, 0.12);
  position: relative; z-index: 1; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column;
  color: var(--ca-text); font-family: 'Inter', system-ui, sans-serif; font-size: 15px; line-height: 1.55;
  background:
    radial-gradient(900px 500px at 15% -10%, rgba(99,102,241,0.18), transparent 60%),
    radial-gradient(700px 400px at 95% 10%, rgba(139,92,246,0.14), transparent 60%),
    var(--ca-bg);
  overflow-x: clip;
}
.ca-root button { font: inherit; cursor: pointer; }
.ca-root button:disabled { cursor: not-allowed; opacity: .5; }
.ca-root :focus-visible { outline: 2px solid #a5b4fc; outline-offset: 2px; }
.ca-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }

/* header */
.ca-header { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 14px; flex-wrap: wrap;
  padding: 12px 20px; background: rgba(7, 11, 24, 0.82); backdrop-filter: blur(14px); border-bottom: 1px solid var(--ca-border); }
.ca-brand { display: flex; align-items: center; gap: 11px; margin-right: auto; }
.ca-logo { width: 38px; height: 38px; border-radius: 12px; display: grid; place-items: center; font-size: 19px;
  background: linear-gradient(135deg, var(--ca-primary), var(--ca-primary-2)); box-shadow: 0 6px 20px var(--ca-glow); }
.ca-brand b { display: block; font-size: 16px; letter-spacing: .01em; }
.ca-brand span { display: block; font-size: 12px; color: var(--ca-dim); }
.ca-modes { display: inline-flex; padding: 3px; border-radius: 999px; border: 1px solid var(--ca-border); background: rgba(255,255,255,.03); }
.ca-modes a { padding: 5px 12px; border-radius: 999px; font-size: 13px; color: var(--ca-muted); text-decoration: none; transition: background .15s, color .15s; }
.ca-modes a:hover { color: var(--ca-text); }
.ca-modes a.on { background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff; }
.ca-saved { align-self: flex-start; display: inline-block; padding: 5px 11px; border-radius: 999px; font-size: 12.5px;
  color: #a7f3d0; background: rgba(16,185,129,.1); border: 1px solid rgba(16,185,129,.3); animation: ca-voice-in .3s ease-out; }
.ca-bubble.urgent { border-color: rgba(248,113,113,.45); background: linear-gradient(180deg, rgba(127,29,29,.35), rgba(30,27,75,.6)); }
.ca-urgent-badge { padding: 5px 11px; border-radius: 999px; font-size: 12px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase;
  color: #fecaca; background: rgba(220,38,38,.18); border: 1px solid rgba(248,113,113,.5); animation: ca-urgent-pulse 1.6s ease-in-out infinite; }
@keyframes ca-urgent-pulse { 0%,100% { box-shadow: 0 0 0 0 rgba(248,113,113,.45); } 50% { box-shadow: 0 0 0 6px rgba(248,113,113,0); } }
.ca-urgent-banner { flex-basis: 100%; display: flex; align-items: center; gap: 12px;
  padding: 10px 14px; border-radius: 14px; font-size: 13.5px; color: #fee2e2; line-height: 1.4;
  background: linear-gradient(90deg, rgba(153,27,27,.55), rgba(76,29,149,.45)); border: 1px solid rgba(248,113,113,.45);
  box-shadow: 0 8px 30px rgba(127,29,29,.35); animation: ca-voice-in .35s ease-out; }
.ca-urgent-banner > span:first-child { font-size: 20px; }
.ca-urgent-banner b { color: #fff; }
.ca-call { margin-left: auto; flex: none; padding: 8px 14px; border-radius: 999px; font-weight: 700; color: #fff; text-decoration: none;
  background: #dc2626; box-shadow: 0 4px 14px rgba(220,38,38,.45); }
.ca-call:hover { background: #b91c1c; }
@media (prefers-reduced-motion: reduce) { .ca-urgent-badge { animation: none; } }
.ca-note { text-align: center; font-size: 11.5px; opacity: .8; margin-top: 6px; }
.ca-chip { display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px;
  background: var(--ca-panel-2); border: 1px solid var(--ca-border-2); font-size: 13px; color: var(--ca-muted); }
.ca-chip strong { color: var(--ca-text); font-weight: 600; }
.ca-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ca-ok); box-shadow: 0 0 8px var(--ca-ok); }
.ca-ghost { background: transparent; border: 1px solid var(--ca-border-2); color: var(--ca-muted); border-radius: 10px; padding: 7px 12px; font-size: 13px; }
.ca-ghost:hover:not(:disabled) { color: var(--ca-text); border-color: var(--ca-border); background: var(--ca-panel-2); }
.ca-ghost[aria-pressed="true"] { color: #c7d2fe; border-color: rgba(99,102,241,.5); background: rgba(99,102,241,.14); }
.ca-link { color: var(--ca-muted); font-size: 13px; text-decoration: none; }
.ca-link:hover { color: #c7d2fe; }

/* stepper */
.ca-steps { display: flex; gap: 6px; justify-content: center; padding: 14px 16px 0; flex-wrap: wrap; }
.ca-step { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--ca-dim); padding: 5px 11px; border-radius: 999px; border: 1px solid transparent; }
.ca-step i { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 10px; background: var(--ca-panel-2); border: 1px solid var(--ca-border-2); }
.ca-step.active { color: #c7d2fe; border-color: rgba(99,102,241,.35); background: rgba(99,102,241,.1); }
.ca-step.active i { background: var(--ca-primary); border-color: var(--ca-primary); color: #fff; }
.ca-step.done { color: var(--ca-ok); }
.ca-step.done i { background: var(--ca-ok-bg); border-color: rgba(52,211,153,.4); color: var(--ca-ok); }

/* main column */
.ca-main { flex: 1; width: 100%; max-width: 860px; margin: 0 auto; display: flex; flex-direction: column; min-height: 0; padding: 8px 16px 0; }
.ca-thread { flex: 1; display: flex; flex-direction: column; gap: 16px; padding: 18px 0 24px; }
.ca-row { display: flex; gap: 10px; align-items: flex-end; animation: ca-in .25s ease-out; }
.ca-row.user { justify-content: flex-end; }
@keyframes ca-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .ca-row, .ca-typing span { animation: none !important; } }
.ca-avatar { flex-shrink: 0; width: 30px; height: 30px; border-radius: 10px; display: grid; place-items: center; font-size: 15px;
  background: linear-gradient(135deg, var(--ca-primary), var(--ca-primary-2)); }
.ca-bubble-wrap { display: flex; flex-direction: column; gap: 10px; max-width: min(640px, 86%); }
.ca-bubble { padding: 11px 15px; border-radius: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
.ca-row.assistant .ca-bubble { background: var(--ca-panel); border: 1px solid var(--ca-border); border-bottom-left-radius: 5px; }
.ca-row.user .ca-bubble { background: linear-gradient(135deg, var(--ca-primary), #7c3aed); color: #fff; border-bottom-right-radius: 5px; box-shadow: 0 6px 18px rgba(99,102,241,.25); }
.ca-bubble.error { border-color: rgba(248,113,113,.45) !important; background: var(--ca-bad-bg) !important; color: #fecaca; }
.ca-bubble.success { border-color: rgba(52,211,153,.4) !important; }

/* widgets */
.ca-card { background: var(--ca-panel); border: 1px solid var(--ca-border); border-radius: 16px; padding: 16px; }
.ca-card h3 { margin: 0 0 12px; font-size: 13px; text-transform: uppercase; letter-spacing: .07em; color: var(--ca-muted); font-weight: 600; }
.ca-cats { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.ca-cat { text-align: left; display: grid; gap: 3px; padding: 13px 14px; border-radius: 14px; color: var(--ca-text);
  background: linear-gradient(180deg, rgba(30,41,59,.7), rgba(15,23,42,.7)); border: 1px solid var(--ca-border-2); transition: all .15s; }
.ca-cat:hover:not(:disabled) { border-color: rgba(99,102,241,.6); transform: translateY(-2px); box-shadow: 0 8px 22px rgba(99,102,241,.18); }
.ca-cat .ico { font-size: 22px; }
.ca-cat b { font-size: 14.5px; }
.ca-cat span { font-size: 12px; color: var(--ca-dim); }
.ca-kv { display: grid; grid-template-columns: auto 1fr; gap: 8px 16px; margin: 0; font-size: 14px; }
.ca-kv dt { color: var(--ca-dim); }
.ca-kv dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
.ca-src { font-weight: 400; font-size: 12px; color: var(--ca-dim); margin-left: 6px; }
.ca-docs { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ca-doc { display: flex; justify-content: space-between; gap: 10px; align-items: center; padding: 10px 12px; border-radius: 12px; background: var(--ca-panel-2); border: 1px solid var(--ca-border-2); font-size: 13.5px; }
.ca-doc small { display: block; color: var(--ca-dim); font-size: 12px; }
.ca-badge { flex-shrink: 0; font-size: 11.5px; font-weight: 600; padding: 3px 9px; border-radius: 999px; }
.ca-badge.ok { background: var(--ca-ok-bg); color: var(--ca-ok); }
.ca-badge.bad { background: var(--ca-bad-bg); color: var(--ca-bad); }
.ca-badge.info { background: rgba(99,102,241,.14); color: #c7d2fe; }
.ca-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
.ca-primary { border: 0; border-radius: 12px; padding: 11px 18px; font-weight: 600; color: #fff;
  background: linear-gradient(135deg, var(--ca-primary), var(--ca-primary-2)); box-shadow: 0 8px 22px var(--ca-glow); }
.ca-primary:hover:not(:disabled) { filter: brightness(1.08); }
.ca-note { font-size: 12.5px; color: var(--ca-dim); margin: 10px 0 0; }
.ca-result-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.ca-decision { font-size: 13px; font-weight: 700; padding: 5px 12px; border-radius: 999px; }
.ca-decision.APPROVED { background: var(--ca-ok-bg); color: var(--ca-ok); }
.ca-decision.PARTIAL { background: rgba(56,189,248,.12); color: #7dd3fc; }
.ca-decision.REJECTED { background: var(--ca-bad-bg); color: var(--ca-bad); }
.ca-decision.MANUAL_REVIEW, .ca-decision.PENDING { background: var(--ca-warn-bg); color: var(--ca-warn); }
.ca-amounts { display: flex; gap: 28px; flex-wrap: wrap; margin: 4px 0 8px; }
.ca-amounts span { display: block; font-size: 12px; color: var(--ca-dim); }
.ca-amounts strong { font-size: 24px; }

/* typing */
.ca-typing { display: inline-flex; gap: 5px; align-items: center; padding: 12px 15px; border-radius: 16px; background: var(--ca-panel); border: 1px solid var(--ca-border); color: var(--ca-muted); font-size: 13.5px; }
.ca-typing span { width: 6px; height: 6px; border-radius: 50%; background: #a5b4fc; animation: ca-bounce 1.2s infinite; }
.ca-typing span:nth-child(2) { animation-delay: .15s; } .ca-typing span:nth-child(3) { animation-delay: .3s; }
@keyframes ca-bounce { 0%, 80%, 100% { opacity: .3; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }

/* composer */
.ca-composer { position: sticky; bottom: 0; padding: 12px 0 calc(14px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, transparent, var(--ca-bg) 28%); }
.ca-tray { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.ca-file { display: inline-flex; align-items: center; gap: 8px; max-width: 100%; padding: 6px 6px 6px 12px; border-radius: 999px; font-size: 13px;
  background: var(--ca-panel-2); border: 1px solid var(--ca-border-2); }
.ca-file span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 200px; }
.ca-x { width: 24px; height: 24px; border-radius: 50%; border: 0; background: transparent; color: var(--ca-dim); font-size: 16px; line-height: 1; }
.ca-x:hover { background: rgba(148,163,184,.15); color: var(--ca-text); }
.ca-bar { display: flex; align-items: flex-end; gap: 8px; padding: 8px; border-radius: 18px; background: var(--ca-panel); border: 1px solid var(--ca-border);
  box-shadow: 0 10px 30px rgba(0,0,0,.35); }
.ca-bar textarea { flex: 1; min-width: 0; resize: none; border: 0; outline: none; background: transparent; color: var(--ca-text);
  font: inherit; padding: 9px 6px; max-height: 120px; }
.ca-bar textarea::placeholder { color: var(--ca-dim); }
.ca-icon { flex-shrink: 0; width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; border: 1px solid var(--ca-border-2); background: var(--ca-panel-2); color: var(--ca-muted); }
.ca-icon:hover:not(:disabled) { color: var(--ca-text); border-color: var(--ca-border); }
.ca-icon.live { background: var(--ca-bad); border-color: var(--ca-bad); color: #fff; box-shadow: 0 0 0 6px rgba(248,113,113,.18); }
.ca-icon.send { background: linear-gradient(135deg, var(--ca-primary), var(--ca-primary-2)); border: 0; color: #fff; }
.ca-continue { display: flex; justify-content: center; margin-bottom: 10px; }
.ca-hint { font-size: 12px; color: var(--ca-dim); text-align: center; margin-top: 8px; }
.ca-err { font-size: 12.5px; color: var(--ca-bad); text-align: center; margin-top: 6px; }

/* login */
.ca-login { flex: 1; display: grid; place-items: center; padding: 32px 16px; }
.ca-login-card { width: 100%; max-width: 430px; text-align: center; padding: 34px 28px; border-radius: 24px; background: var(--ca-panel);
  border: 1px solid var(--ca-border); box-shadow: 0 24px 60px rgba(0,0,0,.45), 0 0 0 1px rgba(255,255,255,.02) inset; }
.ca-login-card .ca-logo { width: 56px; height: 56px; font-size: 28px; border-radius: 18px; margin: 0 auto 18px; }
.ca-login-card h1 { font-size: 24px; margin: 0 0 6px; }
.ca-login-card p { color: var(--ca-muted); margin: 0 0 22px; }
.ca-field { display: grid; gap: 6px; text-align: left; margin-bottom: 14px; }
.ca-field label { font-size: 12.5px; color: var(--ca-muted); font-weight: 600; }
.ca-field input { font: inherit; font-size: 16px; letter-spacing: .04em; text-transform: uppercase; padding: 12px 14px; border-radius: 12px;
  color: var(--ca-text); background: rgba(2,6,23,.6); border: 1px solid var(--ca-border-2); }
.ca-field input::placeholder { text-transform: none; letter-spacing: 0; color: var(--ca-dim); }
.ca-field input:focus { border-color: rgba(99,102,241,.7); outline: none; box-shadow: 0 0 0 4px rgba(99,102,241,.15); }
.ca-login-card .ca-primary { width: 100%; }
.ca-login-card .ca-note { margin-top: 16px; }

@media (max-width: 640px) {
  .ca-header { padding: 10px 14px; gap: 8px; }
  .ca-brand span, .ca-hide-sm { display: none; }
  .ca-bubble-wrap { max-width: 92%; }
  .ca-cats { grid-template-columns: 1fr 1fr; }
  .ca-steps { justify-content: flex-start; overflow-x: auto; flex-wrap: nowrap; }
}

/* ── Voice conversation ─────────────────────────────────────────────── */
.ca-mic { position: relative; }
.ca-mic:not(:disabled):hover { color: #fff; box-shadow: 0 0 0 4px rgba(139,92,246,.18), 0 0 22px rgba(139,92,246,.45); }
.ca-voice { flex: 1; display: flex; align-items: center; gap: 14px; min-height: 64px; padding: 4px 4px 4px 2px;
  animation: ca-voice-in .35s cubic-bezier(.2,.8,.2,1); }
@keyframes ca-voice-in { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
.ca-orb { position: relative; flex: none; width: 60px; height: 60px; padding: 0; border: 0; border-radius: 50%;
  background: none; cursor: pointer; }
.ca-orb:focus-visible { outline: 2px solid #a5b4fc; outline-offset: 3px; }
.ca-orb-core { --lvl: 0; position: absolute; inset: 8px; border-radius: 50%;
  background: radial-gradient(circle at 32% 28%, #c4b5fd 0%, #8b5cf6 38%, #4f46e5 70%, #1e1b4b 100%);
  box-shadow: 0 0 calc(18px + var(--lvl) * 40px) rgba(139,92,246,calc(.45 + var(--lvl) * .5)), inset 0 0 14px rgba(255,255,255,.25);
  transform: scale(calc(1 + var(--lvl) * .32)); transition: transform .08s linear, box-shadow .12s linear; }
.ca-ring { position: absolute; inset: 0; border-radius: 50%; border: 2px solid rgba(165,180,252,.55); opacity: 0; pointer-events: none; }
.ca-eq { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 3px; opacity: 0; transition: opacity .2s; }
.ca-eq i { width: 3px; height: 8px; border-radius: 2px; background: #fff; }

/* listening: ripples + the core follows your voice level */
.ca-voice[data-phase="listening"] .ca-ring { animation: ca-ripple 2.1s cubic-bezier(.2,.6,.3,1) infinite; }
.ca-voice[data-phase="listening"] .ca-ring.r2 { animation-delay: .7s; }
.ca-voice[data-phase="listening"] .ca-ring.r3 { animation-delay: 1.4s; }
@keyframes ca-ripple { 0% { transform: scale(1); opacity: .7; } 100% { transform: scale(2.1); opacity: 0; } }

/* thinking: a spinning gradient halo + slow breathing */
.ca-voice[data-phase="thinking"] .ca-orb-core { animation: ca-breathe 1.6s ease-in-out infinite; }
.ca-voice[data-phase="thinking"] .ca-ring.r1 { opacity: 1; inset: -5px; border: 2px solid transparent;
  background: conic-gradient(from 0deg, transparent 0 55%, #22d3ee 75%, #a78bfa 100%) border-box;
  -webkit-mask: linear-gradient(#000 0 0) padding-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude;
  animation: ca-spin 1s linear infinite; }
@keyframes ca-breathe { 0%,100% { transform: scale(.94); } 50% { transform: scale(1.04); } }
@keyframes ca-spin { to { transform: rotate(360deg); } }

/* speaking: equaliser bars + a warm glow */
.ca-voice[data-phase="speaking"] .ca-orb-core { background: radial-gradient(circle at 32% 28%, #a5f3fc 0%, #22d3ee 30%, #6366f1 72%, #1e1b4b 100%);
  box-shadow: 0 0 34px rgba(34,211,238,.5), inset 0 0 14px rgba(255,255,255,.25); }
.ca-voice[data-phase="speaking"] .ca-eq { opacity: 1; }
.ca-voice[data-phase="speaking"] .ca-eq i { animation: ca-eq .9s ease-in-out infinite; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(2) { animation-delay: .15s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(3) { animation-delay: .3s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(4) { animation-delay: .45s; }
.ca-voice[data-phase="speaking"] .ca-eq i:nth-child(5) { animation-delay: .6s; }
@keyframes ca-eq { 0%,100% { height: 6px; } 50% { height: 22px; } }

.ca-voice-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.ca-voice-text b { font-size: 14px; font-weight: 600; color: var(--ca-text);
  background: linear-gradient(90deg, #e0e7ff, #a5b4fc, #e0e7ff); background-size: 200% 100%;
  -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent; animation: ca-shimmer 2.4s linear infinite; }
.ca-voice-text span { font-size: 13.5px; color: var(--ca-muted); overflow: hidden; text-overflow: ellipsis; display: -webkit-box;
  -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
@keyframes ca-shimmer { to { background-position: -200% 0; } }
.ca-voice-end { flex: none; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px;
  border: 1px solid rgba(248,113,113,.4); background: rgba(248,113,113,.1); color: #fecaca; font: inherit; font-size: 13px; cursor: pointer;
  transition: background .15s, transform .15s; }
.ca-voice-end:hover { background: rgba(248,113,113,.2); transform: translateY(-1px); }
.ca-voice-end span { font-size: 10px; }
@media (prefers-reduced-motion: reduce) {
  .ca-voice, .ca-ring, .ca-orb-core, .ca-eq i, .ca-voice-text b { animation: none !important; transition: none !important; }
  .ca-voice[data-phase="speaking"] .ca-eq i { height: 14px; }
}
`
