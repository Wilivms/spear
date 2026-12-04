export function Marquee() {
  const words = ["Uniswap continuous clearing auction", "ENSv2", "Bloxchain", "ERC-8004", "Uniswap v4"];
  const row = (hidden: boolean) => (
    <div className="marquee-row" aria-hidden={hidden}>
      {words.map((w) => (
        <span key={w} className="marquee-word">{w}</span>
      ))}
    </div>
  );
  return (
    <section className="marquee" aria-label="Built with Uniswap CCA, ENSv2 and Bloxchain">
      <div className="marquee-track">
        {row(false)}
        {row(true)}
      </div>
    </section>
  );
}
