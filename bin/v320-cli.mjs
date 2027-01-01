/** Thin compatibility shim delegating v3.2.0 CLI sub-router exports to pure-TS dist/agent/cliFrontierRouter.js. */
export {
  V320_COMMAND_FLAGS,
  V320_COMMAND_NAMES,
  V320_HELP_LINES,
  assertSafeJson,
  dispatchV320Cli,
  jsonFlag,
  numFlag,
} from '../dist/agent/cliFrontierRouter.js';

