const MAX_TOKENS = 800;

const tools = [
  {
    name: 'search_orders',
    description: 'Search orders for the current user.',
    requiresApproval: false,
    execute: (args, ctx) => searchOrders({ tenantId: ctx.user.tenantId, query: args.query }),
  },
];

export async function answer({ user, question }) {
  const retrieved = await vectorStore.similaritySearch(question, {
    filter: { tenantId: user.tenantId },
  });
  const messages = [
    { role: 'system', content: 'Answer only from the provided documents. Cite each source.' },
    { role: 'user', content: JSON.stringify({ question, documents: retrieved.map((d) => d.text) }) },
  ];
  const completion = await openai.chat.completions.create({
    model: process.env.MODEL_ID,
    messages,
    max_tokens: MAX_TOKENS,
  });
  return { text: completion.choices[0].message.content, sources: retrieved.map((d) => d.id) };
}
