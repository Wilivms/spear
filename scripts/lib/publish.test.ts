import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FROZEN_AT, commitAndPush, publishFeed } from "./publish.js";

const BEFORE = Date.parse("2026-12-05T12:00:00Z");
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
    expect(() => commitAndPush("deploy", log, repo, "feed.json", BEFORE)).not.toThrow();
    expect(logs.at(-1)).toMatchObject({ ok: false });
    expect(String(logs.at(-1)!.reason)).toContain("the run goes on");

    renameSync(`${remote}.away`, remote);
    commitAndPush("bids", log, repo, "feed.json", BEFORE);
    expect(logs.at(-1)).toMatchObject({ ok: true });
    expect(sh(repo, "git rev-list --count @{u}..HEAD")).toBe("0");
    expect(sh(remote, "git show HEAD:feed.json")).toBe("2");

    commitAndPush("pools", log, repo, "feed.json", BEFORE);
    expect(String(logs.at(-1)!.reason)).toContain("already on GitHub");
  });

  it("never exports, commits or pushes after the ETHGlobal deadline, even with --publish", () => {
    const dir = mkdtempSync(join(tmpdir(), "frozen-"));
    const remote = join(dir, "remote.git");
    const repo = join(dir, "repo");
    sh(dir, `git init -q --bare ${remote} && git init -q ${repo}`);
    sh(repo, `git config user.email t@t && git config user.name t && git remote add origin ${remote}`);
    writeFileSync(join(repo, "feed.json"), "1\n");
    sh(repo, "git add feed.json && git commit -qm init && git push -q -u origin HEAD");
    writeFileSync(join(repo, "feed.json"), "2\n");
    const logs: Record<string, unknown>[] = [];
    const log = (e: Record<string, unknown>) => logs.push(e);
    const head = sh(repo, "git rev-parse HEAD");

    commitAndPush("fixings", log, repo, "feed.json", Date.parse("2026-12-09T14:05:00Z"));
    publishFeed("cycle complete", log, true, FROZEN_AT);
    expect(logs.map((e) => String(e.reason))).toEqual([expect.stringContaining("repo frozen"), expect.stringContaining("repo frozen")]);
    expect(sh(repo, "git rev-parse HEAD")).toBe(head);
    expect(sh(remote, "git rev-parse HEAD")).toBe(head);
    expect(sh(repo, "git status --porcelain")).toBe("M feed.json");
    expect(FROZEN_AT).toBe(Date.parse("2026-12-06T18:00:00+01:00"));
  });
});
