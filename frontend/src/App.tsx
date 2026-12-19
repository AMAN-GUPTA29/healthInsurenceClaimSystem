/**
 * App Shell — root layout with navigation and routing.
 */

import { BrowserRouter, Navigate, Route, Routes, NavLink } from 'react-router-dom'
import { Dashboard } from './pages/Dashboard'
import { ClaimSubmission } from './pages/ClaimSubmission'
import { ClaimDetail } from './pages/ClaimDetail'
import { ClaimHistory } from './pages/ClaimHistory'
import { Reports } from './pages/Reports'
import { AssistantPage } from './pages/Assistant'
import { HACKATHON_LABEL, KavachMark, KavachWordmark } from './assistant/components/Brand'
import { IconCheck, IconFile, IconGrid, IconPlus, IconSparkle } from './assistant/components/Icons'

function IconChart() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </svg>
  )
}

// ── Global CSS Variables & Reset ──────────────────────────────────────────────
const globalStyles = `
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  :root {
    --color-bg: #F5F9FC;
    --color-surface: #FFFFFF;
    --color-border: #E4EAF0;
    --color-primary: #002970;
    --color-primary-light: #0072BC;
    --color-text: #101828;
    --color-text-muted: #667085;
    --font-sans: 'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'Noto Sans Devanagari', 'Nirmala UI', sans-serif;
  }

  html, body, #root {
    height: 100%;
    background-color: var(--color-bg);
    color: var(--color-text);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
  }

  a { color: inherit; text-decoration: none; }
  code {
    font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
    font-size: 0.875em;
    background: rgba(0, 186, 242, 0.15);
    padding: 2px 6px;
    border-radius: 4px;
    color: #0072BC;
  }

  ::selection { background: #CDEFFC; color: #002970; }
  /* Console on phones / small tablets: sidebar becomes a top bar, content gets the full width */
  @media (max-width: 820px) {
    .kv-shell { flex-direction: column !important; height: auto !important; min-height: 100vh; overflow: visible !important; }
    .kv-sidebar { width: 100% !important; flex-direction: column !important; gap: 10px !important; padding: 12px 14px 10px !important;
      border-right: 0 !important; border-bottom: 1px solid #E4EAF0; position: sticky; top: 0; z-index: 10; }
    .kv-side-label, .kv-side-status, .kv-side-proto, .kv-hide-mobile-tagline .kv-tagline { display: none !important; }
    .kv-side-nav { flex-direction: row !important; gap: 6px !important; overflow-x: auto; scrollbar-width: none; margin: 0 -14px; padding: 0 14px; }
    .kv-side-nav::-webkit-scrollbar { display: none; }
    .kv-side-nav a { flex: none; }
    .kv-side-nav a > div { padding: 8px 12px !important; white-space: nowrap; font-size: 13px !important; }
    .kv-main { padding: 16px 16px 32px !important; overflow: visible !important; min-width: 0; }
    .kv-main table { display: block; overflow-x: auto; white-space: nowrap; }
  }
  /* Kavach AI brand (shared with the assistant page) */
  .kv-mark { display: block; flex: none; }
  .kv-wordmark { display: flex; flex-direction: column; line-height: 1.15; }
  .kv-name { font-size: 17px; font-weight: 750; letter-spacing: -.01em; color: #002970; }
  .kv-ai { color: #0072BC; margin-left: 3px; }
  .kv-tagline { font-size: 11.5px; color: #667085; font-weight: 500; }
  .kv-proto { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; color: #667085; line-height: 1.35; }
  .kv-proto::before { content: ''; width: 6px; height: 6px; flex: none; border-radius: 50%; background: #00BAF2; }
  main button { transition: filter .15s, transform .15s, box-shadow .15s; }
  main button:not(:disabled):active { transform: translateY(1px); }
  main table thead th { color: #667085; }
  main input:focus, main select:focus, main textarea:focus { outline: none; border-color: #00BAF2 !important; box-shadow: 0 0 0 3px rgba(0, 186, 242, .15); }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`

