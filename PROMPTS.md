# Prompts Log

AI prompts used while building this project, recorded in order.

---

## 1. Initial project brief

> I'm building a Cloudflare AI app for a job application. Build a "Network Troubleshooting Copilot" using:
>
> - Workers AI (Llama 3.3) as the LLM
> - Cloudflare Workflows for a multi-step diagnosis: classify issue type (TLS, DNS, HTTP, load balancer, etc.) → extract key facts from pasted logs/configs/curl output → suggest ranked fixes with reasoning
> - A simple chat UI served by the Worker
> - Durable Objects via the Cloudflare Agents SDK to persist per-incident chat history and findings, so I can return to an incident later
>
> Use TypeScript and Wrangler. Check Cloudflare's current docs before choosing APIs.
>
> Start by proposing the project structure and wait for my OK before writing code. Keep a PROMPTS.md file logging each prompt I give you. The final repo must be named with the prefix "cf_ai_" and include a README.md with project documentation and clear instructions to run it locally and deploy it.

---

## 2. Approval of proposed structure

> yes

---

## 3. Approval to publish and deploy

> yes

(In reply to: "Do you want me to create the public GitHub repo cf_ai_network_troubleshooting_copilot, push this code to it, and deploy the Worker to your Cloudflare account?")

---

## 4. UI review

> UI looks good
