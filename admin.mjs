import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { loginInput, validated } from "./model.mjs";
import { openStore, passwordRecord } from "./store.mjs";

async function promptPassword() {
  if (!process.stdin.isTTY) {
    const input = createInterface({ input: process.stdin });
    try {
      for await (const line of input) return line;
      return "";
    } finally {
      input.close();
    }
  }
  const muted = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
  const input = createInterface({ input: process.stdin, output: muted, terminal: true });
  process.stderr.write("Senha (mínimo de 12 caracteres): ");
  try {
    return await input.question("");
  } finally {
    input.close();
    process.stderr.write("\n");
  }
}

try {
  if (!process.argv[2]) throw new Error("Uso: npm run user:add -- pessoa@exemplo.com");
  const password = await promptPassword();
  const { email } = validated(loginInput, { email: process.argv[2], password });
  if (password.length < 12) throw new Error("Use uma senha de pelo menos 12 caracteres.");
  const record = await passwordRecord(password);
  const store = openStore();
  try {
    store.addUser(email, record);
    console.log("Conta criada para " + email);
  } finally {
    store.close();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
