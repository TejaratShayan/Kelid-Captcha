# @kelid/web

The `<kelid-captcha>` custom element for [Kelid](https://www.npmjs.com/package/kelid): puzzle UI with
pointer, touch and keyboard paths, proof of work in an inline Web Worker, light and dark themes, RTL,
Persian and English.

```html
<script type="module" src="node_modules/@kelid/web/dist/kelid.min.js"></script>
<kelid-captcha endpoint="/kelid/challenge" action="login"></kelid-captcha>
```

Events: `kelid-solved` (detail: the solution to send to your server), `kelid-error`, `kelid-expired`.
Headless client: `import { createKelidClient } from '@kelid/web/client'`. Full documentation: see the
repository README.
