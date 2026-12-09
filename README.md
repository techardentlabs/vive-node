# @techardentlabs/vive-sdk

Official Node/TypeScript client for the [RoutMe](https://routme.io) WhatsApp messaging API.

RoutMe was formerly called Vive. Package, module and class names keep the `vive` prefix for now.

```bash
npm install @techardentlabs/vive-sdk
```

```ts
import { Vive } from "@techardentlabs/vive-sdk";

const vive = new Vive(); // reads VIVE_API_KEY

const message = await vive.sendText({
  to: "15551234567",
  text: "Your order shipped.",
  idempotencyKey: "order-4417-shipped",
});
```

- All ten message types: text, template, media, buttons, list, CTA, location, reaction
- Typed requests and responses
- `ViveError` / `ViveAuthError` / `ViveRateLimitError` / `ViveValidationError`
- Automatic retry of `429` and `5xx` with backoff and jitter; never retries `4xx`
- Constant-time webhook signature verification

Full documentation: <https://docs.routme.io>. Product: <https://routme.io>.
