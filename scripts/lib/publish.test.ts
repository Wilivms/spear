import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commitAndPush } from "./publish.js";

const sh = (cwd: string, cmd: string) => execSync(cmd, { cwd, encoding: "utf8" }).trim();

describe("commitAndPush", () => {
  it("keeps going when the push fails and pushes the pending commit next time, even if the feed did not change", () => {
    const dir = mkdtempSync(join(tmpdir(), "publish-"));
    const remote = join(dir, "remote.git");
    const repo = join(dir, "repo");
    sh(dir, `git init -q --bare ${remote} && git init -q ${repo}`);
    sh(repo, `git config user.email t@t && git config user.name t && git remote add origin ${remote}`);
    writeFileSync(join(repo, "feed.json"), "1\n");
    sh(repo, "git add feed.json && git commit -qm init && git push -q -u origin HEAD");
    const logs: Record<string, unknown>[] = [];
    const log = (e: Record<string, unknown>) => logs.push(e);

    renameSync(remote, `${remote}.away`);
    writeFileSync(join(repo, "feed.json"), "2\n");
    expect(() => commitAndPush("deploy", log, repo, "feed.json")).not.toThrow();
    expect(logs.at(-1)).toMatchObject({ ok: false });
    expect(String(logs.at(-1)!.reason)).toContain("the run goes on");

    renameSync(`${remote}.away`, remote);
    commitAndPush("bids", log, repo, "feed.json");
    expect(logs.at(-1)).toMatchObject({ ok: true });
    expect(sh(repo, "git rev-list --count @{u}..HEAD")).toBe("0");
    expect(sh(remote, "git show HEAD:feed.json")).toBe("2");

    commitAndPush("pools", log, repo, "feed.json");
    expect(String(logs.at(-1)!.reason)).toContain("already on GitHub");
  });
});
