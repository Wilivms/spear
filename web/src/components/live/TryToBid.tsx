"use client";

import { useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { etherscan, short } from "@/lib/feed";
import {
  approveAuction,
  approvePermit2,
  bidArgs,
  connect,
  mintUsdc,
  readAuctionView,
  sendBid,
  simulateBid,
  usdcState,
  type AuctionView,
  type Explained,
  type LiveTarget,
  type Wallet,
} from "@/lib/live";

type Step = { label: string; hash?: Hex; status?: string };

export function TryToBid({ target }: { target: LiveTarget }) {
  const [account, setAccount] = useState<Address>();
  const [wallet, setWallet] = useState<Wallet>();
  const [view, setView] = useState<AuctionView>();
  const [funds, setFunds] = useState<Awaited<ReturnType<typeof usdcState>>>();
  const [price, setPrice] = useState("");
  const [amount, setAmount] = useState("100");
  const [label, setLabel] = useState("alpha");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [simulation, setSimulation] = useState<{ ok: boolean; why?: Explained }>();
  const [sent, setSent] = useState<{ hash: Hex; status: string }>();

  useEffect(() => {
    readAuctionView(target.auction).then((v) => {
      setView(v);
      setPrice((Math.max(v.clearing, v.floor) + 1).toFixed(2));
    }).catch(() => undefined);
    setSimulation(undefined);
    setSent(undefined);
  }, [target]);

  const refreshFunds = async (who = account) => {
    if (!who) return;
    try {
      setFunds(await usdcState(who, target.auction));
    } catch (e: any) {
      setError(`could not read your balances on Sepolia: ${e?.shortMessage ?? e?.message ?? String(e)}`);
    }
  };

  useEffect(() => {
    refreshFunds();
  }, [account, target]);

  const run = async (label: string, action: () => Promise<{ hash: Hex; status: string }>) => {
    setBusy(true);
    setError("");
    try {
      const result = await action();
      setSteps((prev) => [...prev, { label, hash: result.hash, status: result.status }]);
      await refreshFunds();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  const onConnect = async () => {
    setError("");
    try {
      const connected = await connect();
      setAccount(connected.account);
      setWallet(connected.wallet);
      await refreshFunds(connected.account);
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? String(e));
    }
  };

  const amountMicro = BigInt(Math.round(Number(amount || 0) * 1e6));
  const needsUsdc = funds !== undefined && funds.balance < amountMicro;
  const needsPermit2 = funds !== undefined && funds.erc20Allowance < amountMicro;
  const needsAuction = funds !== undefined && (!funds.permitLive || funds.permitAmount < amountMicro);

  const onSimulate = async () => {
    if (!account || !view) return;
    setBusy(true);
    setSent(undefined);
    const fresh = await readAuctionView(target.auction).catch(() => view);
    setView(fresh);
    setSimulation(await simulateBid(account, target.auction, bidArgs(account, fresh, Number(price), Number(amount), label)));
    setBusy(false);
  };

  const onSend = async () => {
    if (!wallet || !account || !view) return;
    setBusy(true);
    setError("");
    try {
      setSent(await sendBid(wallet, target.auction, bidArgs(account, view, Number(price), Number(amount), label)));
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="live-block">
      <h2 className="live-heading">1 · Try to bid on {target.name}</h2>
      {view && view.block >= view.endBlock ? (
        <p className="live-closed">
          This auction closed at block {view.endBlock.toString()}: no bid can be placed any more, by anyone. Everything else on this page and the{" "}
          <a href="/">full cycle on the home page</a> still read from Sepolia.
        </p>
      ) : !account ? (
        <button className="live-button" onClick={onConnect}>
          Connect wallet
        </button>
      ) : (
        <div className="live-grid">
          <dl className="live-facts">
            <div>
              <dt>Wallet</dt>
              <dd>
                <a href={etherscan("address", account)} target="_blank" rel="noreferrer">{short(account)}</a>
              </dd>
            </div>
            <div>
              <dt>Test USDC</dt>
              <dd className="doto">{funds ? (Number(funds.balance) / 1e6).toLocaleString("en-US") : "–"}</dd>
            </div>
            <div>
              <dt>Permit2 → auction</dt>
              <dd>{funds ? (needsAuction ? "not approved" : "approved") : "–"}</dd>
            </div>
          </dl>

          <ol className="live-steps">
            <li className={!funds || needsUsdc ? "" : "is-done"}>
              <button className="live-button" disabled={busy || !needsUsdc || !wallet} onClick={() => run("mint test USDC", () => mintUsdc(wallet!, account, amountMicro * 10n))}>
                Mint {Number(amount) * 10} test USDC
              </button>
            </li>
            <li className={!funds || needsPermit2 ? "" : "is-done"}>
              <button className="live-button" disabled={busy || !needsPermit2 || !wallet} onClick={() => run("approve Permit2", () => approvePermit2(wallet!))}>
                Approve Permit2
              </button>
            </li>
            <li className={!funds || needsAuction ? "" : "is-done"}>
              <button className="live-button" disabled={busy || !needsAuction || !wallet} onClick={() => run("allow the auction in Permit2", () => approveAuction(wallet!, target.auction))}>
                Allow the auction in Permit2
              </button>
            </li>
          </ol>

          <div className="live-form">
            <label>
              <span>Max price, USDC per note</span>
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
            </label>
            <label>
              <span>Amount, USDC</span>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
            </label>
            <label>
              <span>ENS name you claim</span>
              <span className="live-suffix">
                <input value={label} onChange={(e) => setLabel(e.target.value)} />
                <em>.{view?.fleet || "spear"}.eth</em>
              </span>
            </label>
            <button className="live-button is-primary" disabled={busy || !view} onClick={onSimulate}>
              Simulate the bid
            </button>
          </div>

          {simulation && (
            <div className={`live-verdict ${simulation.ok ? "is-ok" : "is-rejected"}`}>
              {simulation.ok ? (
                <p>The simulation passes. Send it to place the bid.</p>
              ) : (
                <>
                  <p className="live-verdict-title">{simulation.why?.fromHook ? "Refused by the validation hook" : "Refused by the auction"}</p>
                  <p className="live-verdict-plain">{simulation.why?.plain}</p>
                  <p className="live-verdict-code">
                    {simulation.why?.name}
                    {simulation.why?.args?.length ? `(${simulation.why.args.map(String).join(", ")})` : ""}
                  </p>
                </>
              )}
              {!sent && (
                <button className="live-button" disabled={busy} onClick={onSend}>
                  {simulation.ok ? "Send the bid" : "Send it anyway, to see the revert onchain"}
                </button>
              )}
              {sent && (
                <p>
                  Transaction {sent.status === "success" ? "accepted" : "reverted onchain"}:{" "}
                  <a href={etherscan("tx", sent.hash)} target="_blank" rel="noreferrer">
                    {short(sent.hash)} on Etherscan
                  </a>
                </p>
              )}
            </div>
          )}

          {steps.length > 0 && (
            <ul className="live-log">
              {steps.map((s) => (
                <li key={s.hash}>
                  {s.label}: {s.status}{" "}
                  {s.hash && (
                    <a href={etherscan("tx", s.hash)} target="_blank" rel="noreferrer">
                      {short(s.hash)}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {error && <p className="product-status is-error">{error}</p>}
    </section>
  );
}
