// Cloudflare Pages Function: POST /api/judge
// Powers the "AI 判断值不值得领" button on 免费鸡蛋雷达 (Freebie Radar).
// Calls Nebius Token Factory (OpenAI-compatible) server-side so the
// API key never reaches the browser. Set NEBIUS_API_KEY as an
// encrypted environment variable in the Cloudflare Pages project.

const MODEL = "Qwen/Qwen3-30B-A3B-Instruct-2507";

export async function onRequestPost({ request, env }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }

  const title = String(body.title || "").slice(0, 200);
  const details = String(body.summary || body.details || "").slice(0, 2000);
  if (!title) {
    return Response.json({ error: "title required" }, { status: 400 });
  }
  if (!env.NEBIUS_API_KEY) {
    return Response.json({ error: "NEBIUS_API_KEY not configured" }, { status: 503 });
  }

  const upstream = await fetch("https://api.tokenfactory.nebius.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.NEBIUS_API_KEY}`,
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0.4,
      max_tokens: 300,
      messages: [
        {
          role: "system",
          content:
            "你是一个帮用户判断免费额度/优惠值不值得领取的助手。用中文回答，先给结论（值得领 / 看需求 / 懒得领），再用两三句话说明理由，特别指出领取门槛（实名、绑卡、过期时间）和坑。不要编造信息之外的细节。",
        },
        {
          role: "user",
          content: `优惠名称：${title}\n详情：${details}\n这个免费鸡蛋值不值得领？`,
        },
      ],
    }),
  });

  if (!upstream.ok) {
    return Response.json(
      { error: `Nebius API error: ${upstream.status}` },
      { status: 502 },
    );
  }

  const data = await upstream.json();
  const verdict = data?.choices?.[0]?.message?.content?.trim();
  if (!verdict) {
    return Response.json({ error: "empty model response" }, { status: 502 });
  }

  return Response.json({ verdict, model: MODEL });
}
