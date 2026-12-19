import { describe, expect, it } from "vitest";
import { demuxDockerStream } from "./docker";

const frame = (stream: number, text: string) => {
  const body = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = stream;
  header.writeUInt32BE(body.length, 4);
  return new Uint8Array(Buffer.concat([header, body]));
};

async function run(chunks: Uint8Array[]): Promise<string> {
  const source = new ReadableStream<Uint8Array>({ start: (c) => { chunks.forEach((x) => c.enqueue(x)); c.close(); } });
  return await new Response(source.pipeThrough(demuxDockerStream())).text();
}

describe("demuxDockerStream", () => {
  it("strips frame headers from stdout and stderr", async () => {
    expect(await run([frame(1, "a\n"), frame(2, "b\n")])).toBe("a\nb\n");
  });
  it("copes with a frame split anywhere across chunks", async () => {
    const all = Buffer.concat([frame(1, "hello\n"), frame(2, "world\n")]);
    for (let cut = 1; cut < all.length; cut++) expect(await run([new Uint8Array(all.subarray(0, cut)), new Uint8Array(all.subarray(cut))])).toBe("hello\nworld\n");
  });
});
