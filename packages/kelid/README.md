# kelid

Self-hosted puzzle captcha for Node.js: six raster puzzles drawn on your server, proof of work, a
motion check, rate limiting and adaptive risk scoring, with no runtime dependencies.

```js
import { createKelid, memoryStore } from 'kelid';

const kelid = createKelid({ secret: process.env.KELID_SECRET, store: memoryStore() });
const challenge = await kelid.challenge({ action: 'contact' });
const verdict = await kelid.verify(solutionFromBrowser, { action: 'contact' });
```

Pair it with the `@kelid/web` element in the browser. Full documentation, security model and limits:
see the repository README.
