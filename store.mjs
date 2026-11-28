import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";
import { AppError } from "./model.mjs";

const derive = promisify(scrypt);
const scryptOptions = { N: 65536, r: 8, p: 1, maxmem: 80 * 1024 * 1024 };
const hash = data => createHash("sha256").update(data).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const day = 24 * 60 * 60 * 1000;
const stamp = () => new Date().toISOString();
const dummySalt = randomBytes(16);

export async function passwordRecord(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, 64, scryptOptions);
  return salt.toString("hex") + ":" + key.toString("hex");
}

export async function checkPassword(record, password) {
  const [salt, key] = record ? record.split(":").map(part => Buffer.from(part, "hex")) : [dummySalt, Buffer.alloc(64)];
  return timingSafeEqual(await derive(password, salt, 64, scryptOptions), key) && Boolean(record);
}

export function openStore(filename = process.env.DATABASE_PATH || "data/app.sqlite") {
  if (filename !== ":memory:") mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(filename, { timeout: 5000 });
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tokens (
      id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      label TEXT NOT NULL, created TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, digest TEXT NOT NULL,
      mime TEXT NOT NULL, content BLOB NOT NULL, UNIQUE(owner,digest)
    );
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      document TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL, document TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (
      key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE INDEX IF NOT EXISTS tokens_owner ON tokens(owner);
    CREATE INDEX IF NOT EXISTS profiles_owner ON profiles(owner, updated);
    CREATE INDEX IF NOT EXISTS projects_owner ON projects(owner, updated);
    CREATE INDEX IF NOT EXISTS limits_expiry ON rate_limits(expires);
  `);

  const query = sql => db.prepare(sql);
  const getAsset = (owner, id) => query("SELECT mime, content FROM assets WHERE id=? AND owner=?").get(id, owner);
  const profileExists = (owner, id) => query("SELECT 1 FROM profiles WHERE owner=? AND id=?").get(owner, id);
  const projectRecord = (owner, id) => query("SELECT id, revision, document, updated FROM projects WHERE id=? AND owner=?").get(id, owner);
  const fromRow = ({ document, ...row }) => ({ ...JSON.parse(document), ...row });
  function requireRow(row) {
    if (!row) throw new AppError(404, "Registro não encontrado.");
    return row;
  }
  function transaction(operation) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function verifyAssets(owner, identity, slides = []) {
    const ids = new Set([identity.avatar, ...slides.map(slide => slide.media)].filter(Boolean));
    const mime = query("SELECT mime FROM assets WHERE id=? AND owner=?");
    for (const id of ids) {
      if (!mime.get(id, owner)) throw new AppError(400, "Imagem indisponível nesta conta.");
    }
    for (const id of [identity.logoLight, identity.logoDark].filter(Boolean)) {
      if (mime.get(id, owner)?.mime !== "image/png") throw new AppError(400, "Os logos precisam ser arquivos PNG desta conta.");
    }
  }
  function verifyProject(owner, project, previousProfile = null) {
    verifyAssets(owner, project.identity, project.slides);
    if (project.profileId && project.profileId !== previousProfile && !profileExists(owner, project.profileId)) {
      throw new AppError(400, "Perfil indisponível nesta conta.");
    }
  }
  function enforceQuota(table, owner, max) {
    if (query("SELECT count(*) AS count FROM " + table + " WHERE owner=?").get(owner).count >= max) {
      throw new AppError(409, "Limite de registros da conta atingido.");
    }
  }

  return {
    close: () => db.close(),
    addUser(email, record) {
      if (query("SELECT 1 FROM users WHERE email=?").get(email)) throw new AppError(409, "Conta já existe.");
      query("INSERT INTO users VALUES(?,?,?)").run(randomUUID(), email, record);
    },
    userForLogin: email => query("SELECT id,email,password FROM users WHERE email=?").get(email),
    newSession(owner) {
      const raw = secret();
      const expires = Date.now() + 7 * day;
      query("INSERT INTO sessions VALUES(?,?,?)").run(hash(raw), owner, expires);
      return { raw, expires };
    },
    session(raw) {
      if (!raw || !/^[\w-]{43}$/.test(raw)) return undefined;
      return query("SELECT u.id,u.email FROM sessions s JOIN users u ON u.id=s.owner WHERE s.digest=? AND s.expires>?").get(hash(raw), Date.now());
    },
    endSession(raw) {
      if (raw) query("DELETE FROM sessions WHERE digest=?").run(hash(raw));
    },
    newToken(owner, label) {
      return transaction(() => {
        query("DELETE FROM tokens WHERE owner=? AND expires<=?").run(owner, Date.now());
        enforceQuota("tokens", owner, 20);
        const raw = "cx_" + secret();
        const token = { id: randomUUID(), label, created: stamp(), expires: Date.now() + 90 * day };
        query("INSERT INTO tokens VALUES(?,?,?,?,?,?)").run(token.id, hash(raw), owner, label, token.created, token.expires);
        return { ...token, token: raw };
      });
    },
    tokens: owner => query("SELECT id,label,created,expires FROM tokens WHERE owner=? AND expires>? ORDER BY created DESC").all(owner, Date.now()),
    tokenOwner(raw) {
      if (!raw || !/^cx_[\w-]{43}$/.test(raw)) return undefined;
      return query("SELECT u.id,u.email FROM tokens t JOIN users u ON u.id=t.owner WHERE t.digest=? AND t.expires>?").get(hash(raw), Date.now());
    },
    revokeToken(owner, id) {
      if (!query("DELETE FROM tokens WHERE id=? AND owner=?").run(id, owner).changes) requireRow(null);
    },
    rate(key, max, interval) {
      const now = Date.now();
      const row = query(`INSERT INTO rate_limits VALUES(?,1,?)
        ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END,
        expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
        WHERE expires<=? OR count < ? RETURNING expires`).get(key, now + interval, now, now, now, max);
      if (row) return 0;
      return Math.max(1, Math.ceil((query("SELECT expires FROM rate_limits WHERE key=?").get(key)?.expires - now) / 1000) || 1);
    },
    sweep() {
      const now = Date.now();
      for (const table of ["rate_limits", "sessions", "tokens"]) query("DELETE FROM " + table + " WHERE expires<=?").run(now);
    },
    getAsset(owner, id) { return requireRow(getAsset(owner, id)); },
    putAsset(owner, mime, bytes) {
      return transaction(() => {
        const digest = hash(bytes);
        const existing = query("SELECT id,mime FROM assets WHERE owner=? AND digest=?").get(owner, digest);
        if (existing) return existing;
        const { size, count } = query("SELECT coalesce(sum(length(content)),0) AS size,count(*) AS count FROM assets WHERE owner=?").get(owner);
        if (size + bytes.length > 100 * 1024 * 1024 || count >= 500) throw new AppError(409, "Cota de imagens da conta atingida.");
        const id = randomUUID();
        query("INSERT INTO assets VALUES(?,?,?,?,?)").run(id, owner, digest, mime, bytes);
        return { id, mime };
      });
    },
    profiles: owner => query("SELECT id,document,updated FROM profiles WHERE owner=? ORDER BY updated DESC,id").all(owner).map(fromRow),
    profile: (owner, id) => fromRow(requireRow(query("SELECT id,document,updated FROM profiles WHERE id=? AND owner=?").get(id, owner))),
    saveProfile(owner, document, id) {
      return transaction(() => {
        if (id) requireRow(profileExists(owner, id));
        else enforceQuota("profiles", owner, 100);
        verifyAssets(owner, document);
        const profileId = id || randomUUID();
        const updated = stamp();
        query(`INSERT INTO profiles VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET
          document=excluded.document,updated=excluded.updated`).run(profileId, owner, JSON.stringify(document), updated);
        return { ...document, id: profileId, updated };
      });
    },
    deleteProfile(owner, id) {
      if (!query("DELETE FROM profiles WHERE id=? AND owner=?").run(id, owner).changes) requireRow(null);
    },
    projects(owner) {
      return query(`SELECT id,revision,updated,json_extract(document,'$.title') AS title,
        json_extract(document,'$.format') AS format,json_extract(document,'$.styleId') AS styleId,
        json_array_length(document,'$.slides') AS slideCount FROM projects WHERE owner=? ORDER BY updated DESC,id`).all(owner);
    },
    project: (owner, id) => fromRow(requireRow(projectRecord(owner, id))),
    createProject(owner, document) {
      return transaction(() => {
        enforceQuota("projects", owner, 100);
        verifyProject(owner, document);
        const id = randomUUID();
        const updated = stamp();
        query("INSERT INTO projects VALUES(?,?,1,?,?)").run(id, owner, JSON.stringify(document), updated);
        return { ...document, id, revision: 1, updated };
      });
    },
    updateProject(owner, id, revision, document) {
      return transaction(() => {
        const previous = fromRow(requireRow(projectRecord(owner, id)));
        if (previous.revision !== revision) throw new AppError(409, "O projeto mudou em outra aba ou via MCP. Reabra-o antes de editar.");
        if (document.format !== previous.format) throw new AppError(400, "O formato é definido na criação.");
        verifyProject(owner, document, previous.profileId);
        const updated = stamp();
        query("UPDATE projects SET revision=?,document=?,updated=? WHERE id=? AND owner=?")
          .run(revision + 1, JSON.stringify(document), updated, id, owner);
        return { ...document, id, revision: revision + 1, updated };
      });
    },
    deleteProject(owner, id, revision) {
      if (!query("DELETE FROM projects WHERE id=? AND owner=? AND revision=?").run(id, owner, revision).changes) {
        requireRow(projectRecord(owner, id));
        throw new AppError(409, "O projeto mudou. Atualize a lista antes de excluir.");
      }
    }
  };
}