// ── Sidebar Nav ───────────────────────────────────────────────────────────────
function Sidebar() {
  const navStyle = {
    display: 'flex' as const,
    flexDirection: 'column' as const,
    gap: '4px',
  }

  const linkStyle = (isActive: boolean) => ({
    display: 'flex' as const,
    alignItems: 'center' as const,
    gap: '10px',
    padding: '10px 14px',
    borderRadius: '10px',
    fontSize: '14px',
    fontWeight: (isActive ? 600 : 500) as 500 | 600,
    color: isActive ? '#002970' : '#667085',
    background: isActive ? '#E8F8FF' : 'transparent',
    border: `1px solid ${isActive ? '#CDEFFC' : 'transparent'}`,
    transition: 'all 0.2s',
    cursor: 'pointer' as const,
  })

  return (
    <aside className="kv-sidebar" style={{
      width: '220px',
      flexShrink: 0,
      borderRight: '1px solid #E4EAF0',
      background: '#FFFFFF',
      padding: '22px 14px',
      display: 'flex',
      flexDirection: 'column' as const,
      gap: '32px',
      position: 'relative' as const,
      zIndex: 1,
    }}>
      {/* Logo */}
      <div style={{ padding: '0 6px', display: 'flex', alignItems: 'center', gap: '10px' }}>
        <KavachMark size={34} />
        <span className="kv-sidebar-brand kv-hide-mobile-tagline">
          <KavachWordmark tagline="Claims console" />
        </span>
      </div>

      {/* Navigation */}
      <nav className="kv-side-nav" style={navStyle}>
        <div className="kv-side-label" style={{ fontSize: '11px', color: '#8A94A6', fontWeight: 600, letterSpacing: '0.08em', padding: '0 4px', marginBottom: '4px', textTransform: 'uppercase' as const }}>
          Navigation
        </div>
        <NavLink to="/" end>
          {({ isActive }) => (
            <div style={linkStyle(isActive)}>
              <IconGrid size={18} /> Dashboard
            </div>
          )}
        </NavLink>
        <NavLink to="/claims/new">
          {({ isActive }) => (
            <div style={linkStyle(isActive)}>
              <IconPlus size={18} /> Submit Claim
            </div>
          )}
        </NavLink>
        <NavLink to="/claims" end>
          {({ isActive }) => (
            <div style={linkStyle(isActive)}>
              <IconFile name="history.pdf" size={18} /> Claim History
            </div>
          )}
        </NavLink>
        <NavLink to="/reports">
          {({ isActive }) => (
            <div style={linkStyle(isActive)}>
              <IconChart /> Evaluation Report
            </div>
          )}
        </NavLink>
        <NavLink to="/assistant">
          {({ isActive }) => (
            <div style={linkStyle(isActive)}>
              <IconSparkle size={18} /> Kavach AI Assistant
            </div>
          )}
        </NavLink>
      </nav>

      {/* System status */}
      <div className="kv-side-status" style={{
        marginTop: 'auto',
        background: 'rgba(34,197,94,0.08)',
        border: '1px solid rgba(34,197,94,0.2)',
        borderRadius: '10px',
        padding: '12px',
        fontSize: '12px',
        color: '#667085',
      }}>
        <div style={{ color: '#129E69', fontWeight: 600, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}><IconCheck size={14} /> Full Pipeline Active</div>
        Claim Validation → Explanation, all 10 stages live
      </div>
      <div className="kv-proto kv-side-proto" style={{ padding: '0 6px', fontSize: '11px' }}>{HACKATHON_LABEL}</div>
    </aside>
  )
}

// ── Console shell (sidebar + existing pages, unchanged) ───────────────────────

function ConsoleShell() {
  return (
    <div className="kv-shell" style={{
      display: 'flex',
      height: '100vh',
      overflow: 'hidden',
      position: 'relative' as const,
      zIndex: 1,
    }}>
      <Sidebar />
      <main className="kv-main" style={{
        flex: 1,
        overflowY: 'auto' as const,
        padding: '32px 40px',
      }}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/claims" element={<ClaimHistory />} />
          <Route path="/claims/new" element={<ClaimSubmission />} />
          <Route path="/claims/:claimId" element={<ClaimDetail />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  )
}

// ── App ───────────────────────────────────────────────────────────────────────

export default function App() {
  return (
    <>
      <style>{globalStyles}</style>
      <BrowserRouter>
        <Routes>
          {/* The conversational assistant is a full-screen page outside the console shell. */}
          <Route path="/assistant" element={<AssistantPage key="guided" />} />
          <Route path="/assistant/ai" element={<AssistantPage key="ai" mode="ai" />} />
          <Route path="*" element={<ConsoleShell />} />
        </Routes>
      </BrowserRouter>
    </>
  )
}
