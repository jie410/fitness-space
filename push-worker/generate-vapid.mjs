import crypto from "node:crypto";

function b64u(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const jwk = privateKey.export({ format: "jwk" });
const pubRaw = Buffer.concat([Buffer.from([0x04]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
const pubB64u = b64u(pubRaw);
const privB64u = jwk.d;

console.log("=== VAPID 密钥已生成（请勿泄露私钥）===\n");
console.log("VAPID_PUBLIC_KEY=" + pubB64u);
console.log("VAPID_PRIVATE_KEY=" + privB64u);
console.log("\n在 push-worker 目录依次执行：");
console.log("  npx wrangler login");
console.log("  npx wrangler secret put VAPID_PUBLIC_KEY   # 粘贴上面的公钥");
console.log("  npx wrangler secret put VAPID_PRIVATE_KEY  # 粘贴上面的私钥");
console.log("  npx wrangler deploy");
