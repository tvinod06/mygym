import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { verifyAppPin } from '../lib/cloudSync';

interface PinLockScreenProps {
  householdId: string;
  offlineHint?: boolean;
  expiredNotice?: boolean;
  containerRef?: RefObject<HTMLDivElement | null>;
  onUnlocked: () => void;
}

const KEYPAD_ROWS: Array<Array<{ label: string; value: string; kind: 'digit' | 'clear' | 'backspace' }>> = [
  [
    { label: '1', value: '1', kind: 'digit' },
    { label: '2', value: '2', kind: 'digit' },
    { label: '3', value: '3', kind: 'digit' },
  ],
  [
    { label: '4', value: '4', kind: 'digit' },
    { label: '5', value: '5', kind: 'digit' },
    { label: '6', value: '6', kind: 'digit' },
  ],
  [
    { label: '7', value: '7', kind: 'digit' },
    { label: '8', value: '8', kind: 'digit' },
    { label: '9', value: '9', kind: 'digit' },
  ],
  [
    { label: 'Clear', value: 'clear', kind: 'clear' },
    { label: '0', value: '0', kind: 'digit' },
    { label: '⌫', value: 'backspace', kind: 'backspace' },
  ],
];

export function PinLockScreen({
  householdId,
  offlineHint,
  expiredNotice,
  containerRef,
  onUnlocked,
}: PinLockScreenProps) {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const submitLockRef = useRef(false);

  const attemptVerify = useCallback(
    async (candidate: string) => {
      if (submitLockRef.current || candidate.length < 4) return;
      submitLockRef.current = true;
      setSubmitting(true);
      setErrorMsg(null);

      const res = await verifyAppPin(candidate, householdId);
      submitLockRef.current = false;
      setSubmitting(false);

      if (res.ok) {
        setPin('');
        onUnlocked();
        return;
      }

      setErrorMsg(res.error || 'Incorrect PIN. Please try again.');
      setPin('');
      setShakeKey((k) => k + 1);
    },
    [householdId, onUnlocked],
  );

  const pushDigit = useCallback(
    (digit: string) => {
      if (submitting || submitLockRef.current) return;
      setErrorMsg(null);
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = `${prev}${digit}`;
        if (next.length === 4) {
          window.setTimeout(() => {
            void attemptVerify(next);
          }, 90);
        }
        return next;
      });
    },
    [attemptVerify, submitting],
  );

  const handleAction = useCallback(
    (kind: 'digit' | 'clear' | 'backspace', value: string) => {
      if (submitting) return;
      if (kind === 'digit') {
        pushDigit(value);
      } else if (kind === 'clear') {
        setErrorMsg(null);
        setPin('');
      } else if (kind === 'backspace') {
        setErrorMsg(null);
        setPin((prev) => prev.slice(0, -1));
      }
    },
    [pushDigit, submitting],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Clear') {
        e.preventDefault();
        handleAction('backspace', 'backspace');
        return;
      }
      if (e.key === 'Delete') {
        e.preventDefault();
        handleAction('clear', 'clear');
        return;
      }
      if (e.key === 'Enter' && pin.length === 4) {
        e.preventDefault();
        void attemptVerify(pin);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [attemptVerify, handleAction, pin, pushDigit]);

  return (
    <div ref={containerRef} className="tv-viewport pin-lock-viewport" data-tv-group="pin-lock">
      <div className="pin-lock-shell">
        <div className="pin-lock-brand">
          <span className="brand-dot" aria-hidden="true" />
          <span className="pin-lock-kicker">HOME GYM TV · PRIVATE ACCESS</span>
        </div>

        <h1 className="pin-lock-title">Enter 4-Digit TV PIN</h1>
        <p className="pin-lock-subtitle">
          Use your TV remote number keys, D-Pad + OK, or tap the keypad below to unlock workouts &amp; profiles.
        </p>

        <div
          key={shakeKey}
          className={`pin-dots-row ${errorMsg ? 'is-error' : ''}`}
          aria-label={`Entered ${pin.length} of 4 PIN digits`}
        >
          {[0, 1, 2, 3].map((slot) => {
            const filled = slot < pin.length;
            const current = slot === pin.length && !submitting;
            return (
              <div
                key={slot}
                className={`pin-dot-box ${filled ? 'is-filled' : ''} ${current ? 'is-current' : ''}`}
              >
                <span className="pin-dot-glyph">{filled ? '●' : ''}</span>
              </div>
            );
          })}
        </div>

        <div className="pin-feedback-slot" role="status" aria-live="polite">
          {submitting ? (
            <span className="pin-status-checking">Verifying PIN...</span>
          ) : errorMsg ? (
            <span className="pin-status-error">{errorMsg}</span>
          ) : expiredNotice ? (
            <span className="pin-status-error">
              Session locked after 1 hour of inactivity. Enter PIN to resume.
            </span>
          ) : offlineHint ? (
            <span className="pin-status-hint">Waiting for backend connection to verify PIN.</span>
          ) : (
            <span className="pin-status-hint">
              Stays unlocked across reloads · locks after 1 hour of inactivity
            </span>
          )}
        </div>

        <div className="pin-keypad-grid" role="group" aria-label="TV PIN Keypad">
          {KEYPAD_ROWS.flat().map((key) => {
            const isDefaultFocus = key.value === '1';
            return (
              <button
                key={key.value}
                type="button"
                disabled={submitting}
                data-tv-autofocus={isDefaultFocus ? 'true' : undefined}
                className={`pin-key-btn ${key.kind !== 'digit' ? 'is-utility' : ''}`}
                onClick={() => handleAction(key.kind, key.value)}
              >
                {key.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
