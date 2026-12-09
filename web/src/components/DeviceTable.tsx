import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { DeviceDiagnostic } from '../api';
import { normalizeDevice } from '../telemetry';

export function DeviceTable({ devices }: { devices: DeviceDiagnostic[] }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'online' | 'offline'>('all');
  const rows = devices.filter((d) => {
    const v = normalizeDevice(d);
    if (filter === 'online' && !v.online) return false;
    if (filter === 'offline' && v.online) return false;
    return d.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  });
  return (
    <section className="section">
      <div className="row">
        <h2>Устройства</h2>
        <div className="toolbar">
          <input
            className="input"
            aria-label="Поиск устройств"
            placeholder="Поиск по названию…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Фильтр статуса"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'all' | 'online' | 'offline')}
          >
            <option value="all">Статус: все</option>
            <option value="online">В сети</option>
            <option value="offline">Не в сети</option>
          </select>
        </div>
      </div>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              {['Устройство', 'Статус', 'Сеть', 'Заряд', 'Действия'].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => {
              const v = normalizeDevice(d);
              return (
                <tr key={d.id}>
                  <td>
                    <strong>{d.label}</strong>
                  </td>
                  <td>
                    <span className={'status ' + (v.online ? 'online' : '')}>
                      {v.online ? 'В сети' : 'Не в сети'}
                    </span>
                  </td>
                  <td>{v.networkLabel}</td>
                  <td>{v.batteryLabel}</td>
                  <td>
                    <a className="link" href={'#/devices/' + d.id}>
                      Открыть <ArrowRight size={14} />
                    </a>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">Устройства не найдены</td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="tablefoot">Показано {rows.length} из {devices.length}</div>
      </div>
    </section>
  );
}
