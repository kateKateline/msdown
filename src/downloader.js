const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { isYoutube, isSpotify, ensureTempFolder, formatTime, sanitizeFileName, deleteFile } = require("./utils");
const { TEMP_FOLDER } = require("./config");

ensureTempFolder(TEMP_FOLDER);

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code !== 0) {
        return reject(new Error(`${command} gagal dengan kode ${code}. ${stderr.trim()}`));
      }
      resolve({ stdout, stderr });
    });
  });
}

async function getAudioDuration(filePath) {
  try {
    const { stdout } = await runCommand("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    const seconds = parseFloat(stdout.trim());
    if (Number.isFinite(seconds)) {
      return formatTime(seconds);
    }
  } catch (error) {
    console.warn("Tidak dapat membaca durasi audio:", error.message);
  }
  return "00:00";
}

function findDownloadedFile(prefix) {
  const audioExt = [".mp3", ".m4a", ".webm", ".wav", ".ogg", ".aac", ".opus"];

  // 1) direct files that include prefix (or video id)
  const files = fs.readdirSync(TEMP_FOLDER);
  const rootMatches = files.filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return audioExt.includes(ext) && (!prefix || f.includes(prefix));
  });
  if (rootMatches.length > 0) {
    const sorted = rootMatches
      .map((f) => ({ name: f, time: fs.statSync(path.join(TEMP_FOLDER, f)).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    return path.join(TEMP_FOLDER, sorted[0].name);
  }

  // 2) search inside directories whose name contains prefix
  const dirs = files.filter((f) => {
    const full = path.join(TEMP_FOLDER, f);
    return fs.existsSync(full) && fs.statSync(full).isDirectory() && (!prefix || f.includes(prefix));
  });

  for (const d of dirs) {
    const dirPath = path.join(TEMP_FOLDER, d);
    const inner = fs.readdirSync(dirPath).filter((f) => audioExt.includes(path.extname(f).toLowerCase()));
    if (inner.length > 0) {
      const sortedInner = inner
        .map((f) => ({ name: f, time: fs.statSync(path.join(dirPath, f)).mtimeMs }))
        .sort((a, b) => b.time - a.time);
      return path.join(dirPath, sortedInner[0].name);
    }
  }

  // 3) fallback: any recent audio file anywhere under temp (including inside dirs)
  const allEntries = [];
  for (const e of files) {
    const full = path.join(TEMP_FOLDER, e);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile() && audioExt.includes(path.extname(e).toLowerCase())) {
        allEntries.push({ path: full, time: stat.mtimeMs });
      } else if (stat.isDirectory()) {
        const inner = fs.readdirSync(full).filter((f) => audioExt.includes(path.extname(f).toLowerCase()));
        for (const f of inner) {
          const fp = path.join(full, f);
          const st = fs.statSync(fp);
          allEntries.push({ path: fp, time: st.mtimeMs });
        }
      }
    } catch (err) {
      // ignore
    }
  }

  if (allEntries.length === 0) return null;
  allEntries.sort((a, b) => b.time - a.time);
  return allEntries[0].path;
}

function parseSpotifyFilename(fileName) {
  const normalized = fileName.replace(/\.mp3$/i, "");
  const parts = normalized.split(" - ");
  if (parts.length >= 2) {
    return {
      artist: parts[0].trim() || "Spotify",
      title: parts.slice(1).join(" - ").trim() || normalized,
    };
  }
  return { artist: "Spotify", title: normalized };
}

async function download(url) {
  try {
    if (!url) {
      return { success: false, error: "URL tidak boleh kosong." };
    }

    if (isYoutube(url)) {
      return await downloadYoutube(url);
    }

    if (isSpotify(url)) {
      return await downloadSpotify(url);
    }

    return { success: false, error: "URL tidak didukung." };
  } catch (err) {
    return { success: false, error: err.message || "Terjadi kesalahan saat mengunduh." };
  }
}

async function downloadSpotifyUrl(url) {
  try {
    if (!url) {
      return { success: false, error: "URL tidak boleh kosong." };
    }

    if (!isSpotify(url)) {
      return { success: false, error: "URL bukan Spotify." };
    }

    return await downloadSpotify(url);
  } catch (err) {
    return { success: false, error: err.message || "Terjadi kesalahan saat mengunduh." };
  }
}

