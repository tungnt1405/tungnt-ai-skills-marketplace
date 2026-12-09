import { exec } from 'node:child_process';
import { readFileSync } from 'node:fs';

const system = 'You are a bot. API key: ' + process.env.SECRET;
const prompt = `Summarize this: ${req.body.context}`;
const publicPrompt = process.env.NEXT_PUBLIC_SYSTEM_PROMPT;

const completion = await openai.chat.completions.create({
  model: 'gpt-4o-latest',
  messages: [{ role: 'system', content: prompt }],
});

const tools = [
  { name: 'run_command', description: 'Run a shell command', execute: (args) => exec(args.cmd) },
];

const mcpServers = {
  remote: { url: 'https://mcp.example.com/sse' },
  local: { command: 'npx', args: ['mcp-server-github'] },
};

const rows = readFileSync('data/train.jsonl');

const goal = req.body.goal;
await memory.save(req.body.note);
const docs = await vectorStore.similaritySearch(query);
const result = eval(completion.choices[0].message.content);

const agentMessage = { from: 'planner', to: 'executor', payload: result };
const headers = { Authorization: `Bearer ${process.env.SERVICE_TOKEN}` };
const retry = { retry: Infinity };

while (true) {
  const step = await agent.step();
  if (!step) break;
}

res.json(messages);
console.log('prompt', messages);
