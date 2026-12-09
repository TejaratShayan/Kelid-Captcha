# Kelid + Express Example

Adaptive login, a checkbox-protected action and a costly SMS action, with a page (`public/index.html`).

```
npm run build            # at the repository root
npm start -w kelid-example-express
```

- `createKelid({ checkbox: true })` enables the opt-in "I'm not a robot" level between the invisible
  proof of work and the puzzle.
- `POST /login`: risk based; repeated failures raise the level (proof of work, box, puzzle).
- `POST /comment`: `minLevel: 'checkbox'`, everybody gets at least the box.
- `POST /send-sms`: `minLevel: 'captcha'` with a costly-action budget.
- `POST /login/otp`: the out-of-band alternative (WCAG 2.2 SC 3.3.8). It calls `gate.passOutOfBand`
  only after the integrator's own code check succeeded (here a fixed demo code, never do that in
  production). A pass satisfies the `pow` and `checkbox` levels only, never a puzzle.
- The page reads `level` from the `challenge_required` answer, sets it on `<kelid-captcha>`, and when
  a doubtful box is answered with `level: 'captcha'` it calls `element.escalate()`.

Headless browsers (Playwright, Puppeteer) are scored as automation and may be blocked by the risk
gate; that is intended.
