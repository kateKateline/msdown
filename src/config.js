const path = require("path");

module.exports = {
  TEMP_FOLDER: path.join(__dirname, "..", "temp"),
  COMMAND_NAME: "/download",
  MAX_FILE_SIZE_MB: 30,
};