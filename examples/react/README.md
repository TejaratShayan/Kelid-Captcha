# Kelid + React / Next.js Client Example

`KelidCaptcha.tsx` wraps `<kelid-captcha>` with typed `onSolved`, `onError`, and `onExpired` props and JSX augmentation using `KelidCaptchaAttributes` from `@kelid/web`.

```tsx
<KelidCaptcha
  endpoint="/kelid/challenge"
  action="login"
  locale="fa"
  theme="auto"
  onSolved={(solution, el) => submitLogin({ kelid: solution, kelidSignals: el.signals })}
/>
```
