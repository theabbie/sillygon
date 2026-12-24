# Security

Report security issues privately to **abhishek7gg7@gmail.com** with the subject “Sillygon security report”. Include the affected endpoint or component, reproduction steps, and impact. Do not publish credentials, private conversation content, or exploit details in a public issue before coordination.

The app accepts user-authored modeling source and public metadata. Modeling runs in WebAssembly workers; this is not a promise that every possible engine input is harmless. Publication additionally requires reCAPTCHA and server-side model validation. Browser rendering and input parsing should retain resource and size limits.

Only models explicitly published through the website are stored in the public catalogue. Draft links encode their contents in the URL fragment; anyone who receives the full link can read the draft. ChatGPT screenshots and automatic error reports are sent to the active conversation.

The marketplace's CORS restriction is a browser policy, not authentication for public catalogue reads. Public models are intentionally readable without login. There is no public model-update or delete API; removal requests use the support contact.

Never commit `.dev.vars`, `.env` files, CLI credentials, or local browser state. Deployment identifiers and the reCAPTCHA site key are public configuration; the reCAPTCHA secret is a Cloudflare secret binding.
