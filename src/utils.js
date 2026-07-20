const fs = require("fs");

function isYoutube(url) {
  return /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\//i.test(url);
}

function isSpotify(url) {
  return /^(https?:\/\/)?(open\.spotify\.com)\//i.test(url);
}

function deleteFile(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (error) {
    console.warn("Gagal menghapus file sementara:", error.message);
  }
}

function formatTime(durationSeconds) {
  const totalSeconds = Math.round(durationSeconds || 0);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function sanitizeFileName(value) {
  return String(value || "audio")
    .replace(/[<>:\"/\\|?*]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

function ensureTempFolder(tempPath) {
  if (!fs.existsSync(tempPath)) {
    fs.mkdirSync(tempPath, { recursive: true });
  }
}

module.exports = {
  isYoutube,
  isSpotify,
  deleteFile,
  formatTime,
  sanitizeFileName,
  ensureTempFolder,
};