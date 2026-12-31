const { DatabaseSync } = require("node:sqlite");
const path = require("node:path");
function openTimeline(folder) {
  const db = new DatabaseSync(path.join(folder, "timeline.sqlite"));
  db.exec("PRAGMA busy_timeout=1000; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;");
  const {page_size} = db.prepare("PRAGMA page_size").get();
  db.exec("PRAGMA max_page_count=" + Math.floor(200*1024*1024/page_size));
  return db;
}
module.exports = {openTimeline};
