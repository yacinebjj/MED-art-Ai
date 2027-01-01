import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { assertPublicUrl, ImportError, isPublicAddress, publicWeb } from "@/lib/public-page";

test("only addresses of the public web pass, whatever their writing", () => {
  for (const address of ["8.8.8.8", "193.194.64.1", "41.111.0.1", "192.0.78.24", "172.15.0.1", "172.32.0.1", "100.63.0.1", "100.128.0.1", "198.20.0.1", "2a00:1450:4007:80c::200e", "2606:4700::6810:84e5"])
    assert.equal(isPublicAddress(address), true, address);
  for (const address of [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "127.255.255.254", "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.0.0.1", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "198.51.100.1", "203.0.113.1", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::7f00:1", "64:ff9b::7f00:1", "64:ff9b:1::a00:1", "100::1", "2001::1", "2001:db8::1", "2002:7f00:1::", "3fff::1", "fc00::1", "fd00:ec2::254", "fe80::1", "fec0::1", "ff02::1",
    "", "localhost", "8.8.8", "999.1.1.1",
  ])
    assert.equal(isPublicAddress(address), false, address);
});

test("a link to a private address is refused, in every writing a browser understands", async () => {
  const refused = (error: unknown) => error instanceof ImportError && error.status === 400;
  for (const link of [
    "http://127.0.0.1/", "http://127.1/", "http://2130706433/", "http://0x7f.0.0.1/", "http://017700000001/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[::ffff:7f00:1]/", "http://[64:ff9b::127.0.0.1]/", "http://[2002:7f00:1::]/",
    "http://169.254.169.254/latest/meta-data/", "http://localhost/", "http://localhost./", "http://LOCALHOST/", "http://printer.local/", "http://db.internal/",
    "http://8.8.8.8:22/", "http://8.8.8.8:5432/", "ftp://8.8.8.8/", "file:///etc/passwd", "http://user:pass@8.8.8.8/", "pas un lien",
  ])
    await assert.rejects(assertPublicUrl(link), refused, link);
  for (const link of ["http://8.8.8.8/cours", "https://8.8.8.8:8443/cours", "http://[2606:4700::6810:84e5]/"]) assert.equal((await assertPublicUrl(link)).href, link);
});

test("the connection itself refuses a name that answers with a private address", async () => {
  let reached = 0;
  const server = createServer((_request, response) => {
    reached += 1;
    response.end("private");
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const { port } = server.address() as { port: number };
  const web = publicWeb();
  try {
    // « localhost » stands for a public name that now answers 127.0.0.1: the check before the request is skipped on purpose.
    await assert.rejects(fetch(`http://localhost:${port}/`, { dispatcher: web } as unknown as RequestInit), (error: Error) => error.cause instanceof ImportError);
    assert.equal(reached, 0);
    assert.equal(await (await fetch(`http://localhost:${port}/`)).text(), "private");
  } finally {
    await web.destroy();
    server.close();
    server.closeAllConnections();
  }
});
