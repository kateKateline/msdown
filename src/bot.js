const fs = require("fs");
const path = require("path");
const qrcode = require("qrcode-terminal");
const P = require("pino");
const {
  default: makeWaSocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
} = require("@whiskeysockets/baileys");

const downloader = require("./downloader");
const { deleteFile, sanitizeFileName } = require("./utils");
const { COMMAND_NAME, MAX_FILE_SIZE_MB } = require("./config");

async function startBot() {
  console.log("Memulai WA-SpotDL-Bot...");
  const authFolder = path.join(__dirname, "..", "auth");
  const { state, saveCreds } = await useMultiFileAuthState(authFolder);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWaSocket({
    printQRInTerminal: false,
    auth: state,
    version,
    logger: P({ level: "silent" }),
    browser: ["WA-SpotDL-Bot", "Chrome", "1.0"],
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log("Scan QR code untuk login:");
      qrcode.generate(qr, { small: true });
    }

    if (connection) {
      console.log("Status koneksi:", connection);
    }

    if (connection === "open") {
      console.log("WA-SpotDL-Bot terhubung.");
    }

    if (connection === "close") {
      const reason = lastDisconnect?.error?.output?.statusCode;
      console.log("Koneksi tertutup. Reason:", reason || lastDisconnect?.error);
      if (reason === DisconnectReason.loggedOut) {
        console.log("Akun telah logout. Hapus auth dan mulai ulang.");
        fs.rmSync(authFolder, { recursive: true, force: true });
      }
      console.log("Mencoba menyambung ulang...");
      startBot();
    }
  });

  sock.ev.on("messages.upsert", async (upsert) => {
    try {
      if (upsert.type !== "notify") return;
      const msg = upsert.messages?.[0];
      if (!msg || msg.key?.remoteJid === "status@broadcast") return;

      const text = getTextFromMessage(msg.message);
      console.log("Pesan masuk dari", msg.key.remoteJid, "->", text);
      if (!text) return;

      const trimmed = text.trim();
      if (/^\/ping$/i.test(trimmed)) {
        await sock.sendMessage(msg.key.remoteJid, { text: "PONG" }, { quoted: msg });
        return;
      }

      const commandMatch = trimmed.match(/^\/download\s+(.+)$/i);
      if (!commandMatch) return;

      const arg = commandMatch[1].trim();
      if (!arg) {
        await sock.sendMessage(msg.key.remoteJid, { text: `Gunakan: ${COMMAND_NAME} <url|title>` }, { quoted: msg });
        return;
      }

      const isLink = /^https?:\/\//i.test(arg);
      let result;
      if (isLink) {
        result = await downloader.downloadYoutubeUrl(arg);
      } else {
        result = await downloader.downloadByQuery(arg);
      }

      if (!result || !result.success) {
        await sock.sendMessage(msg.key.remoteJid, { text: `Gagal mengunduh: ${result?.error || 'unknown'}` }, { quoted: msg });
        return;
      }

      const filePath = result.filePath;
      if (!filePath || !fs.existsSync(filePath)) {
        await sock.sendMessage(msg.key.remoteJid, { text: "File audio tidak ditemukan setelah proses download." }, { quoted: msg });
        return;
      }

      const fileSizeBytes = fs.statSync(filePath).size;
      const maxBytes = MAX_FILE_SIZE_MB * 1024 * 1024;
      if (fileSizeBytes > maxBytes) {
        await sock.sendMessage(msg.key.remoteJid, { text: `File melebihi batas ${MAX_FILE_SIZE_MB}MB dan tidak dapat dikirim.` }, { quoted: msg });
        deleteFile(filePath);
        return;
      }

      await sock.sendMessage(msg.key.remoteJid, { text: `mendownload:${result.title || 'audio'}` }, { quoted: msg });

      const audioBuffer = fs.readFileSync(filePath);
      await sock.sendMessage(msg.key.remoteJid, {
        audio: audioBuffer,
        mimetype: "audio/mpeg",
        fileName: `${sanitizeFileName(result.title || "audio")}.mp3`,
      }, { quoted: msg });

      deleteFile(filePath);
    } catch (error) {
      console.error("Pesan gagal diproses:", error);
      try {
        await sock.sendMessage(upsert.messages?.[0]?.key.remoteJid || "", { text: `Terjadi kesalahan: ${error.message}` }, { quoted: upsert.messages?.[0] });
      } catch {
        // ignore
      }
    }
  });
}

function getTextFromMessage(message) {
  if (!message) return "";
  if (message.conversation) return message.conversation;
  if (message.extendedTextMessage?.text) return message.extendedTextMessage.text;
  if (message.imageMessage?.caption) return message.imageMessage.caption;
  return "";
}

module.exports = startBot;
