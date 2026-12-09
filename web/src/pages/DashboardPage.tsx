import { ArrowRight } from 'lucide-react';
import type { DeviceDiagnostic } from '../api';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Heading } from '../components/Heading';
import { Metric } from '../components/Metric';
import { Journal } from '../components/Journal';
import { DeviceTable } from '../components/DeviceTable';

export interface DashboardPageProps {
  devices: DeviceDiagnostic[];
  onlineCount: number;
  sessionCount: number;
  hasActiveSession: boolean;
  events: unknown[];
}

export function DashboardPage({ devices, onlineCount, sessionCount, hasActiveSession, events }: DashboardPageProps) {
  return (
    <>
      <Heading
        title="Обзор"
        description="Состояние сопряжённых устройств и активность."
        action={
          <Button asChild variant="default">
            <a href="#/connect">+ Подключить устройство</a>
          </Button>
        }
      />
      <div className="grid4">
        <Metric label="Устройства" value={String(devices.length).padStart(2, '0')} detail="Сопряжено" />
        <Metric label="В сети" value={String(onlineCount).padStart(2, '0')} detail="Онлайн сейчас" />
        <Metric label="Сеансы" value={String(sessionCount).padStart(2, '0')} detail="Активные потоки" />
        <Metric label="Доступ" value={hasActiveSession ? 'Активен' : 'Готов'} detail="Web token" />
      </div>
      <DeviceTable devices={devices} />
      <section className="section two">
        <Card>
          <h3>Недавние события</h3>
          <Journal events={events} limit={5} />
        </Card>
        <Card className="stack">
          <h3>Доступ и безопасность</h3>
          <p>Управление выполняется через сопряжение по коду на локальном сервере.</p>
          <a className="link" href="#/settings">Настройки безопасности <ArrowRight size={14} /></a>
        </Card>
      </section>
    </>
  );
}
