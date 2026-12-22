// Deploy this retirement response over the former service-role matcher.
Deno.serve(() => Response.json({ error: "Use /api/ai/matchmaking" }, { status: 410 }));
