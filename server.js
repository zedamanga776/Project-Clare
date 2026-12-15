require("dotenv").config();

const express = require("express");
const cors = require("cors");
const {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder
} = require("discord.js");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.CLARE_ADMIN_KEY;

app.use(cors({ origin: process.env.ALLOWED_ORIGIN || "*" }));
app.use(express.json({ limit: "1mb" }));

const bots = new Map();

function requireAdmin(req, res, next) {
  if (!ADMIN_KEY) {
    return res.status(503).json({
      error: "Backend sem CLARE_ADMIN_KEY configurada no ambiente."
    });
  }

  const supplied = req.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (supplied !== ADMIN_KEY) {
    return res.status(401).json({ error: "Chave de acesso inválida." });
  }
  next();
}

app.get("/", (_req, res) => {
  res.json({
    name: "Project Clare API",
    status: "online",
    endpoints: ["/health", "/api/bots"]
  });
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "project-clare-backend" });
});

app.use("/api", requireAdmin);

app.get("/api/bots", (_req, res) => {
  res.json({
    bots: [...bots.entries()].map(([id, entry]) => ({
      id,
      username: entry.client.user?.tag || null,
      status: entry.client.isReady() ? "online" : "connecting"
    }))
  });
});

app.post("/api/bots/connect", async (req, res) => {
  const token = String(req.body?.token || "").trim();
  if (!token) return res.status(400).json({ error: "Informe o token do bot." });

  let client;
  try {
    client = new Client({ intents: [GatewayIntentBits.Guilds] });
    await client.login(token);

    const waitUntilReady = new Promise((resolve, reject) => {
      if (client.isReady()) return resolve();
      const timer = setTimeout(() => reject(new Error("Tempo esgotado ao conectar.")), 20000);
      client.once("ready", () => { clearTimeout(timer); resolve(); });
      client.once("error", (err) => { clearTimeout(timer); reject(err); });
    });
    await waitUntilReady;

    const id = client.user.id;
    if (bots.has(id)) {
      await client.destroy();
      return res.status(409).json({ error: "Esse bot já está conectado neste servidor." });
    }

    bots.set(id, { client });
    return res.status(200).json({
      ok: true,
      bot: { id, username: client.user.tag, status: "online" }
    });
  } catch (error) {
    if (client) client.destroy();
    return res.status(400).json({
      error: "Não foi possível conectar. Confira o token e as permissões do bot."
    });
  }
});

app.post("/api/bots/:id/disconnect", async (req, res) => {
  const entry = bots.get(req.params.id);
  if (!entry) return res.status(404).json({ error: "Bot não encontrado ou já desconectado." });

  await entry.client.destroy();
  bots.delete(req.params.id);
  res.json({ ok: true, status: "disconnected" });
});

app.post("/api/bots/:id/commands/register", async (req, res) => {
  const entry = bots.get(req.params.id);
  if (!entry) return res.status(404).json({ error: "Bot não está conectado." });

  const commands = [
    new SlashCommandBuilder()
      .setName("ping")
      .setDescription("Verifica se o bot está respondendo.")
      .toJSON()
  ];

  try {
    const rest = new REST({ version: "10" }).setToken(entry.client.token);
    await rest.put(Routes.applicationCommands(req.params.id), { body: commands });
    res.json({ ok: true, registered: ["ping"] });
  } catch (_error) {
    res.status(502).json({ error: "Não foi possível registrar os comandos no Discord." });
  }
});

app.use((err, _req, res, _next) => {
  console.error("Erro interno:", err.message);
  res.status(500).json({ error: "Erro interno do servidor." });
});

app.listen(PORT, () => {
  console.log(`Project Clare API ouvindo na porta ${PORT}`);
});
