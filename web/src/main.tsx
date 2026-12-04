import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { pair, type PairResult } from './api';
import { clearWebToken, loadWebToken, saveWebToken } from './token';
import { Panel } from './Panel';
import './style.css';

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

function PairingForm({ onProceed }: { onProceed: (baseUrl: string, token: string) => void }) {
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
    <main className="panel">
      <header>
        <h1>Android Device Companion</h1>
        <p className="subtitle">Локальная сеть</p>
      </header>
      <section aria-label="Подключение">
        <h2>Подключение</h2>
        <p>
          <label htmlFor="server-url">Адрес сервера</label>
        </p>
        <p>
          <input
            id="server-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://192.168.1.5:8000"
            style={{ width: '100%', padding: '8px 10px', font: 'inherit' }}
          />
        </p>
        <button type="button" onClick={() => void createCode()} disabled={busy}>Создать код</button>
        {error !== null && <p role="alert" className="panel-error">{error}</p>}
        {result !== null && (
          <div aria-live="polite">
            <p className="live">Код: <code>{result.code}</code></p>
            <p className="placeholder">Введите этот код на устройстве.</p>
            <button type="button" onClick={() => onProceed(pairedUrl ?? url.trim(), result.web_token)}>Продолжить</button>
          </div>
        )}
      </section>
    </main>
  );
}

function App() {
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
    <PairingForm
      onProceed={(url, t) => {
        saveWebToken(t);
        saveBaseUrl(url);
        setToken(t);
        setBaseUrl(url);
      }}
    />
  );
}

createRoot(document.getElementById('root')!).render(<App />);
