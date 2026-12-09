const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");

function createDocumentStorage(options) {
  options = options || {};
  const directory = path.resolve(options.directory || process.env.UPLOAD_DIR || path.join(__dirname, "uploads"));
  const r2 = options.r2Config === undefined ? {
    accountId: process.env.R2_ACCOUNT_ID || "",
    accessKeyId: process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || "",
    bucket: process.env.R2_BUCKET || ""
  } : options.r2Config;
  const hasR2Values = r2 && Object.values(r2).some(Boolean);
  const hasCompleteR2Config = r2 && r2.accountId && r2.accessKeyId && r2.secretAccessKey && r2.bucket;
  if (hasR2Values && !hasCompleteR2Config) throw new Error("Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET together.");

  const client = options.client || (hasCompleteR2Config ? new S3Client({
    region: "auto",
    endpoint: "https://" + r2.accountId + ".r2.cloudflarestorage.com",
    credentials: { accessKeyId: r2.accessKeyId, secretAccessKey: r2.secretAccessKey }
  }) : null);
  const production = options.production === undefined ? process.env.NODE_ENV === "production" : options.production;
  if (production && !client && !options.directory && !process.env.UPLOAD_DIR) {
    throw new Error("Production requires private R2 storage or an explicitly configured persistent UPLOAD_DIR.");
  }
  if (!client) fs.mkdirSync(directory, { recursive: true });

  function checkKey(key) {
    if (typeof key !== "string" || !/^[a-f0-9]{32}$/.test(key)) throw new Error("Invalid document storage key.");
    return key;
  }

  return {
    async save(buffer, contentType) {
      const key = crypto.randomBytes(16).toString("hex");
      if (client) {
        await client.send(new PutObjectCommand({ Bucket: r2.bucket, Key: key, Body: buffer, ContentType: contentType }));
      } else {
        await fsp.writeFile(path.join(directory, key), buffer, { flag: "wx", mode: 0o600 });
      }
      return key;
    },
    async read(key) {
      key = checkKey(key);
      if (client) {
        try {
          const result = await client.send(new GetObjectCommand({ Bucket: r2.bucket, Key: key }));
          if (!result.Body) return null;
          const chunks = [];
          for await (const chunk of result.Body) chunks.push(Buffer.from(chunk));
          return Buffer.concat(chunks);
        } catch (error) {
          if (error.name === "NoSuchKey" || error.name === "NotFound" || error.$metadata?.httpStatusCode === 404) return null;
          throw error;
        }
      }
      try {
        return await fsp.readFile(path.join(directory, key));
      } catch (error) {
        if (error.code === "ENOENT") return null;
        throw error;
      }
    },
    async remove(key) {
      key = checkKey(key);
      if (client) {
        await client.send(new DeleteObjectCommand({ Bucket: r2.bucket, Key: key }));
        return;
      }
      try {
        await fsp.unlink(path.join(directory, key));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  };
}

module.exports = createDocumentStorage;
