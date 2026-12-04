import {
  concat,
  encodeAbiParameters,
  getAddress,
  keccak256,
  parseAbi,
  parseAbiParameters,
  stringToBytes,
  toHex,
  type Address,
  type Hex,
} from "viem";

export const ERC8004_REGISTRY = getAddress("0x8004A818BFB912233c491871b3d84c89A494BD9e");
export const MANDATE_KEY = "spear.mandate";

export const ROLE_SET_ADDRESS = 1n;
export const ROLE_SET_TEXT = 1n << 4n;
export const ROLE_SET_DATA = 1n << 24n;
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

const ETH_NODE: Hex = "0x93cdeb708b7545dc668eb9280176169d1c33cfd8ed6f04690a0bcc88a93fc4ae";

export const labelId = (label: string) => BigInt(keccak256(toHex(label)));
export const nodeOf = (label: string) => keccak256(concat([ETH_NODE, keccak256(toHex(label))]));

export function dnsEncode(label: string): Hex {
  const bytes = stringToBytes(label);
  return concat([toHex(bytes.length, { size: 1 }), toHex(bytes), "0x03657468", "0x00"]);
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
