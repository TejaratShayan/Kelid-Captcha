# @tejaratshayan/kelid

Self-hosted puzzle captcha for Node.js: eleven raster puzzles drawn on your server, proof of work, a
motion check, rate limiting and adaptive risk scoring, with no runtime dependencies.

```sh
npm install @tejaratshayan/kelid       # server, Node 20+
npm install @tejaratshayan/kelid-web   # browser element
```

```js
import { createKelid, memoryStore } from '@tejaratshayan/kelid';

const kelid = createKelid({ secret: process.env.KELID_SECRET, store: memoryStore() });
const challenge = await kelid.challenge({ action: 'contact' });
const verdict = await kelid.verify(solutionFromBrowser, { action: 'contact' });
```

Subpaths: `@tejaratshayan/kelid/http` (Express, Fastify and Fetch API adapters),
`@tejaratshayan/kelid/stores` (memory and Redis stores), `@tejaratshayan/kelid/puzzle`.

Pair it with the [`@tejaratshayan/kelid-web`](https://www.npmjs.com/package/@tejaratshayan/kelid-web)
element in the browser. Full documentation, security model and limits:
[github.com/TejaratShayan/Kelid-Captcha](https://github.com/TejaratShayan/Kelid-Captcha#readme).
