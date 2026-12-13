import { describe, expect, it } from "vitest";
import { pullParams, recreateSpec, type InspectedContainer } from "./container-recreate";

const ID = "abcdef1234567890".padEnd(64, "0");

function inspected(): InspectedContainer {
  return {
    Id: ID,
    Name: "/db",
    Image: "sha256:old",
    Config: {
      Image: "postgres:17",
      Hostname: ID.slice(0, 12),
      Env: ["POSTGRES_PASSWORD=x", "PATH=/usr/local/bin:/usr/bin", "PG_VERSION=17.1"],
      Cmd: ["postgres"],
      Entrypoint: ["docker-entrypoint.sh"],
      Labels: { "com.docker.compose.project": "stack", "com.docker.compose.service": "db", "com.docker.compose.image": "sha256:old", "org.opencontainers.image.version": "17.1" },
      Healthcheck: { Test: ["CMD", "pg_isready"] },
    },
    HostConfig: {
      NetworkMode: "stack_default",
      Binds: ["/srv/db:/backup"],
      Mounts: [{ Type: "volume", Source: "stack_data", Target: "/var/lib/postgresql/data" }],
      PortBindings: { "5432/tcp": [{ HostPort: "5432" }] },
      RestartPolicy: { Name: "unless-stopped" },
    },
    Mounts: [
      { Type: "bind", Source: "/srv/db", Destination: "/backup", RW: true },
      { Type: "volume", Name: "stack_data", Destination: "/var/lib/postgresql/data", RW: true },
      { Type: "volume", Name: "3f9a", Destination: "/scratch", RW: true },
    ],
    NetworkSettings: {
      Networks: {
        stack_default: { Aliases: ["db", ID.slice(0, 12)], IPAddress: "172.18.0.2", NetworkID: "n1", DNSNames: ["db"] },
        other: { Aliases: ["database"], IPAddress: "172.19.0.4" },
      },
    },
  };
}

const oldImage = {
  Env: ["PATH=/usr/local/bin:/usr/bin", "PG_VERSION=17.1"],
  Cmd: ["postgres"],
  Entrypoint: ["docker-entrypoint.sh"],
  Labels: { "org.opencontainers.image.version": "17.1" },
};

describe("recreateSpec", () => {
  const spec = recreateSpec(inspected(), oldImage, "sha256:new");

  it("keeps the same name and the same image reference (tag)", () => {
    expect(spec.name).toBe("db");
    expect(spec.body.Image).toBe("postgres:17");
  });

  it("leaves the old image's defaults to the new image, keeps the container's own settings", () => {
    expect(spec.body.Env).toEqual(["POSTGRES_PASSWORD=x"]);
    expect(spec.body.Cmd).toBeUndefined();
    expect(spec.body.Entrypoint).toBeUndefined();
    expect(spec.body.Healthcheck).toEqual({ Test: ["CMD", "pg_isready"] });
    // Compose's labels stay (it still owns the container), with the new image id where Compose keeps it.
    expect(spec.body.Labels).toEqual({ "com.docker.compose.project": "stack", "com.docker.compose.service": "db", "com.docker.compose.image": "sha256:new" });
    expect(spec.body.Hostname).toBeUndefined();
  });

  it("keeps ports, restart policy and named volumes, and reuses anonymous volumes", () => {
    expect(spec.body.HostConfig.PortBindings).toEqual({ "5432/tcp": [{ HostPort: "5432" }] });
    expect(spec.body.HostConfig.RestartPolicy).toEqual({ Name: "unless-stopped" });
    expect(spec.body.HostConfig.Mounts).toEqual([{ Type: "volume", Source: "stack_data", Target: "/var/lib/postgresql/data" }]);
    expect(spec.body.HostConfig.Binds).toEqual(["/srv/db:/backup", "3f9a:/scratch"]);
  });

  it("points Compose's anonymous volumes (mounts without a source) at the volume they already have", () => {
    const c = inspected();
    c.HostConfig.Mounts = [...c.HostConfig.Mounts!, { Type: "volume", Target: "/anon" }];
    c.Mounts = [...c.Mounts!, { Type: "volume", Name: "9b1c", Destination: "/anon", RW: true }];
    const mounts = recreateSpec(c, oldImage, "sha256:new").body.HostConfig.Mounts as { Source?: string; Target: string }[];
    expect(mounts.find((m) => m.Target === "/anon")?.Source).toBe("9b1c");
    expect(recreateSpec(c, oldImage, "sha256:new").body.HostConfig.Binds).toEqual(["/srv/db:/backup", "3f9a:/scratch"]);
  });

  it("joins the primary network on create and the others after, without runtime addresses", () => {
    expect(spec.body.NetworkingConfig).toEqual({ EndpointsConfig: { stack_default: { Aliases: ["db"] } } });
    expect(spec.extraNetworks).toEqual([{ name: "other", endpoint: { Aliases: ["database"] } }]);
  });

  it("attaches nothing for host networking", () => {
    const host = inspected();
    host.HostConfig.NetworkMode = "host";
    expect(recreateSpec(host, oldImage, "sha256:new").body.NetworkingConfig).toBeUndefined();
  });
});

describe("pullParams", () => {
  it("pulls exactly the tag the container uses", () => {
    expect(pullParams("postgres:17")).toEqual({ fromImage: "postgres", tag: "17" });
    expect(pullParams("lscr.io/linuxserver/sonarr")).toEqual({ fromImage: "lscr.io/linuxserver/sonarr", tag: "latest" });
    expect(pullParams("localhost:5000/app:1.2")).toEqual({ fromImage: "localhost:5000/app", tag: "1.2" });
    expect(pullParams("localhost:5000/app")).toEqual({ fromImage: "localhost:5000/app", tag: "latest" });
  });
  it("refuses references pinned to a digest", () => {
    expect(pullParams("postgres@sha256:abc")).toBeNull();
  });
});
