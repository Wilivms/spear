export function Footer() {
  return (
    <footer className="footer">
      <nav className="footer-links">
        <a href="https://github.com/Wilivms/spear" target="_blank" rel="noreferrer">Source on GitHub</a>
        <a href="https://github.com/Wilivms/spear/blob/main/AI_USAGE.md" target="_blank" rel="noreferrer">How AI was used</a>
        <a href="https://github.com/Wilivms/spear/tree/main/agents/logs" target="_blank" rel="noreferrer">Raw decision logs</a>
      </nav>
      <p className="footer-note">Sepolia testnet. The underlying index is simulated and its fixings come from a trusted oracle key.</p>
      <p className="footer-wordmark" aria-hidden="true">S.P.E.A.R.</p>
    </footer>
  );
}
