const _ = require("lodash");
const parseArgs = require("minimist");

function summarize(argv) {
  const args = parseArgs(argv);
  return _.pick(args, ["name", "count"]);
}

module.exports = { summarize };
