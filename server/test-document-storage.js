const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { Readable } = require("node:stream");
const { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const createDocumentStorage = require("./document-storage");

async function run() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "schoolgate-docs-"));
  const contents = Buffer.from("%PDF-test");
  try {
    const local = createDocumentStorage({ directory, r2Config: null, production: false });
    const localKey = await local.save(contents, "application/pdf");
    assert.match(localKey, /^[a-f0-9]{32}$/);
    assert.deepEqual(await local.read(localKey), contents);
    await local.remove(localKey);
    assert.equal(await local.read(localKey), null);
    await assert.rejects(local.read("../outside"), /Invalid document storage key/);

    const calls = [];
    const client = {
      async send(command) {
        calls.push(command);
        if (command instanceof GetObjectCommand) return { Body: Readable.from([contents]) };
        return {};
      }
    };
    const remote = createDocumentStorage({
      r2Config: { accountId: "account", accessKeyId: "key", secretAccessKey: "secret", bucket: "private-docs" },
      client,
      production: true
    });
    const remoteKey = await remote.save(contents, "application/pdf");
    assert.deepEqual(await remote.read(remoteKey), contents);
    await remote.remove(remoteKey);
    assert(calls[0] instanceof PutObjectCommand);
    assert.equal(calls[0].input.Bucket, "private-docs");
    assert(calls[1] instanceof GetObjectCommand);
    assert(calls[2] instanceof DeleteObjectCommand);
    assert.throws(() => createDocumentStorage({ r2Config: null, production: true }), /requires private R2 storage/);
    console.log("Document storage tests passed");
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
