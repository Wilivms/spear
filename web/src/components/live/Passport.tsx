"use client";

import { useEffect, useState } from "react";
import { getAddress, type Address } from "viem";
import { etherscan, short, type Feed } from "@/lib/feed";
import { client } from "@/lib/chain";
import {
  bloxInfo,
  decodeAccounts,
  decodeErc7930List,
  decodeMandate,
  erc8004Owner,
  locate,
  readAddr,
  readData,
  readText,
  targets,
  validatedBids,
} from "@/lib/live";

type PassportData = {
  name: string;
  owner: Address;
  resolver: Address;
  account: Address;
  isClone: boolean;
  bloxOwner: Address;
  mandate?: ReturnType<typeof decodeMandate>;
  status: string;
  signs: string[];
  payment: ReturnType<typeof decodeErc7930List>;
  accounts: Address[];
  cardUrl: string;
  mcpUrl: string;
  card?: any;
  erc8004?: { id: string; owner: Address };
  auctions: { name: string; amount: number; tx: string }[];
};

async function loadPassport(name: string, feed: Feed): Promise<PassportData> {
  const where = await locate(name);
  if (!where) throw new Error(`${name} has no resolver in ENSv2 on Sepolia`);
  const { resolver, owner } = where;
  const [account, mandateRaw, status, paymentRaw, accountsRaw, cardUrl, mcpUrl, context] = await Promise.all([
    readAddr(resolver, name),
    readData(resolver, name, "spear.mandate"),
    readText(resolver, name, "agent-status"),
    readData(resolver, name, "payment-preference"),
    readData(resolver, name, "accounts[11155111]"),
    readText(resolver, name, "agent-endpoint[a2a]"),
    readText(resolver, name, "agent-endpoint[mcp]"),
    readText(resolver, name, "agent-context"),
  ]);
  const blox = await bloxInfo(account);
  const card = cardUrl ? await fetch(cardUrl).then((r) => (r.ok ? r.json() : undefined)).catch(() => undefined) : undefined;
  const erc8004Ref: string | undefined = card?.ens?.erc8004;
  const erc8004Id = erc8004Ref?.split("#")[1];
  const erc8004 = erc8004Id ? { id: erc8004Id, owner: await erc8004Owner(BigInt(erc8004Id)) } : undefined;
  const head = await client.getBlockNumber();
  const found = await Promise.all(
    targets(feed).map(async (t) => {
      if (t.startBlock > head) return [];
      const bids = await validatedBids(t.hook, "", t.startBlock, t.endBlock < head ? t.endBlock : head, account).catch(() => []);
      return bids.map((b) => ({ name: t.name, amount: b.amount, tx: b.tx }));
    }),
  );
  const auctions: PassportData["auctions"] = found.flat();
  return {
    name,
    owner,
    resolver,
    account,
    isClone: blox.isClone,
    bloxOwner: blox.owner,
    mandate: decodeMandate(mandateRaw),
    status,
    signs: context.split("\n").filter((l) => /^- (Calls the agent key|Token approvals)/.test(l)).map((l) => l.slice(2)),
    payment: paymentRaw.length > 2 ? decodeErc7930List(paymentRaw) : [],
    accounts: accountsRaw.length > 2 ? decodeAccounts(accountsRaw) : [],
    cardUrl,
    mcpUrl,
    card,
    erc8004,
    auctions,
  };
}

