import {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {classify, type State} from './snapshot';
import './style.css';

function App() {
  const [state, setState] = useState<State>({kind:'loading'});
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    let active = true;
    setState({kind:'loading'});
    async function load() {
      try {
        const res = await fetch('/demo/snapshot', {signal:controller.signal, cache:'no-store'});
        const body = res.status === 200 ? await res.json() : null;
        if (active) setState(classify(res.status, body));
      } catch { if (active) setState({kind:'error'}); }
      finally { window.clearTimeout(timer); }
    }
    void load();
    return () => {active = false; controller.abort(); window.clearTimeout(timer);};
  }, [revision]);
  return <main><header><span>DEVELOPMENT · 0.1</span><h1>Device Companion</h1><p>Только синтетические данные. Реальные измерения не передаются.</p></header>
    <section aria-live="polite"><h2>Последний тестовый снимок</h2>
      {state.kind === 'loading' && <p>Загрузка…</p>}
      {state.kind === 'empty' && <p>Нет данных. Отправьте тестовый снимок из debug-приложения.</p>}
      {state.kind === 'error' && <p role="alert">Ошибка получения снимка. Проверьте demo-api и PostgreSQL.</p>}
      {state.kind === 'ready' && <><div className="charge">{state.snapshot.battery_percent}%</div><dl><dt>Сеть</dt><dd>{state.snapshot.network}</dd><dt>UUID</dt><dd><code>{state.snapshot.id}</code></dd><dt>Время (UTC, как в API)</dt><dd><code>{state.snapshot.collected_at}</code></dd></dl></>}
      <button disabled={state.kind === 'loading'} onClick={() => setRevision(x => x+1)}>Обновить</button>
    </section></main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
