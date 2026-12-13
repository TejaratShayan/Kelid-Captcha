import { useEffect, useRef } from 'react';
import '@tejaratshayan/kelid-web';
import type {
  KelidCaptchaAttributes,
  KelidCaptchaElement,
  KelidErrorDetail,
  KelidSolution,
} from '@tejaratshayan/kelid-web';

declare module 'react' {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements {
      'kelid-captcha': KelidCaptchaAttributes & {
        ref?: React.Ref<KelidCaptchaElement>;
        className?: string;
      };
    }
  }
}

export interface KelidCaptchaProps extends KelidCaptchaAttributes {
  onSolved?: (solution: KelidSolution, element: KelidCaptchaElement) => void;
  onError?: (detail: KelidErrorDetail) => void;
  onExpired?: () => void;
}

/** Thin React wrapper around the framework-agnostic `<kelid-captcha>` custom element. */
export function KelidCaptcha({ onSolved, onError, onExpired, ...attrs }: KelidCaptchaProps) {
  const ref = useRef<KelidCaptchaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handleSolved = (event: CustomEvent<KelidSolution>) => onSolved?.(event.detail, el);
    const handleError = (event: CustomEvent<KelidErrorDetail>) => onError?.(event.detail);
    const handleExpired = () => onExpired?.();

    el.addEventListener('kelid-solved', handleSolved);
    el.addEventListener('kelid-error', handleError);
    el.addEventListener('kelid-expired', handleExpired);
    return () => {
      el.removeEventListener('kelid-solved', handleSolved);
      el.removeEventListener('kelid-error', handleError);
      el.removeEventListener('kelid-expired', handleExpired);
    };
  }, [onSolved, onError, onExpired]);

  return <kelid-captcha ref={ref} {...attrs} />;
}
