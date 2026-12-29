# AI explanations and Dadi

Cravo checks price, checkout, time, user preferences, allergens and equipment in its deterministic recommendation and acquisition engine. Only after it has shortlisted verified options can an optional model choose a reason label. The provider gets public recipe identifiers and allowed labels, not an account name, email, location, raw request, checkout quote, nutrition profile or ledger. Text and arithmetic stay local. It cannot create a meal, change the recommendation, set an expense or invent nutrition. Today labels the explanation as model-assisted only after validating every returned label; otherwise the rules-based explanation remains available.

## Optional providers

- Existing `GEMINI_API_KEY`: Gemma 4 text explanations use Google's documented `gemma-4-26b-a4b-it` and `gemma-4-31b-it` free-only endpoints, thinking level MINIMAL. Existing explicitly free-tier-confirmed Flash configuration remains supported. [Gemma API](https://gemma.ai/deployment/gemini-api/) · [Pricing](https://ai.google.dev/gemini-api/docs/pricing#gemma-4)
- Optional `OPENROUTER_API_KEY`: the server tries `openrouter/free` after Gemini. Alternatively `CRAVO_OPENROUTER_MODEL` can be set to a documented model ending exactly in `:free`. Non-free model names are refused; no paid fallback list is supplied. [Free router](https://openrouter.ai/docs/guides/routing/routers/free-router) · [Free variant](https://openrouter.ai/docs/guides/routing/model-variants/free)
- Existing `CRAVO_OLLAMA_MODEL` can use a configured local model; Vercel has no such local process by default.

Use authorized keys only. Do not put keys in browser variables or commit them. Free quotas and availability vary; a key is not a guarantee of a live response. Per-process quotas and cooldowns limit repeated failing calls. On timeout, invalid JSON, unknown labels, quota, credential or provider errors, deterministic explanations continue.

Dadi uses the existing account-scoped conversation history and validated task routes. Grocery, recipe and video lookups stay tied to evidence; expense writes require a separate review form. Clearing Dadi history requires explicit UI confirmation and does not clear the meals or ledger. The optional calorie question summarizes only today's logged estimates, flags incomplete records and uses only a user's previously chosen goal.

The cooking videos UI uses validated YouTube Data API results when available; if unavailable it clearly identifies curated or source-linked tutorials and can open an ordinary YouTube search. No invented links or view counts. Two existing curated IDs were independently verified by public YouTube oEmbed metadata; the live credentialed Data API path requires an authorized key and an authenticated test.
