# Kelid + React / Next.js Client Example

`KelidCaptcha.tsx` wraps `<kelid-captcha>` with typed `onSolved`, `onError`, and `onExpired` props and JSX augmentation using `KelidCaptchaAttributes` from `@tejaratshayan/kelid-web`.

```tsx
<KelidCaptcha
  endpoint="/kelid/challenge"
  action="login"
  locale="fa"
  theme="auto"
  onSolved={(solution, el) => submitLogin({ kelid: solution, kelidSignals: el.signals })}
/>
```

## Checkbox level

With `createKelid({ checkbox: true })` on the server, ask for the "I'm not a robot" box with
`level="checkbox"`. A doubtful box is answered with `{ error: 'challenge_required', level: 'captcha' }`;
that is not a failure, so move the same element on to a puzzle with `escalate()`:

```tsx
<KelidCaptcha
  endpoint="/kelid/challenge"
  action="comment"
  level="checkbox"
  onSolved={async (solution, el) => {
    const response = await fetch('/comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kelid: solution, kelidSignals: el.signals }),
    });
    const result = await response.json();
    if (result.error === 'challenge_required' && result.level === 'captcha') await el.escalate();
    else if (!response.ok) await el.reset(result.reason); // 'invalid' or 'expired'
  }}
/>
```
