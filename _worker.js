// Cloudflare Pages Function: POST /api/judge
// Powers the "AI 判断值不值得领" button on 免费鸡蛋雷达 (Freebie Radar).
// Calls an OpenAI-compatible model API server-side so the API key
// never reaches the browser. Provider selection:
// - If NEBIUS_API_KEY is set, uses Nebius Token Factory
//   (Qwen/Qwen3-30B-A3B-Instruct-2507) — the Merry Shipmas Nebius
//   Power-Up integration.
// - Otherwise uses DeepSeek (deepseek-chat) via DEEPSEEK_API_KEY.
// Set the key as an encrypted environment variable in Cloudflare Pages.
//
// Hardening (2026-12-12): the endpoint is public and the Nebius account
// is card-backed, so arbitrary prompts must not be able to burn balance.
// - Only the 9 known deal titles are accepted; anything else is rejected
//   before any upstream call.
// - The deal details sent to the model come from the server-side table
//   below, never from the request body (no prompt injection via details).
// - Successful verdicts are cached at the edge for 6 hours per deal, so
//   repeat clicks / spam on the same card do not re-bill the account.
// Keep DEALS in sync with ITEMS in index.html when deals change.

const PROVIDERS = {
  nebius: {
    url: "https://api.tokenfactory.nebius.com/v1/chat/completions",
    model: "Qwen/Qwen3-30B-A3B-Instruct-2507",
    keyVar: "NEBIUS_API_KEY",
  },
  deepseek: {
    url: "https://sub2.hahaha.net.fly/v1/chat/completions",
    model: "deepseek-v4.1-flash",
    keyVar: "DEEPSEEK_API_KEY",
  },
};
const CACHE_TTL_SECONDS = 6 * 60 * 60;

const DEALS = {
  "七牛云 Conatus":
    "额度：实名认证后每日 1 亿 tokens，每日 00:00 重置、不结转，活动至 2026-12-31 23:59。条件：登录七牛云完成实名认证，同账号 API Key 共享额度，OpenAI 兼容接口 api.qnaigc.com/v1，模型 qiniu/conatus-free。坑：单笔充值大于 100 元可升每日 10 亿但非必需；活动结束即停调用，不自动转付费。核对日期 2026-12-16，官方活动页 qiniu.com/ai/free-models/conatus-2026。",
  "中国电信 TeleAI":
    "额度：10 亿 tokens，官方标价 999 元。截止：2026-12-15 前领取。条件：实名认证，每账号限领一次，在模型服务控制台领取。坑：领取后 10 天内要核销，过期作废。",
  "Atria":
    "额度：1 亿 tokens，上海人工智能实验室。截止：未公布。条件：Google 账号注册，免绑卡，OpenAI 兼容接口。坑：额度有效期以账号内显示为准。",
  "Inception Mercury":
    "额度：1 亿 tokens，新账号一次性发放。截止：未公布。条件：注册新账号，免绑卡，OpenAI 兼容接口。坑：一次性额度，用完为止；可用模型与有效期以控制台为准。",
  "Merry Shipmas 黑客松":
    "合作方额度限量池，含 OpenAI API 额度，金额以 app 内为准。截止：提交 2026-12-20 15:59（北京时间）。条件：Luma 报名（名字+邮箱，免实名），进 app 选 challenge。坑：限量池先到先得；OpenAI 额度需要能用的 OpenAI API 账号承接。",
  "阿里云百炼":
    "额度：70+ 模型各 100 万，合计约 7000 万 tokens，开通自动到账。有效期：开通起 90 天。条件：需实名，仅华北2（北京）地域。坑：90 天从开通当天算，不要太早开通。",
  "天翼 AI 云电脑":
    "额度：2500 万 tokens，领免费云电脑带出。截止：2026-12-30 前领，tokens 2026-12-31 过期。条件：需实名扫脸。坑：过期日写死，越晚领可用时间越短。",
  "智谱 GLM":
    "额度：注册送 2000 万 tokens 体验包，GLM-4-Flash 永久免费。条件：注册账号领取。坑：体验包通常约 1 个月有效期，以账号内显示为准；永久免费的是 Flash 模型本身。",
  "RackNerd 圣诞抽奖":
    "免费抽奖至 2026-12-31，奖品含 Asus ROG Xbox 掌机、AirPods Pro 3、5×$50 RackNerd 额度。条件：Gleam 页面完成参加动作，可能有人机验证。坑：是抽奖不是直领，中奖靠运气。",
};

async function handleJudge(request, env, ctx) { const waitUntil = ctx && ctx.waitUntil ? ctx.waitUntil.bind(ctx) : undefined;
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }

  const title = String(body.title || "").trim();
  const details = DEALS[title];
  if (!details) {
    return Response.json({ error: "unknown deal" }, { status: 400 });
  }
  const provider = env.NEBIUS_API_KEY
    ? PROVIDERS.nebius
    : env.DEEPSEEK_API_KEY
      ? PROVIDERS.deepseek
      : null;
  if (!provider) {
    return Response.json({ error: "no API key configured" }, { status: 503 });
  }
  const apiKey = env[provider.keyVar];

  // Edge cache: one paid model call per deal per TTL window.
  const cacheKey = new Request(
    `https://freebie-radar.internal/api/judge?deal=${encodeURIComponent(title)}`,
  );
  const cache = typeof caches !== "undefined" ? caches.default : null;
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const upstream = await fetch(provider.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      temperature: 0.4,
      max_tokens: 1200,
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
      { error: `upstream API error: ${upstream.status}` },
      { status: 502 },
    );
  }

  const data = await upstream.json();
  const verdict = data?.choices?.[0]?.message?.content?.trim();
  if (!verdict) {
    return Response.json({ error: "empty model response" }, { status: 502 });
  }

  const response = Response.json(
    { verdict, model: provider.model },
    { headers: { "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}` } },
  );
  if (cache) {
    const put = cache.put(cacheKey, response.clone());
    if (typeof waitUntil === "function") waitUntil(put);
    else await put;
  }
  return response;
}


// Advanced-mode Pages worker entry (Direct Upload does not compile
// functions/; _worker.js is the supported single-file form).
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/judge") {
      if (request.method !== "POST") {
        return Response.json({ error: "method not allowed" }, { status: 405 });
      }
      return handleJudge(request, env, ctx);
    }
    return env.ASSETS.fetch(request);
  },
};
