const fs = require('fs');
const path = require('path');

module.exports = async () => {
  if (global.__E2E_MONGO_SERVER__) {
    await global.__E2E_MONGO_SERVER__.stop();
  }
  try {
    fs.unlinkSync(path.join(__dirname, '.e2e-mongo-uri'));
  } catch {
    /* không có file */
  }
};
