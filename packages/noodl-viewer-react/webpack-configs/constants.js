const path = require("path");
const { ownBuildOutput } = require("../../../scripts/devtools/own-build-output.js");

const outPath = process.env.OUT_PATH || path.resolve(__dirname, "../../noodl-editor/src/external");
// N3-WTMCPDISTWRITE: in a worktree `viewer` (and any other folder in here) may be a link to the primary checkout's;
// the viewer, deploy and SSR builds write into it, so own it first.
ownBuildOutput(outPath);

module.exports = {
  // Allows to define the output path of the files built by the viewer.
  //
  // For example in the CLI, we will also build this, just with a different output path.
  outPath,
};
