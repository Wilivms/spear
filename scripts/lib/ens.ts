import {
  concat,
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseAbi,
  parseAbiParameters,
  stringToBytes,
  toHex,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";

export const ERC8004_REGISTRY = getAddress("0x8004A818BFB912233c491871b3d84c89A494BD9e");
export const MANDATE_KEY = "spear.mandate";
export const STATUS_KEY = "agent-status";
export const FLEET_LABEL = process.env.SPEAR_FLEET ?? "spear";

export const ROLE_SET_ADDRESS = 1n;
export const ROLE_SET_TEXT = 1n << 4n;
export const ROLE_SET_DATA = 1n << 24n;
export const ROLE_REGISTRAR = 1n;
export const ROLE_SET_PARENT = 1n << 8n;
export const ROLE_UNREGISTER = 1n << 12n;
export const ROLE_RENEW = 1n << 16n;
export const ROLE_SET_SUBREGISTRY = 1n << 20n;
export const ROLE_SET_RESOLVER = 1n << 24n;
export const ROLE_CAN_TRANSFER = 1n << 28n;
export const FLEET_ROOT_ROLES = ((ROLE_REGISTRAR | ROLE_SET_PARENT) << 128n) | ROLE_REGISTRAR | ROLE_SET_PARENT;
export const SUBNAME_ROLES = ROLE_UNREGISTER | ROLE_RENEW | ROLE_SET_SUBREGISTRY | ROLE_SET_RESOLVER | ROLE_CAN_TRANSFER;
export const OWNER_RESOLVER_ROLES =
  ((ROLE_SET_ADDRESS | ROLE_SET_TEXT | ROLE_SET_DATA) << 128n) | ROLE_SET_ADDRESS | ROLE_SET_TEXT | ROLE_SET_DATA;

export const registrarAbi = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function commit(bytes32 commitment)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
]);

export const registryAbi = parseAbi([
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function setParent(address parent, string label)",
  "function getParent() view returns (address parent, string label)",
  "function setResolver(uint256 anyId, address resolver)",
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function getOwner(uint256 anyId) view returns (address)",
  "function getExpiry(uint256 anyId) view returns (uint64)",
]);

export const verifiableFactoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
]);

export const resolverAbi = parseAbi([
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants, bytes[] calls)",
  "function multicall(bytes[] calls) returns (bytes[])",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function setData(bytes name, string key, bytes value)",
  "function setText(bytes name, string key, string value)",
  "function resolve(bytes name, bytes data) view returns (bytes)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
]);

export const profileAbi = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
]);

export const erc8004Abi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function tokenURI(uint256 agentId) view returns (string)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
]);

export const keyResource = (key: string) => BigInt(keccak256(toHex(key)));
export const labelId = (label: string) => BigInt(keccak256(toHex(label)));
export const fleetName = (fleet = FLEET_LABEL) => `${fleet}.eth`;
export const agentName = (label: string, fleet = FLEET_LABEL) => `${label}.${fleet}.eth`;

export function nodeOf(name: string): Hex {
  return name
    .split(".")
    .reverse()
    .reduce<Hex>((node, label) => keccak256(concat([node, keccak256(toHex(label))])), `0x${"0".repeat(64)}`);
}

export function dnsEncode(name: string): Hex {
  const parts = name.split(".").map((label) => {
    const bytes = stringToBytes(label);
    return concat([toHex(bytes.length, { size: 1 }), toHex(bytes)]);
  });
  return concat([...parts, "0x00"]);
}

export function encodeMandate(maxNotional: bigint, maxRiskClass: number, expiry: bigint): Hex {
  return encodeAbiParameters(parseAbiParameters("uint256, uint256, uint256"), [maxNotional, BigInt(maxRiskClass), expiry]);
}

export function decodeMandate(raw: Hex) {
  if ((raw.length - 2) / 2 !== 96) return undefined;
  const words = [0, 1, 2].map((i) => BigInt(`0x${raw.slice(2 + i * 64, 2 + (i + 1) * 64)}`));
  return { maxNotional: words[0], maxRiskClass: Number(words[1]), expiry: words[2] };
}

export function erc7930(chainId: number, address: Address): Hex {
  const digits = chainId.toString(16);
  const chain = `0x${digits.length % 2 ? `0${digits}` : digits}` as Hex;
  const chainBytes = (chain.length - 2) / 2;
  return concat(["0x0001", "0x0000", toHex(chainBytes, { size: 1 }), chain, "0x14", address.toLowerCase() as Hex]);
}

export function agentRegistrationKey(chainId: number, registry: Address, agentId: bigint) {
  return `agent-registration[${erc7930(chainId, registry)}][${agentId}]`;
}

export async function fleetRecords(client: PublicClient, ethRegistry: Address, label: string, fleet = FLEET_LABEL) {
  const registry = await client.readContract({ address: ethRegistry, abi: registryAbi, functionName: "getSubregistry", args: [fleet] });
  if (registry === zeroAddress) return { registry, resolver: zeroAddress as Address, owner: zeroAddress as Address };
  const [resolver, owner] = await Promise.all([
    client.readContract({ address: registry, abi: registryAbi, functionName: "getResolver", args: [label] }),
    client.readContract({ address: registry, abi: registryAbi, functionName: "getOwner", args: [labelId(label)] }),
  ]);
  return { registry, resolver, owner };
}

export const ACCOUNTS_DOMAIN = (chainId: number) => ({ name: "ENS Name Owned Accounts", version: "1", chainId }) as const;
export const CONSENT_TYPES = {
  Consent: [
    { name: "node", type: "bytes32" },
    { name: "accountChainId", type: "uint256" },
    { name: "account", type: "address" },
    { name: "expiresAt", type: "uint256" },
  ],
} as const;

export const accountsKey = (chainId: number) => `accounts[${chainId}]`;
export const accountProofKey = (chainId: number, account: Address) => `accounts[${chainId}][${account.toLowerCase()}]`;

export function encodeAccounts(accounts: Address[]): Hex {
  return concat(accounts.map((a) => encodeAbiParameters(parseAbiParameters("address"), [a])));
}

export function decodeAccounts(raw: Hex): Address[] {
  const body = raw.slice(2);
  return Array.from({ length: body.length / 64 }, (_, i) => getAddress(`0x${body.slice(i * 64 + 24, (i + 1) * 64)}`));
}

export function encodeAccountProof(expiresAt: bigint, signature: Hex): Hex {
  return encodeAbiParameters(parseAbiParameters("uint256, bytes"), [expiresAt, signature]);
}

export function consentMessage(name: string, accountChainId: number, account: Address, expiresAt: bigint) {
  return { node: nodeOf(name), accountChainId: BigInt(accountChainId), account, expiresAt };
}

export const PAYMENT_PREFERENCE_KEY = "payment-preference";
export const paymentPreference = (chainId: number, tokens: Address[]) => concat(tokens.map((token) => erc7930(chainId, token)));