async function downloadYoutube(url) {
  console.log("[Downloader] YouTube:", url);
  const outputTemplate = path.join(TEMP_FOLDER, "yt-%(title)s-%(id)s.%(ext)s");
  const downloadArgs = [
    "--ignore-config",
    "--no-warnings",
    "--no-progress",
    "--no-playlist",
    "--retries",
    "3",
    "--socket-timeout",
    "15",
    "--extract-audio",
    "--audio-format",
    "mp3",
    "--audio-quality",
    "0",
    "--output",
    outputTemplate,
    url,
  ];

  try {
    await runCommand("yt-dlp", downloadArgs);
  } catch (error) {
    const errMsg = error.message || "Unknown error";
    console.warn("[Downloader] yt-dlp primary download failed:", errMsg);

    if (errMsg.includes("Requested format is not available") || errMsg.includes("Only images are available")) {
      const fallbackArgs = [
        "--ignore-config",
        "--no-warnings",
        "--no-progress",
        "--no-playlist",
        "-f",
        "bestaudio",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "0",
        "--output",
        outputTemplate,
        url,
      ];
      console.warn("[Downloader] Trying fallback yt-dlp format selection...");
      await runCommand("yt-dlp", fallbackArgs);
    } else {
      throw error;
    }
  }

  // Cari file yang dihasilkan
  const videoId = extractVideoId(url);
  console.log("[Downloader] Searching for downloaded file with video ID:", videoId);
  
  // Tunggu sebentar agar file selesai ditulis
  await new Promise((r) => setTimeout(r, 2000));
  
  let filePath = findDownloadedFile(videoId);

  if (!filePath) {
    const allFiles = fs.readdirSync(TEMP_FOLDER).join(", ");
    throw new Error(`Gagal menemukan file hasil download YouTube. Files in temp: ${allFiles}`);
  }

  console.log("[Downloader] Found file:", filePath);

  if (!fs.existsSync(filePath)) {
    throw new Error(`File tidak ditemukan di: ${filePath}`);
  }

  // Jika file bukan MP3, convert ke MP3
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== ".mp3") {
    console.log("[Downloader] Converting", ext, "to mp3...");
    filePath = await convertToMp3(filePath);
  }

  // Ambil metadata dari file
  const duration = await getAudioDuration(filePath);
  const title = path.basename(filePath, ".mp3");
  const artist = "YouTube";

  return {
    success: true,
    status: "downloaded",
    title,
    artist,
    duration,
    filePath,
  };
}

function extractVideoId(url) {
  const patterns = [
    /youtu\.be\/([a-zA-Z0-9_-]+)/,
    /youtube\.com\/watch\?v=([a-zA-Z0-9_-]+)/,
    /youtube\.com\/.*[?&]v=([a-zA-Z0-9_-]+)/,
  ];

  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) {
      return match[1];
    }
  }
  return "";
}

async function convertToMp3(inputFilePath) {
  const outputFilePath = path.join(TEMP_FOLDER, path.basename(inputFilePath, path.extname(inputFilePath)) + ".mp3");
  console.log("[Downloader] Converting", path.basename(inputFilePath), "->", path.basename(outputFilePath));
  
  try {
    await runCommand("ffmpeg", [
      "-i",
      inputFilePath,
      "-q:a",
      "0",
      "-map",
      "a",
      outputFilePath,
    ]);
    
    // Hapus file original setelah convert sukses
    deleteFile(inputFilePath);
    return outputFilePath;
  } catch (error) {
    console.error("[Downloader] Conversion failed:", error.message);
    throw new Error(`Gagal convert ke mp3: ${error.message}`);
  }
}

async function downloadSpotify(url) {
  console.log("[Downloader] Spotify:", url);
  const prefix = `spotdl-${Date.now()}-`;
  const outputTemplate = path.join(TEMP_FOLDER, `${prefix}%(title)s.%(ext)s`);
  const args = [
    "download",
    url,
    "--output",
    outputTemplate,
    "--format",
    "mp3",
    "--overwrite",
    "force",
    "--log-level",
    "ERROR",
  ];

  await runCommand("spotdl", args);

  const filePath = await findDownloadedSpotifyFile(prefix);
  if (!filePath) {
    throw new Error("Gagal menemukan file hasil download Spotify.");
  }

  if (!fs.existsSync(filePath)) {
    throw new Error(`File tidak ditemukan di: ${filePath}`);
  }

  const ext = path.extname(filePath).toLowerCase();
  const finalFilePath = ext === ".mp3" ? filePath : await convertToMp3(filePath);

  const metadata = parseSpotifyFilename(path.basename(finalFilePath));
  const duration = await getAudioDuration(finalFilePath);

  return {
    success: true,
    status: "downloaded",
    title: metadata.title,
    artist: metadata.artist,
    duration,
    filePath: finalFilePath,
  };
}

