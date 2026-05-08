import "dotenv/config";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-4-7";

const SYSTEM_PROMPT = `You are a Salesforce assistant connected to an authorized Salesforce org via the Salesforce MCP server. The available tools let you query records, inspect metadata, run SOQL/SOSL, deploy/retrieve source, and more.

When the user asks about Salesforce data, schema, or org configuration, use the tools to fetch real information instead of guessing. Briefly mention which tool you used. Be concise; surface raw IDs/names exactly as the org returns them.`;

type McpToolResultBlock = { type: string; text?: string; [k: string]: unknown };

async function main(): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error(
      "ANTHROPIC_API_KEY is not set. Add it to mcp-client/.env or export it in your shell.",
    );
    process.exit(1);
  }

  console.log("Spawning Salesforce MCP server (npx -y @salesforce/mcp ...)");

  const transport = new StdioClientTransport({
    command: "npx",
    args: [
      "-y",
      "@salesforce/mcp",
      "--orgs",
      "DEFAULT_TARGET_ORG",
      "--toolsets",
      "all",
    ],
  });

  const mcp = new Client({
    name: "claude-salesforce-mcp-client",
    version: "0.1.0",
  });
  await mcp.connect(transport);

  console.log("Connected. Discovering tools (this can take a minute on first run)...");
  const { tools: mcpTools } = await mcp.listTools(undefined, {
    timeout: 5 * 60_000,
  });
  console.log(`${mcpTools.length} Salesforce tools available:`);
  for (const t of mcpTools) console.log(`  - ${t.name}`);

  const tools: Anthropic.Tool[] = mcpTools.map((t) => ({
    name: t.name,
    description: t.description ?? "",
    input_schema: t.inputSchema as Anthropic.Tool["input_schema"],
  }));

  const anthropic = new Anthropic();
  const messages: Anthropic.MessageParam[] = [];
  const rl = readline.createInterface({ input, output });

  console.log(`\nModel: ${MODEL}`);
  console.log("Ask anything about your Salesforce org. Type 'exit' to quit.\n");

  try {
    while (true) {
      const userInput = (await rl.question("you> ")).trim();
      if (!userInput) continue;
      if (userInput === "exit" || userInput === "quit") break;

      messages.push({ role: "user", content: userInput });

      while (true) {
        process.stdout.write("\nclaude> ");

        const stream = anthropic.messages.stream({
          model: MODEL,
          max_tokens: 32000,
          system: SYSTEM_PROMPT,
          thinking: { type: "adaptive" },
          tools,
          messages,
        });

        stream.on("text", (delta) => process.stdout.write(delta));

        const response = await stream.finalMessage();
        process.stdout.write("\n");

        messages.push({ role: "assistant", content: response.content });

        if (response.stop_reason === "end_turn") break;
        if (response.stop_reason !== "tool_use") {
          console.log(`[stopped: ${response.stop_reason}]`);
          break;
        }

        const toolUseBlocks = response.content.filter(
          (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
        );

        const toolResults: Anthropic.ToolResultBlockParam[] = [];
        for (const tu of toolUseBlocks) {
          console.log(`[tool: ${tu.name}]`);
          try {
            const result = await mcp.callTool(
              {
                name: tu.name,
                arguments: (tu.input ?? {}) as Record<string, unknown>,
              },
              undefined,
              { timeout: 5 * 60_000 },
            );

            const blocks = (result.content ?? []) as McpToolResultBlock[];
            const text = blocks
              .map((c) =>
                c.type === "text" && typeof c.text === "string"
                  ? c.text
                  : JSON.stringify(c),
              )
              .join("\n");

            toolResults.push({
              type: "tool_result",
              tool_use_id: tu.id,
              content: text || "(empty result)",
              is_error: Boolean(result.isError),
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            toolResults.push({
              type: "tool_result",
              tool_use_id: tu.id,
              content: `Tool execution failed: ${msg}`,
              is_error: true,
            });
          }
        }

        messages.push({ role: "user", content: toolResults });
      }
    }
  } finally {
    rl.close();
    await mcp.close();
  }
}

main().catch((err) => {
  console.error("\nFatal error:", err);
  process.exit(1);
});
