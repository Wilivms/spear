import { locateFleet, statusLogs, currentStatus, FLEET } from "./lib/fleet";
import { client } from "./lib/chain";
async function main() {
  const head = await client.getBlockNumber();
  for (const { name, resolver } of await locateFleet(FLEET)) {
    console.log(name, resolver);
    if (!resolver) continue;
    console.log("  current:", (await currentStatus(resolver, name)).slice(0, 120));
    const logs = await statusLogs(resolver, head - 40000n, head);
    console.log("  logs:", logs.length, logs.at(-1)?.kind, logs.at(-1)?.block);
  }
}
main();
