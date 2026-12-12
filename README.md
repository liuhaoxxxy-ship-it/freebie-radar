# 免费鸡蛋雷达 (Freebie Radar)

只盯大额，小鸡蛋不报。聚合大额免费 API Token 额度与知名 VPS 商家大优惠，
按价值和截止时间排序，标注领取门槛（实名 / 绑卡 / 过期）和坑，
帮你判断值不值得领。

- Live: https://freebie-radar-635.pages.dev/
- Built for the Merry Shipmas online hackathon (Open build + Nebius Power-Up)

## Nebius integration

Each deal card has an “AI 判断值不值得领” button. It POSTs the deal's
title and summary to `/api/judge`, a Cloudflare Pages Function
(`functions/api/judge.js`) that calls the **Nebius Token Factory**
OpenAI-compatible API server-side:

- Base URL: `https://api.tokenfactory.nebius.com/v1/`
- Model: `Qwen/Qwen3-30B-A3B-Instruct-2507`
- The API key lives in the `NEBIUS_API_KEY` encrypted environment
  variable on Cloudflare Pages and never reaches the browser.

The model returns a verdict （值得领 / 看需求 / 懒得领） with reasons,
calling out claim requirements and pitfalls.

## Deploy

Static `index.html` + Pages Functions, hosted on Cloudflare Pages.
Set `NEBIUS_API_KEY` in the Pages project settings, then deploy.
