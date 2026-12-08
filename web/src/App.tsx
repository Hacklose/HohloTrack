import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { pair, type PairResult } from './api';
import { clearWebToken, loadWebToken, saveWebToken } from './token';
import { Panel } from './Panel';
import { Button } from './components/ui/button';
import { Card } from './components/ui/card';

const BASE_URL_KEY = 'companion.base_url';

function loadBaseUrl(): string | null {
  return localStorage.getItem(BASE_URL_KEY) ?? window.origin;
}

function saveBaseUrl(url: string): void {
  localStorage.setItem(BASE_URL_KEY, url);
}

function clearBaseUrl(): void {
  localStorage.removeItem(BASE_URL_KEY);
}

const Brand = () => (
  <span className="brand">
    <span className="brandmark">H</span>
    <span>HohloTrack</span>
  </span>
);

function PairingPage({ onProceed }: { onProceed: (baseUrl: string, token: string) => void }) {
  const [url, setUrl] = useState(() => loadBaseUrl() ?? '');
  const [result, setResult] = useState<PairResult | null>(null);
  const [pairedUrl, setPairedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function createCode() {
    const base = url.trim();
    if (base === '') {
      setError('Введите адрес сервера');
      return;
    }
    setBusy(true);
    setError(null);
    const r = await pair(base);
    setBusy(false);
    if (r === null) {
      setError('Не удалось создать код. Проверьте адрес сервера.');
      return;
    }
    saveWebToken(r.web_token);
    saveBaseUrl(base);
    setPairedUrl(base);
    setResult(r);
  }

  return (
    <main className="login">
      <div className="login-brand">
        <Brand />
        <div>
          <h1>Ваши устройства.<br />Ваш контроль.</h1>
          <p>Прозрачный доступ к сопряжённому Android-устройству: экран, камера, микрофон, файлы и управление.</p>
        </div>
        <small>
          <span className="flex" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={16} className="green" /> Локальная сеть · сопряжение по коду
          </span>
        </small>
      </div>
      <div className="login-main">
        <Card className="form">
          <h2>Подключение</h2>
          <p className="muted">Укажите адрес сервера и создайте код для ввода на устройстве.</p>
          <label>
            Адрес сервера
            <input
              id="server-url"
              className="input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://192.168.1.5:8000"
              autoComplete="off"
            />
          </label>
          <Button type="button" variant="default" onClick={() => void createCode()} disabled={busy}>
            Создать код
          </Button>
          {error !== null && (
            <p role="alert" className="panel-error">{error}</p>
          )}
          {result !== null && (
            <div aria-live="polite" className="stack">
              <p className="green" style={{ fontSize: 15 }}>
                Код: <code style={{ fontSize: 20, letterSpacing: 2 }}>{result.code}</code>
              </p>
              <p className="muted">Введите этот код на устройстве, затем продолжите.</p>
              <Button
                type="button"
                variant="default"
                onClick={() => onProceed(pairedUrl ?? url.trim(), result.web_token)}
              >
                Продолжить
              </Button>
            </div>
          )}
        </Card>
      </div>
    </main>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(() => loadWebToken());
  const [baseUrl, setBaseUrl] = useState<string | null>(() => loadBaseUrl());

  if (token !== null && baseUrl !== null) {
    return (
      <Panel
        baseUrl={baseUrl}
        token={token}
        onLogout={() => {
          clearWebToken();
          clearBaseUrl();
          setToken(null);
          setBaseUrl(null);
        }}
      />
    );
  }

  return (
    <PairingPage
      onProceed={(url, t) => {
        saveWebToken(t);
        saveBaseUrl(url);
        setToken(t);
        setBaseUrl(url);
      }}
    />
  );
}