export function Passport({ feed }: { feed: Feed }) {
  const fleet = Object.values(feed.agents).map((a) => a.ens).filter(Boolean);
  const [name, setName] = useState(fleet[0] ?? "");
  const [data, setData] = useState<PassportData>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const lookup = async (value = name) => {
    setBusy(true);
    setError("");
    try {
      setData(await loadPassport(value.trim().toLowerCase(), feed));
    } catch (e: any) {
      setData(undefined);
      setError(e?.shortMessage || e?.message || "could not read this name on Sepolia, try again");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("agent");
    const initial = fromUrl ? fleet.find((n) => n.startsWith(`${fromUrl}.`)) ?? fromUrl : fleet[0];
    if (initial) {
      setName(initial);
      lookup(initial);
    }
  }, []);

  const same = (a?: Address, b?: Address) => Boolean(a && b && getAddress(a) === getAddress(b));

  return (
    <section className="live-block">
      <h2 className="live-heading">4 · Agent passport</h2>
      <form
        className="live-form is-inline"
        onSubmit={(e) => {
          e.preventDefault();
          lookup();
        }}
      >
        <label>
          <span>ENS name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} list="fleet" />
          <datalist id="fleet">
            {fleet.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </label>
        <button className="live-button is-primary" disabled={busy}>
          {busy ? "Reading ENS…" : "Read passport"}
        </button>
      </form>
      {error && <p className="product-status is-error">{error}</p>}
      {data && (
        <dl className="live-passport">
          <div>
            <dt>Name owner (principal)</dt>
            <dd>
              <a href={etherscan("address", data.owner)} target="_blank" rel="noreferrer">{short(data.owner)}</a>
            </dd>
          </div>
          <div>
            <dt>Bloxchain account (addr record)</dt>
            <dd>
              <a href={etherscan("address", data.account)} target="_blank" rel="noreferrer">{short(data.account)}</a>
              <span className={data.isClone ? "live-ok" : "live-bad"}>{data.isClone ? " · official Bloxchain clone" : " · not a Bloxchain clone"}</span>
              <span className={same(data.bloxOwner, data.owner) ? "live-ok" : "live-bad"}>{same(data.bloxOwner, data.owner) ? " · same owner as the name" : " · different owner"}</span>
            </dd>
          </div>
          <div>
            <dt>Mandate (spear.mandate)</dt>
            <dd>
              {data.mandate
                ? `${data.mandate.maxNotionalUsdc.toLocaleString("en-US")} USDC per product · risk class ≤ ${data.mandate.maxRiskClass} · until ${new Date(data.mandate.expiry * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC`
                : "none"}
            </dd>
          </div>
          <div>
            <dt>Last status (agent-status)</dt>
            <dd className="live-status">{data.status || "none yet"}</dd>
          </div>
          <div>
            <dt>What the agent key may sign (agent-context)</dt>
            <dd>{data.signs.length ? data.signs.map((l) => <span key={l} style={{ display: "block" }}>{l}</span>) : "none"}</dd>
          </div>
          <div>
            <dt>Payment preference (ENSIP-31)</dt>
            <dd>{data.payment.length ? data.payment.map((p) => `${p.address === "native" ? "native" : short(p.address)} on chain ${p.chainId}`).join(", ") : "none"}</dd>
          </div>
          <div>
            <dt>Owned accounts (ENSIP-28)</dt>
            <dd>{data.accounts.length ? data.accounts.map((a) => short(a)).join(", ") : "none"}</dd>
          </div>
          <div>
            <dt>ERC-8004 identity</dt>
            <dd>
              {data.erc8004 ? (
                <>
                  agent #{data.erc8004.id}
                  <span className={same(data.erc8004.owner, data.owner) ? "live-ok" : "live-bad"}>{same(data.erc8004.owner, data.owner) ? " · owned by the principal" : " · other owner"}</span>
                </>
              ) : (
                "none"
              )}
            </dd>
          </div>
          <div>
            <dt>A2A card (agent-endpoint[a2a])</dt>
            <dd>
              {data.cardUrl ? (
                <a href={data.cardUrl} target="_blank" rel="noreferrer">
                  {data.card?.name ?? data.cardUrl}
                </a>
              ) : (
                "none"
              )}
            </dd>
          </div>
          <div>
            <dt>MCP server (agent-endpoint[mcp])</dt>
            <dd>{data.mcpUrl ? <code className="live-code">{data.mcpUrl}</code> : "none"}</dd>
          </div>
          <div>
            <dt>Past auctions</dt>
            <dd>
              {data.auctions.length
                ? data.auctions.map((a) => (
                    <span key={a.tx} className="live-chip">
                      <a href={etherscan("tx", a.tx)} target="_blank" rel="noreferrer">
                        {a.name}: {a.amount.toLocaleString("en-US")} USDC
                      </a>
                    </span>
                  ))
                : "no validated bid"}
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
