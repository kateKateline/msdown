const startBot = require("./bot");

startBot().catch((error) => {
  console.error("Gagal memulai bot:", error);
  process.exit(1);
});