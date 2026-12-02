import { describe, expect, it } from "vitest";
import { allowedDockerPath } from "./docker-allowlist";

describe("allowedDockerPath", () => {
  it.each([
    ["GET", "/containers/json?all=true"],
    ["GET", "/containers/abc123/json"],
    ["GET", "/containers/my-app_1.web/stats?stream=false&one-shot=true"],
    ["GET", "/containers/abc123/logs?tail=100&follow=true"],
    ["GET", "/v1.45/containers/json"],
    ["GET", `/images/sha256:${"a".repeat(64)}/json`],
    ["GET", `/v1.45/images/sha256:${"0".repeat(64)}/json`],
  ])("allows reading: %s %s", (method, url) => {
    expect(allowedDockerPath(method, url)).toBe(url);
  });

  it("allows start, stop and restart, dropping the query string", () => {
    expect(allowedDockerPath("POST", "/containers/abc/restart")).toBe("/containers/abc/restart");
    expect(allowedDockerPath("POST", "/containers/abc/stop?signal=SIGKILL")).toBe("/containers/abc/stop");
    expect(allowedDockerPath("POST", "/v1.45/containers/abc/start")).toBe("/v1.45/containers/abc/start");
  });

  it.each([
    ["POST", "/containers/create"],
    ["DELETE", "/containers/abc"],
    ["POST", "/containers/abc/exec"],
    ["POST", "/containers/abc/kill"],
    ["POST", "/containers/abc/update"],
    ["POST", "/containers/abc/rename?name=x"],
    ["PUT", "/containers/abc/archive?path=/"],
    ["GET", "/containers/abc/archive?path=/etc/shadow"],
    ["GET", "/containers/abc/export"],
    ["GET", "/containers/abc/attach/ws"],
    ["POST", "/exec/abc/start"],
    ["GET", "/images/json"],
    ["POST", "/images/create?fromImage=evil"],
    ["GET", "/volumes"],
    ["GET", "/info"],
    ["POST", "/containers/json"],
    ["GET", "/containers/abc/json/../../../images/json"],
    ["GET", "/containers/%2e%2e/images/json"],
    ["POST", "/containers/abc%2Fexec/start"],
    ["GET", "containers/json"],
    ["GET", "/containers//json"],
    // Images only by full id, only inspected: no names, no history, no pulls or deletes.
    ["GET", "/images/postgres/json"],
    ["GET", "/images/sha256:abc/json"],
    ["GET", `/images/sha256:${"a".repeat(64)}/history`],
    ["DELETE", `/images/sha256:${"a".repeat(64)}`],
    ["POST", `/images/sha256:${"a".repeat(64)}/tag?repo=x`],
    ["GET", `/images/sha256:${"A".repeat(64)}/json`],
  ])("refuses: %s %s", (method, url) => {
    expect(allowedDockerPath(method, url)).toBeNull();
  });
});

describe("read-only mode", () => {
  it("still allows reads", () => {
    expect(allowedDockerPath("GET", "/containers/json", { readOnly: true })).toBe("/containers/json");
  });
  it("refuses start, stop and restart", () => {
    for (const action of ["start", "stop", "restart"]) {
      expect(allowedDockerPath("POST", `/containers/jellyfin/${action}`, { readOnly: true })).toBeNull();
    }
  });
});

