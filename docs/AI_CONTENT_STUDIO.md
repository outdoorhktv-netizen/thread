# AI Content Studio 1.0

## What it does
- Generates one Threads text-post draft from a topic and optional factual context.
- Supports Traditional Chinese, Hong Kong Cantonese, and English.
- Supports professional, friendly, humorous, engaging, and educational tones.
- Places the generated text into the existing post editor for manual review.
- Does not save, prepare, schedule, or publish anything automatically.

## Cloudflare configuration

In Cloudflare Dashboard, open **Workers & Pages → thread → Settings → Variables and Secrets**.

Add this as an encrypted secret in the **Production** environment:

- Name: `OPENAI_API_KEY`
- Value: your OpenAI API key

Do not put the key in GitHub, `wrangler.toml`, browser code, or a public variable. Redeploy the Pages project after adding or changing the secret.

Optional model override:

- Variable: `OPENAI_MODEL`
- Default: `gpt-6.2-sol`

The API endpoint is `POST /api/ai/generate`. It requires an authenticated administrator session and calls the OpenAI Responses API from the server. No database migration is required.

## Usage
1. Open **貼文管理**.
2. Enter a topic and optionally add factual context.
3. Choose language and tone, then select **AI 生成貼文**.
4. Review and edit the generated text in the existing post editor.
5. Select the client and connected Threads account.
6. Save as a draft. Publishing remains a separate, manually confirmed action.

The generator aims for the Threads 500 UTF-8 byte limit. Always check the byte counter and edit the text if it exceeds the limit.
