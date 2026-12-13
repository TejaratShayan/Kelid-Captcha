# @tejaratshayan/kelid-web

The `<kelid-captcha>` custom element for
[`@tejaratshayan/kelid`](https://www.npmjs.com/package/@tejaratshayan/kelid): puzzle UI with pointer,
touch and keyboard paths, proof of work in an inline Web Worker, light and dark themes, RTL, Persian
and English.

```sh
npm install @tejaratshayan/kelid-web
```

With a bundler:

```js
import '@tejaratshayan/kelid-web'; // registers <kelid-captcha>
```

Without a build step, load the single-file bundle from a CDN (or serve
`node_modules/@tejaratshayan/kelid-web/dist/kelid.min.js` yourself):

```html
<script
  type="module"
  src="https://cdn.jsdelivr.net/npm/@tejaratshayan/kelid-web@0.1.0/dist/kelid.min.js"
></script>
<kelid-captcha endpoint="/kelid/challenge" action="login"></kelid-captcha>
```

Events: `kelid-solved` (detail: the solution to send to your server), `kelid-error`, `kelid-expired`.
Headless client: `import { createKelidClient } from '@tejaratshayan/kelid-web/client'`. Extra
locales: `@tejaratshayan/kelid-web/locales`. Full documentation:
[github.com/TejaratShayan/Kelid-Captcha](https://github.com/TejaratShayan/Kelid-Captcha#readme).