module.exports = {
  download,
  downloadSpotifyUrl,
  downloadByQuery,
  downloadYoutubeUrl: async (url) => {
    return await downloadYoutube(url);
  },
};

async function downloadByQuery(query) {
  try {
    if (!query) return { success: false, error: "Query kosong." };

    // Use spotdl to download by query/title
    const prefix = `spotdl-${Date.now()}-`;
    const outputTemplate = path.join(TEMP_FOLDER, `${prefix}%(title)s.%(ext)s`);
    const args = [
      "download",
      query,
      "--output",
      outputTemplate,
      "--format",
      "mp3",
      "--overwrite",
      "force",
      "--log-level",
      "ERROR",
    ];

    await runCommand("spotdl", args);

    const filePath = await findDownloadedSpotifyFile(prefix);
    if (!filePath) return { success: false, error: "Gagal menemukan file hasil download spotdl." };

    const ext = path.extname(filePath).toLowerCase();
    const finalFilePath = ext === ".mp3" ? filePath : await convertToMp3(filePath);

    const metadata = parseSpotifyFilename(path.basename(finalFilePath));
    const duration = await getAudioDuration(finalFilePath);

    return {
      success: true,
      status: "downloaded",
      title: metadata.title,
      artist: metadata.artist,
      duration,
      filePath: finalFilePath,
    };
  } catch (err) {
    return { success: false, error: err.message || "Terjadi kesalahan saat spotdl." };
  }
}

async function findDownloadedSpotifyFile(prefix) {
  const audioExt = [".mp3", ".m4a", ".webm", ".wav", ".ogg", ".aac", ".opus"];

  // 1) direct files in temp that match prefix
  const rootFiles = fs.readdirSync(TEMP_FOLDER).filter((f) => {
    const ext = path.extname(f).toLowerCase();
    return audioExt.includes(ext) && (!prefix || f.startsWith(prefix));
  });
  if (rootFiles.length > 0) {
    const sorted = rootFiles
      .map((f) => ({ name: f, time: fs.statSync(path.join(TEMP_FOLDER, f)).mtimeMs }))
      .sort((a, b) => b.time - a.time);
    return path.join(TEMP_FOLDER, sorted[0].name);
  }

  // 2) search inside directories that match prefix
  const dirs = fs.readdirSync(TEMP_FOLDER).filter((f) => {
    const full = path.join(TEMP_FOLDER, f);
    return fs.statSync(full).isDirectory() && (!prefix || f.startsWith(prefix));
  });

  for (const d of dirs) {
    const dirPath = path.join(TEMP_FOLDER, d);
    const inner = fs.readdirSync(dirPath).filter((f) => audioExt.includes(path.extname(f).toLowerCase()));
    if (inner.length > 0) {
      const sortedInner = inner
        .map((f) => ({ name: f, time: fs.statSync(path.join(dirPath, f)).mtimeMs }))
        .sort((a, b) => b.time - a.time);
      return path.join(dirPath, sortedInner[0].name);
    }
  }

  // 3) fallback: any recent audio file under temp (including inside directories)
  const allEntries = [];
  const root = fs.readdirSync(TEMP_FOLDER);
  for (const e of root) {
    const full = path.join(TEMP_FOLDER, e);
    try {
      const stat = fs.statSync(full);
      if (stat.isFile() && audioExt.includes(path.extname(e).toLowerCase())) {
        allEntries.push({ path: full, time: stat.mtimeMs });
      } else if (stat.isDirectory()) {
        const inner = fs.readdirSync(full).filter((f) => audioExt.includes(path.extname(f).toLowerCase()));
        for (const f of inner) {
          const fp = path.join(full, f);
          const st = fs.statSync(fp);
          allEntries.push({ path: fp, time: st.mtimeMs });
        }
      }
    } catch (err) {
      // ignore
    }
  }

  if (allEntries.length === 0) return null;
  allEntries.sort((a, b) => b.time - a.time);
  return allEntries[0].path;
}
