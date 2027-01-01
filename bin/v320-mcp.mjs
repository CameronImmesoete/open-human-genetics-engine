/** Thin compatibility shim delegating v3.2.0 MCP sub-router exports to pure-TS dist/agent/mcpFrontierRouter.js. */
export {
  V320_LEGACY_ALIASES,
  V320_MCP_TOOLS,
  assertSafeMcpArgs,
  executeV320McpTool,
  isV320Tool,
  validateModeArgs,
} from '../dist/agent/mcpFrontierRouter.js';
